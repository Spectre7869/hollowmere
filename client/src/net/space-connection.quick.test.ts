import { describe, expect, it } from 'vitest';
import {
  KNOCK_HEARD_MESSAGE,
  KNOCK_MESSAGE,
  KNOCK_RESULT_MESSAGE,
  REACTION_MESSAGE,
  REACTION_SHOWN_MESSAGE,
  RING_MESSAGE,
  RING_RECEIVED_MESSAGE,
  TRICK_OR_TREAT_MESSAGE,
  TRICK_OR_TREAT_RECEIVED_MESSAGE,
  WAVE_MESSAGE,
  WAVE_RECEIVED_MESSAGE,
  WAVE_SHOWN_MESSAGE,
  type ReactionIcon,
} from '@hollowmere/shared';
import { createEventBus, type ClientEvents, type EventBus } from '../bus';
import {
  ADMIN_NOT_CONNECTED_MESSAGE,
  SpaceConnection,
  type IntervalTimers,
  type RoomLike,
} from './space-connection';

/** A joined room that records sends and lets the test deliver server messages. */
class FakeRoom implements RoomLike {
  state = { presences: new Map<string, unknown>() };
  sent: Array<{ type: string; payload: unknown }> = [];
  private readonly listeners = new Map<string, (payload: unknown) => void>();
  onStateChange(): void {}
  onMessage(type: string, callback: (payload: unknown) => void): () => void {
    this.listeners.set(type, callback);
    return () => this.listeners.delete(type);
  }
  send(type: string, payload: unknown): void {
    this.sent.push({ type, payload });
  }
  async leave(): Promise<number> {
    return 1000;
  }
  onLeave(): void {}
  onDrop(): void {}
  onReconnect(): void {}
  message(type: string, payload: unknown): void {
    this.listeners.get(type)?.(payload);
  }
}

const noTimers: IntervalTimers = { setInterval: () => 0, clearInterval: () => undefined };

const QUICK_EVENTS = [
  'wave:received',
  'wave:shown',
  'knock:heard',
  'knock:result',
  'ring:received',
  'reaction:shown',
  'trickortreat:received',
] as const;

function record(bus: EventBus<ClientEvents>) {
  const events: Array<[string, unknown]> = [];
  for (const type of [...QUICK_EVENTS, 'action:denied'] as const) {
    bus.on(type, (payload) => events.push([type, payload]));
  }
  return events;
}

