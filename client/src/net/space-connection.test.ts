import { describe, expect, it } from 'vitest';
import {
  ACTION_DENIED_MESSAGE,
  BANNED_CLOSE_CODE,
  KICKED_CLOSE_CODE,
  MEMBERS_CHANGED_MESSAGE,
  ROLE_MESSAGE,
  SESSION_ENDED_MESSAGE,
  SPACE_RENAMED_MESSAGE,
  AVATAR_MESSAGE,
  AVATAR_REJECTED_MESSAGE,
  CHAT_DELIVERY_MESSAGE,
  CHAT_MESSAGE,
  CHAT_NOT_SENT_MESSAGE,
  CHAT_REJECTED_MESSAGE,
  CORRECTION_MESSAGE,
  LOOK_NOT_SAVED_MESSAGE,
  MEDIA_PEERS_MESSAGE,
  MEDIA_TOKEN_MESSAGE,
  MOVE_MESSAGE,
  serializeAvatar,
  type AvatarConfig,
} from '@hollowmere/shared';
import { createEventBus, type ClientEvents } from '../bus';
import { SpaceConnection, type IntervalTimers, type RoomLike } from './space-connection';
import { readPresences } from './space-state';

/** A decoded PresenceSchema as the SDK exposes it (server field names). */
const schema = (userId: string, x: number, y: number, seq: number, direction = 'south') => ({
  userId,
  mapId: 'space',
  x,
  y,
  direction,
  status: 'available',
  inPrivateAreaId: '',
  avatarConfig: '',
  name: userId,
  seq,
});

/** In-memory stand-in for a joined Colyseus room: records sends, replays state and messages. */
class FakeRoom implements RoomLike {
  state: { presences: Map<string, unknown> } = { presences: new Map() };
  sent: Array<{ type: string; payload: unknown }> = [];
  left = false;
  private stateListeners: Array<(state: unknown) => void> = [];
  private messageListeners = new Map<string, (payload: unknown) => void>();

  onStateChange(callback: (state: unknown) => void): void {
    this.stateListeners.push(callback);
  }
  onMessage(type: string, callback: (payload: unknown) => void): () => void {
    this.messageListeners.set(type, callback);
    return () => this.messageListeners.delete(type);
  }
  send(type: string, payload: unknown): void {
    this.sent.push({ type, payload });
  }
  async leave(): Promise<number> {
    this.left = true;
    return 1000;
  }
  leaveListener: (code: number) => void = () => undefined;
  onLeave(callback: (code: number) => void): void {
    this.leaveListener = callback;
  }
  dropListener: (code: number, reason?: string) => void = () => undefined;
  onDrop(callback: (code: number, reason?: string) => void): void {
    this.dropListener = callback;
  }
  reconnectListener: () => void = () => undefined;
  onReconnect(callback: () => void): void {
    this.reconnectListener = callback;
  }

  patch(...presences: ReturnType<typeof schema>[]): void {
    this.state = { presences: new Map(presences.map((p) => [p.userId, p])) };
    for (const listener of this.stateListeners) listener(this.state);
  }
  message(type: string, payload: unknown): void {
    this.messageListeners.get(type)?.(payload);
  }
}

const noTimers: IntervalTimers = { setInterval: () => 0, clearInterval: () => undefined };

async function connect(initial: ReturnType<typeof schema>[]) {
  const bus = createEventBus<ClientEvents>();
  const room = new FakeRoom();
  room.state = { presences: new Map(initial.map((p) => [p.userId, p])) };
  const events: Array<[keyof ClientEvents, unknown]> = [];
  for (const type of [
    'presence:local',
    'presence:remote',
    'presence:removed',
    'movement:reconcile',
  ] as const) {
    bus.on(type, (payload) => events.push([type, payload]));
  }
  const connection = new SpaceConnection({
    localUserId: 'me',
    join: async () => room,
    bus,
    now: () => 0,
    timers: noTimers,
  });
  await connection.start();
  return { bus, room, events, connection };
}

describe('SpaceConnection', () => {
  it('announces the local spawn Tile and newly joined remote Avatars from the joined state', async () => {
    const { events } = await connect([schema('me', 3, 4, 2), schema('ghoul', 8, 8, 1)]);
    expect(events).toEqual([
      [
        'presence:local',
        { presence: expect.objectContaining({ userId: 'me', col: 3, row: 4 }), spawnedAt: 0 },
      ],
      [
        'presence:remote',
        {
          presence: expect.objectContaining({ userId: 'ghoul', col: 8 }),
          added: true,
          spawnedAt: null,
        },
      ],
    ]);
  });

  it('sends each predicted step as a move request', async () => {
    const { bus, room } = await connect([schema('me', 3, 4, 2)]);
    bus.emit('movement:step', {
      from: { col: 3, row: 4 },
      to: { col: 4, row: 4 },
      direction: 'east',
      at: 0,
    });
    expect(room.sent).toEqual([{ type: MOVE_MESSAGE, payload: { col: 4, row: 4 } }]);
  });

  it('confirms a predicted step from a patch and reconciles on a correction', async () => {
    const { bus, room, events } = await connect([schema('me', 3, 4, 2)]);
    bus.emit('movement:step', {
      from: { col: 3, row: 4 },
      to: { col: 4, row: 4 },
      direction: 'east',
      at: 0,
    });
    room.patch(schema('me', 4, 4, 3, 'east'));
    expect(events.some(([type]) => type === 'movement:reconcile')).toBe(false);

    bus.emit('movement:step', {
      from: { col: 4, row: 4 },
      to: { col: 5, row: 4 },
      direction: 'east',
      at: 250,
    });
    room.message(CORRECTION_MESSAGE, { col: 4, row: 4, direction: 'east', seq: 3 });
    expect(events.at(-1)).toEqual([
      'movement:reconcile',
      { tile: { col: 4, row: 4 }, direction: 'east' },
    ]);
  });

  it('passes remote moves on, drops stale ones, and announces removals', async () => {
    const { room, events } = await connect([schema('me', 0, 0, 1), schema('ghoul', 5, 5, 2)]);
    events.length = 0;
    room.patch(schema('me', 0, 0, 1), schema('ghoul', 6, 5, 4));
    room.patch(schema('me', 0, 0, 1), schema('ghoul', 5, 5, 3));
    expect(events).toEqual([
      [
        'presence:remote',
        { presence: expect.objectContaining({ col: 6, seq: 4 }), added: false, spawnedAt: null },
      ],
    ]);
    room.patch(schema('me', 0, 0, 1));
    expect(events.at(-1)).toEqual(['presence:removed', { userId: 'ghoul' }]);
  });

  it('replays the current Presences when the World_Renderer becomes ready', async () => {
    const { bus, events } = await connect([schema('me', 1, 1, 1), schema('ghoul', 2, 2, 2)]);
    events.length = 0;
    bus.emit('world:ready', { width: 800, height: 600 });
    expect(events.map(([type]) => type)).toEqual(['presence:local', 'presence:remote']);
  });

  it('marks a remote Presence first seen after the joined state as a live spawn', async () => {
    const { room, events, bus } = await connect([schema('me', 1, 1, 1)]);
    room.patch(schema('me', 1, 1, 1), schema('ghoul', 2, 2, 2));
    expect(events.at(-1)).toEqual([
      'presence:remote',
      { presence: expect.objectContaining({ userId: 'ghoul' }), added: true, spawnedAt: 0 },
    ]);
    // A replay keeps the recorded entry time, so a World that starts later sees it as late.
    events.length = 0;
    bus.emit('world:ready', { width: 800, height: 600 });
    expect(events).toContainEqual([
      'presence:remote',
      { presence: expect.objectContaining({ userId: 'ghoul' }), added: true, spawnedAt: 0 },
    ]);
  });

  it('treats Presences that appear in the first state after a reconnect as already present', async () => {
    const { room, events } = await connect([schema('me', 1, 1, 1)]);
    room.reconnectListener();
    room.patch(schema('me', 1, 1, 1), schema('ghoul', 2, 2, 2));
    expect(events.at(-1)).toEqual([
      'presence:remote',
      { presence: expect.objectContaining({ userId: 'ghoul' }), added: true, spawnedAt: null },
    ]);
  });

  it('announces later local changes, such as a new Status, as presence:local', async () => {
    const { room, events } = await connect([schema('me', 1, 1, 1)]);
    room.patch({ ...schema('me', 1, 1, 2), status: 'dnd' });
    expect(events.at(-1)).toEqual([
      'presence:local',
      { presence: expect.objectContaining({ status: 'dnd' }), spawnedAt: 0 },
    ]);
  });

  it('leaves the room and stops sending on stop', async () => {
    const { bus, room, connection } = await connect([schema('me', 1, 1, 1)]);
    connection.stop();
    bus.emit('movement:step', {
      from: { col: 1, row: 1 },
      to: { col: 2, row: 1 },
      direction: 'east',
      at: 0,
    });
    expect(room.left).toBe(true);
    expect(room.sent).toEqual([]);
  });

  it('reports a failed join as disconnected', async () => {
    const bus = createEventBus<ClientEvents>();
    const states: string[] = [];
    bus.on('net:connection', (e) => states.push(e.state));
    const connection = new SpaceConnection({
      localUserId: 'me',
      join: () => Promise.reject(new Error('Access denied')),
      bus,
      timers: noTimers,
    });
    await connection.start();
    expect(states).toEqual(['connecting', 'disconnected']);
  });
});