async function connect() {
  const bus = createEventBus<ClientEvents>();
  const room = new FakeRoom();
  const events = record(bus);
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

describe('SpaceConnection quick interactions (Req 44 to 47)', () => {
  it('forwards each well-formed message on the bus under the same name', async () => {
    const { room, events } = await connect();
    room.message(WAVE_RECEIVED_MESSAGE, { fromId: 'ada', fromName: 'Ada' });
    room.message(WAVE_SHOWN_MESSAGE, { userId: 'ada', at: 1 });
    room.message(KNOCK_HEARD_MESSAGE, { userId: 'bo', name: 'Bo', areaId: 'Focus Room', at: 2 });
    room.message(KNOCK_RESULT_MESSAGE, { areaId: 'Focus Room', delivered: 2 });
    room.message(RING_RECEIVED_MESSAGE, { fromId: 'ada', fromName: 'Ada', areaName: 'Lounge' });
    room.message(REACTION_SHOWN_MESSAGE, { id: 'r1', userId: 'ada', icon: 'heart', at: 3 });
    expect(events).toEqual([
      ['wave:received', { fromId: 'ada', fromName: 'Ada' }],
      ['wave:shown', { userId: 'ada', at: 1 }],
      ['knock:heard', { userId: 'bo', name: 'Bo', areaId: 'Focus Room', at: 2 }],
      ['knock:result', { areaId: 'Focus Room', delivered: 2 }],
      ['ring:received', { fromId: 'ada', fromName: 'Ada', areaName: 'Lounge' }],
      ['reaction:shown', { id: 'r1', userId: 'ada', icon: 'heart', at: 3 }],
    ]);
  });

  it('drops malformed payloads, and everything after stop', async () => {
    const { room, events, connection } = await connect();
    room.message(WAVE_RECEIVED_MESSAGE, { fromName: 'Ada' });
    room.message(KNOCK_RESULT_MESSAGE, { areaId: 'Focus Room', delivered: -1 });
    room.message(RING_RECEIVED_MESSAGE, null);
    room.message(REACTION_SHOWN_MESSAGE, { id: 'r1', userId: 'ada', icon: 'skull', at: 3 });
    expect(events).toEqual([]);
    connection.stop();
    room.message(WAVE_SHOWN_MESSAGE, { userId: 'ada', at: 1 });
    expect(events).toEqual([]);
  });

  it('sends wave, knock, ring, and reaction from the send functions and bus events', async () => {
    const { bus, room, connection } = await connect();
    connection.sendWave('ada');
    connection.sendKnock('The Library');
    connection.sendRing('bo');
    connection.sendReaction('party');
    bus.emit('wave:send', { targetId: 'bo' });
    bus.emit('knock:send', { areaId: 'Focus Room' });
    bus.emit('ring:send', { targetId: 'ada' });
    bus.emit('reaction:send', { icon: 'ghost' });
    expect(room.sent).toEqual([
      { type: WAVE_MESSAGE, payload: { targetId: 'ada' } },
      { type: KNOCK_MESSAGE, payload: { areaId: 'The Library' } },
      { type: RING_MESSAGE, payload: { targetId: 'bo' } },
      { type: REACTION_MESSAGE, payload: { icon: 'party' } },
      { type: WAVE_MESSAGE, payload: { targetId: 'bo' } },
      { type: KNOCK_MESSAGE, payload: { areaId: 'Focus Room' } },
      { type: RING_MESSAGE, payload: { targetId: 'ada' } },
      { type: REACTION_MESSAGE, payload: { icon: 'ghost' } },
    ]);
  });

  it('sends nothing for an empty target or area, or an unknown icon', async () => {
    const { room, connection } = await connect();
    connection.sendWave('');
    connection.sendKnock('');
    connection.sendRing('');
    connection.sendReaction('skull' as ReactionIcon);
    expect(room.sent).toEqual([]);
  });

  it('sends and forwards Trick or Treat (Req 59.6, 59.7)', async () => {
    const { bus, room, events, connection } = await connect();
    connection.sendTrickOrTreat('bo', 'treat');
    bus.emit('trickortreat:send', { to: 'ada', choice: 'trick' });
    connection.sendTrickOrTreat('', 'treat');
    connection.sendTrickOrTreat('bo', 'boo' as 'treat');
    expect(room.sent).toEqual([
      { type: TRICK_OR_TREAT_MESSAGE, payload: { to: 'bo', choice: 'treat' } },
      { type: TRICK_OR_TREAT_MESSAGE, payload: { to: 'ada', choice: 'trick' } },
    ]);
    room.message(TRICK_OR_TREAT_RECEIVED_MESSAGE, { fromName: 'Bo', choice: 'treat' });
    room.message(TRICK_OR_TREAT_RECEIVED_MESSAGE, { fromName: 'Bo', choice: 'boo' });
    expect(events).toEqual([['trickortreat:received', { fromName: 'Bo', choice: 'treat' }]]);
  });

  it('answers a send without a room with the not-connected denial', async () => {
    const bus = createEventBus<ClientEvents>();
    const events = record(bus);
    const connection = new SpaceConnection({
      localUserId: 'me',
      join: () => Promise.reject(new Error('down')),
      bus,
      timers: noTimers,
    });
    await connection.start();
    connection.sendRing('ada');
    expect(events).toEqual([
      [
        'action:denied',
        { action: RING_MESSAGE, reason: 'invalid', message: ADMIN_NOT_CONNECTED_MESSAGE },
      ],
    ]);
  });
});