describe('readPresences', () => {
  it('skips Presences with invalid fields or a key that is not their User id', () => {
    const presences = new Map<string, unknown>([
      ['me', schema('me', 1, 1, 1)],
      ['bad-dir', schema('bad-dir', 1, 1, 1, 'up')],
      ['other', schema('someone-else', 1, 1, 1)],
      ['frac', { ...schema('frac', 1, 1, 1), x: 1.5 }],
    ]);
    expect(readPresences({ presences }).map((p) => p.userId)).toEqual(['me']);
  });
});

describe('SpaceConnection look changes', () => {
  const LOOK: AvatarConfig = {
    body: 'bedsheet',
    outfit: 'button-shirt',
    head: 'witch-hat',
    accessory: 'coffee-mug',
    tint: 'chrome',
    aura: 'none',
  };

  it('sends an avatar:change from the bus as an avatar message with the serialized config', async () => {
    const { bus, room } = await connect([schema('me', 1, 1, 1)]);
    bus.emit('avatar:change', { name: 'Mort', avatarConfig: LOOK });
    expect(room.sent).toEqual([
      { type: AVATAR_MESSAGE, payload: { name: 'Mort', avatarConfig: serializeAvatar(LOOK) } },
    ]);
  });

  it('reports a rejection as "look could not be saved" (Req 3.10)', async () => {
    const { bus, room } = await connect([schema('me', 1, 1, 1)]);
    const rejected: ClientEvents['avatar:rejected'][] = [];
    bus.on('avatar:rejected', (e) => rejected.push(e));
    room.message(AVATAR_REJECTED_MESSAGE, { field: 'outfit', message: 'unknown outfit "x"' });
    room.message(AVATAR_REJECTED_MESSAGE, 'garbage');
    expect(rejected).toEqual([
      { field: 'outfit', message: LOOK_NOT_SAVED_MESSAGE, reason: 'unknown outfit "x"' },
      { field: 'avatar', message: LOOK_NOT_SAVED_MESSAGE, reason: '' },
    ]);
  });

  it('reads a broadcast look change from the Presence patch', async () => {
    const { room, events } = await connect([schema('me', 1, 1, 1), schema('ghoul', 2, 2, 2)]);
    events.length = 0;
    room.patch(schema('me', 1, 1, 1), {
      ...schema('ghoul', 2, 2, 3),
      avatarConfig: serializeAvatar(LOOK),
      name: 'Ghoul',
    });
    expect(events).toEqual([
      [
        'presence:remote',
        {
          presence: expect.objectContaining({ avatarConfig: serializeAvatar(LOOK), name: 'Ghoul' }),
          added: false,
          spawnedAt: null,
        },
      ],
    ]);
  });

  it('reports a change it cannot send once stopped', async () => {
    const { bus, connection, room } = await connect([schema('me', 1, 1, 1)]);
    const rejected: ClientEvents['avatar:rejected'][] = [];
    bus.on('avatar:rejected', (e) => rejected.push(e));
    connection.stop();
    connection.sendAvatar('Mort', LOOK);
    expect(room.sent).toEqual([]);
    expect(rejected).toEqual([
      { field: 'connection', message: LOOK_NOT_SAVED_MESSAGE, reason: 'not connected' },
    ]);
  });
});

describe('SpaceConnection media messages', () => {
  it('forwards valid media:token and media:peers payloads and drops malformed ones', async () => {
    const { bus, room } = await connect([schema('me', 1, 1, 1)]);
    const tokens: ClientEvents['media:token'][] = [];
    const peers: ClientEvents['media:peers'][] = [];
    bus.on('media:token', (e) => tokens.push(e));
    bus.on('media:peers', (e) => peers.push(e));
    room.message(MEDIA_TOKEN_MESSAGE, { token: 'jwt', room: 'space-1' });
    room.message(MEDIA_TOKEN_MESSAGE, { token: '', room: 'space-1' });
    room.message(MEDIA_PEERS_MESSAGE, { peers: ['a', 'b'] });
    room.message(MEDIA_PEERS_MESSAGE, { peers: ['a', 3] });
    room.message(MEDIA_PEERS_MESSAGE, null);
    expect(tokens).toEqual([{ token: 'jwt', room: 'space-1' }]);
    expect(peers).toEqual([{ peers: ['a', 'b'] }]);
  });
});

describe('SpaceConnection chat', () => {
  it('sends chat:send as a chat message and forwards deliveries and rejections', async () => {
    const { bus, room, connection } = await connect([schema('me', 3, 4, 2)]);
    const got: unknown[] = [];
    bus.on('chat:message', (m) => got.push(['message', m]));
    bus.on('chat:rejected', (r) => got.push(['rejected', r]));
    bus.emit('chat:send', { channel: 'everyone', body: 'boo', clientId: 'c1' });
    expect(room.sent).toContainEqual({
      type: CHAT_MESSAGE,
      payload: { channel: 'everyone', body: 'boo', clientId: 'c1' },
    });
    const delivery = {
      id: 'm1',
      channel: 'everyone',
      senderId: 'me',
      senderName: 'Me',
      senderAvatarConfig: '',
      recipientId: '',
      body: 'boo',
      createdAt: 5,
      clientId: 'c1',
    };
    room.message(CHAT_DELIVERY_MESSAGE, delivery);
    room.message(CHAT_DELIVERY_MESSAGE, { id: 'bad' });
    room.message(CHAT_REJECTED_MESSAGE, { clientId: 'c2', field: 'body', message: 'no' });
    expect(got).toEqual([
      ['message', delivery],
      ['rejected', { clientId: 'c2', field: 'body', message: 'no' }],
    ]);
    connection.stop();
    got.length = 0;
    connection.sendChat({ channel: 'nearby', body: 'x', clientId: 'c3' });
    expect(got).toEqual([
      ['rejected', { clientId: 'c3', field: 'connection', message: CHAT_NOT_SENT_MESSAGE }],
    ]);
    expect(room.sent.filter((s) => s.type === CHAT_MESSAGE)).toHaveLength(1);
  });

  it('reports a send without a room as not sent', () => {
    const bus = createEventBus<ClientEvents>();
    const rejected: unknown[] = [];
    bus.on('chat:rejected', (r) => rejected.push(r));
    const connection = new SpaceConnection({
      localUserId: 'me',
      join: async () => new FakeRoom(),
      bus,
      timers: noTimers,
    });
    connection.sendChat({ channel: 'nearby', body: 'x', clientId: 'c1' });
    expect(rejected).toEqual([
      { clientId: 'c1', field: 'connection', message: CHAT_NOT_SENT_MESSAGE },
    ]);
  });
});

describe('SpaceConnection status', () => {
  it('sends status:set as a status message, and nothing after stop', async () => {
    const { bus, room, connection } = await connect([schema('me', 3, 4, 2)]);
    bus.emit('status:set', { status: 'dnd' });
    expect(room.sent).toContainEqual({ type: 'status', payload: { status: 'dnd' } });
    connection.stop();
    connection.sendStatus('busy');
    expect(room.sent.filter((s) => s.type === 'status')).toHaveLength(1);
  });
});

/** A FakeRoom that also records the leave argument. */
class EndableRoom extends FakeRoom {
  leaveArgs: Array<boolean | undefined> = [];
  override async leave(consented?: boolean): Promise<number> {
    this.leaveArgs.push(consented);
    return super.leave();
  }
}

async function connectEndable() {
  const bus = createEventBus<ClientEvents>();
  const room = new EndableRoom();
  room.state = { presences: new Map([['me', schema('me', 1, 1, 1)]]) };
  const log: Array<[string, unknown]> = [];
  for (const type of [
    'role:changed',
    'action:denied',
    'session:ended',
    'space:renamed',
    'members:changed',
    'net:connection',
  ] as const) {
    bus.on(type, (payload) => log.push([type, payload]));
  }
  const connection = new SpaceConnection({
    localUserId: 'me',
    join: async () => room,
    bus,
    now: () => 0,
    timers: noTimers,
  });
  await connection.start();
  log.length = 0;
  return { bus, room, log, connection };
}

describe('SpaceConnection P1 messages (Req 35.4, 35.10)', () => {
  it('forwards role, action:denied, space:renamed, and members:changed', async () => {
    const { room, log } = await connectEndable();
    room.message(ROLE_MESSAGE, { role: 'ADMIN' });
    room.message(ACTION_DENIED_MESSAGE, {
      action: 'admin:kick',
      reason: 'forbidden',
      message: 'You do not have permission to do that.',
      secret: 'dropped',
    });
    room.message(SPACE_RENAMED_MESSAGE, { name: 'Haunted HQ' });
    room.message(MEMBERS_CHANGED_MESSAGE, {});
    expect(log).toEqual([
      ['role:changed', { role: 'ADMIN' }],
      [
        'action:denied',
        {
          action: 'admin:kick',
          reason: 'forbidden',
          message: 'You do not have permission to do that.',
        },
      ],
      ['space:renamed', { name: 'Haunted HQ' }],
      ['members:changed', {}],
    ]);
  });

  it('drops malformed role, denial, rename, and session:ended payloads', async () => {
    const { room, log } = await connectEndable();
    room.message(ROLE_MESSAGE, { role: 'KING' });
    room.message(ROLE_MESSAGE, null);
    room.message(ACTION_DENIED_MESSAGE, { action: 'x', reason: 'forbidden', message: '' });
    room.message(ACTION_DENIED_MESSAGE, { action: 'x', reason: 'weird', message: 'm' });
    room.message(SPACE_RENAMED_MESSAGE, { name: '' });
    room.message(SESSION_ENDED_MESSAGE, { reason: 'exiled', message: 'm' });
    expect(log).toEqual([]);
    expect(room.leaveArgs).toEqual([]);
  });
});

describe('SpaceConnection session:ended (Req 38.6, 39.4)', () => {
  it.each(['kicked', 'banned'] as const)(
    'stops all reconnection and announces the %s session once',
    async (reason) => {
      const { bus, room, log, connection } = await connectEndable();
      room.message(SESSION_ENDED_MESSAGE, { reason, message: 'server text' });
      expect(log).toEqual([['session:ended', { reason, message: 'server text' }]]);
      // A consented leave is what ends the SDK's automatic reconnection.
      expect(room.leaveArgs).toEqual([true]);
      expect(room.left).toBe(true);

      // Nothing reconnects or reports a connection state afterwards.
      log.length = 0;
      room.dropListener(1006);
      room.reconnectListener();
      room.leaveListener(1000);
      room.message(SESSION_ENDED_MESSAGE, { reason, message: 'again' });
      connection.handleSessionEnded({ reason, message: 'again' });
      expect(log).toEqual([]);
      expect(room.leaveArgs).toEqual([true]);

      // The connection no longer sends anything.
      bus.emit('movement:step', {
        from: { col: 1, row: 1 },
        to: { col: 2, row: 1 },
        direction: 'east',
        at: 0,
      });
      expect(room.sent).toEqual([]);
    },
  );

  it('ends the session from the kick or ban close code when the message was missed', async () => {
    const kicked = await connectEndable();
    kicked.room.leaveListener(KICKED_CLOSE_CODE);
    expect(kicked.log).toEqual([['session:ended', { reason: 'kicked', message: '' }]]);

    const banned = await connectEndable();
    banned.room.leaveListener(BANNED_CLOSE_CODE);
    expect(banned.log).toEqual([['session:ended', { reason: 'banned', message: '' }]]);

    const dropped = await connectEndable();
    dropped.room.leaveListener(1006);
    expect(dropped.log).toEqual([
      ['net:connection', { state: 'disconnected', message: 'closed (1006)' }],
    ]);
  });
});
