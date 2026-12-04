import { readFileSync } from 'node:fs';
import { Decoder, Encoder } from '@colyseus/schema';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CHAT_BODY_RULE_MESSAGE,
  CHAT_NOT_SENT_MESSAGE,
  CHAT_RATE_MESSAGE,
  CHAT_RECIPIENT_REJECTED_MESSAGE,
  DISPLAY_NAME_RULE_MESSAGE,
  isWalkable,
  MIN_STEP_INTERVAL_MS,
  SPAWN_AREA_NAME,
  areaContaining,
  parseMapFile,
  serializeAvatar,
  type Area,
  type AvatarConfig,
  type AvatarRejection,
  type ChatDelivery,
  type ChatRejection,
  type GameMap,
  type PartCatalog,
  type Tile,
} from '@hollowmere/shared';
import { MemoryChatStore, type MemoryChatStoreOptions } from './chat-store';
import { MemoryLastPositionStore } from './last-position-store';
import { MemorySessionStore, type MemorySessionStoreOptions } from './memory-session-store';
import { loadPartCatalog } from './part-catalog';
import { SpaceState } from './presence-schema';
import type { JoinIdentity } from './space-room-auth';
import type { MemberRecord, SpaceStore } from './space-store';
import { HOLLOWMERE_OFFICE_MAP_PATH } from './space-templates';
import {
  LOOK_SAVE_FAILED_MESSAGE,
  RECONNECT_GRACE_MS,
  SpaceWorld,
  type PositionCorrection,
  type SpaceWorldDeps,
} from './space-world';

const SPACE = 'space-1';
const WALL: Tile = { col: 3, row: 2 };
const PATCH: Area = { name: SPAWN_AREA_NAME, type: 'spawn', col: 0, row: 5, w: 8, h: 3 };

function makeMap(): GameMap {
  const width = 8;
  const height = 8;
  const count = width * height;
  const empty = (): number[] => new Array<number>(count).fill(0);
  const walls = empty();
  walls[WALL.row * width + WALL.col] = 1;
  return {
    width,
    height,
    tileSize: 32,
    layers: {
      floor: new Array<number>(count).fill(1),
      walls,
      objects: empty(),
      aboveAvatar: empty(),
      effects: empty(),
    },
    objects: [],
    areas: [PATCH],
  };
}

const ghost = (userId: string): JoinIdentity => ({
  userId,
  name: userId,
  avatarConfig: '{}',
  role: 'GUEST',
});

let catalog: PartCatalog;
beforeAll(async () => {
  const loaded = await loadPartCatalog();
  if (!loaded.ok) throw new Error(loaded.error.message);
  catalog = loaded.value;
});

interface Harness {
  world: SpaceWorld;
  state: SpaceState;
  positions: MemoryLastPositionStore;
  profiles: MemorySessionStore;
  sent: { sessionId: string; correction: PositionCorrection; at: number }[];
  rejected: { sessionId: string; rejection: AvatarRejection }[];
  chats: MemoryChatStore;
  /** Space_Member records by User id; `joinAt` adds one for every joining User. */
  members: Pick<SpaceStore, 'findMember'> & { records: Map<string, MemberRecord> };
  delivered: { sessionId: string; delivery: ChatDelivery }[];
  chatRejected: { sessionId: string; rejection: ChatRejection }[];
  logs: string[];
  expired: string[];
}

function memberTable(): Harness['members'] {
  const records = new Map<string, MemberRecord>();
  return {
    records,
    findMember: async (spaceId, userId) => {
      const m = records.get(userId);
      return m !== undefined && m.spaceId === spaceId ? { ...m } : null;
    },
  };
}

function setup(
  overrides: Partial<SpaceWorldDeps> = {},
  failSave = false,
  profileOptions: MemorySessionStoreOptions = {},
  chatOptions?: MemoryChatStoreOptions,
): Harness {
  const state = new SpaceState();
  const positions = new MemoryLastPositionStore({ failSave: () => failSave });
  const profiles = new MemorySessionStore(profileOptions);
  const sent: Harness['sent'] = [];
  const rejected: Harness['rejected'] = [];
  const logs: string[] = [];
  const expired: string[] = [];
  const chats =
    chatOptions === undefined ? new MemoryChatStore() : new MemoryChatStore(chatOptions);
  const members = memberTable();
  const delivered: Harness['delivered'] = [];
  const chatRejected: Harness['chatRejected'] = [];
  let ids = 0;
  const world = new SpaceWorld({
    spaceId: SPACE,
    map: makeMap(),
    state,
    positions,
    send: (sessionId, correction) => sent.push({ sessionId, correction, at: Date.now() }),
    catalog,
    profiles,
    rejectAvatar: (sessionId, rejection) => rejected.push({ sessionId, rejection }),
    chats,
    members,
    sendChat: (sessionId, delivery) => delivered.push({ sessionId, delivery }),
    rejectChat: (sessionId, rejection) => chatRejected.push({ sessionId, rejection }),
    newId: () => `m${++ids}`,
    onGraceExpired: (sessionId) => expired.push(sessionId),
    random: { next: () => 0.5 },
    log: (m) => logs.push(m),
    ...overrides,
  });
  return {
    world,
    state,
    positions,
    profiles,
    sent,
    rejected,
    chats,
    members,
    delivered,
    chatRejected,
    logs,
    expired,
  };
}

/** Joins `userId` as session `s-{userId}` at the saved Tile (2, 2), as a Space_Member. */
async function joinAt(h: Harness, userId: string, tile: Tile = { col: 2, row: 2 }): Promise<void> {
  h.members.records.set(userId, { spaceId: SPACE, userId, role: 'GUEST', banned: false });
  await h.positions.saveLastPosition(SPACE, userId, { ...tile, direction: 'east' });
  await h.world.join(`s-${userId}`, ghost(userId));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1_000_000);
});
afterEach(() => {
  vi.useRealTimers();
});

describe('SpaceWorld join', () => {
  it('places a User without a saved position in the Pumpkin Patch, Available, facing south (Req 5.1, 21.3)', async () => {
    const h = setup();
    const { presence, replacedSessionId } = await h.world.join('s1', ghost('u1'));
    expect(replacedSessionId).toBeNull();
    expect(h.state.presences.get('u1')).toBe(presence);
    expect(presence.y).toBeGreaterThanOrEqual(PATCH.row);
    expect(presence.y).toBeLessThan(PATCH.row + PATCH.h);
    expect(presence.status).toBe('available');
    expect(presence.direction).toBe('south');
    expect(presence.inPrivateAreaId).toBe('');
    expect(presence.seq).toBeGreaterThan(0);
  });

  it('uses a valid saved position and ignores one on a Collision_Tile (Req 5.2, 5.3)', async () => {
    const h = setup();
    await joinAt(h, 'u1', { col: 1, row: 1 });
    expect(h.world.presenceOf('u1')).toMatchObject({ x: 1, y: 1 });
    await joinAt(h, 'u2', WALL);
    expect(h.world.presenceOf('u2')!.y).toBeGreaterThanOrEqual(PATCH.row);
  });

  it('replaces the earlier session when the same User joins again', async () => {
    const h = setup();
    await joinAt(h, 'u1');
    h.world.move('s-u1', { col: 2, row: 3 });
    const second = await h.world.join('s-u1-tab2', ghost('u1'));
    expect(second.replacedSessionId).toBe('s-u1');
    expect(h.state.presences.size).toBe(1);
    expect(second.presence).toMatchObject({ x: 2, y: 3 });
    // The replaced session's later leave does not remove the new Presence.
    await h.world.leave('s-u1');
    expect(h.world.presenceOf('u1')).toBe(second.presence);
  });

  it('encodes Presence fields into the synchronized state', async () => {
    const h = setup();
    await joinAt(h, 'u1');
    const decoded = new SpaceState();
    new Decoder(decoded).decode(new Encoder(h.state).encodeAll());
    expect(decoded.presences.get('u1')).toMatchObject({
      userId: 'u1',
      mapId: SPACE,
      x: 2,
      y: 2,
      direction: 'south',
      status: 'available',
      name: 'u1',
    });
  });
});

describe('SpaceWorld move', () => {
  it('applies an accepted step and raises seq without sending a correction (Req 8.5)', async () => {
    const h = setup();
    await joinAt(h, 'u1');
    const before = h.world.presenceOf('u1')!.seq;
    h.world.move('s-u1', { col: 2, row: 1 });
    expect(h.world.presenceOf('u1')).toMatchObject({ x: 2, y: 1, direction: 'north' });
    expect(h.world.presenceOf('u1')!.seq).toBeGreaterThan(before);
    expect(h.sent).toHaveLength(0);
  });

  it.each([
    ['collision', { col: 3, row: 2 }],
    ['bounds', { col: 2, row: -1 }],
    ['adjacency', { col: 4, row: 4 }],
  ])(
    'rejects a %s target, keeps the Tile, and answers that request at once (Req 8.1–8.3)',
    async (_reason, target) => {
      const h = setup();
      await joinAt(h, 'u1', target.row === -1 ? { col: 2, row: 0 } : { col: 2, row: 2 });
      const before = { ...h.world.presenceOf('u1')!.toJSON() };
      h.world.move('s-u1', target);
      h.world.move('s-u1', target);
      expect(h.world.presenceOf('u1')!.toJSON()).toEqual(before);
      expect(h.sent).toHaveLength(2);
      for (const s of h.sent) {
        expect(s.sessionId).toBe('s-u1');
        expect(s.at).toBe(1_000_000);
        expect(s.correction).toMatchObject({ col: before.x, row: before.y });
      }
    },
  );

  it('coalesces rate-limit rejections into one correction per 150 ms window (Req 8.8, 8.9)', async () => {
    const h = setup();
    await joinAt(h, 'u1');
    h.world.move('s-u1', { col: 2, row: 1 }); // accepted at t0
    // A rejected request every 20 ms until just before the next step is allowed.
    for (let t = 20; t < MIN_STEP_INTERVAL_MS; t += 20) {
      vi.advanceTimersByTime(20);
      h.world.move('s-u1', { col: 2, row: 0 });
      expect(h.world.presenceOf('u1')).toMatchObject({ x: 2, y: 1 });
    }
    // t = 20 is answered at once; 40–160 wait for the timer at 20 + 150; 180 waits for 170 + 150.
    expect(h.sent.map((s) => s.at - 1_000_000)).toEqual([20, 170]);
    vi.advanceTimersByTime(200);
    expect(h.sent.map((s) => s.at - 1_000_000)).toEqual([20, 170, 320]);
    for (const s of h.sent) expect(s.correction).toMatchObject({ col: 2, row: 1 });
    // Nothing else is pending.
    vi.advanceTimersByTime(1000);
    expect(h.sent).toHaveLength(3);
  });

  it('ignores malformed move messages', async () => {
    const h = setup();
    await joinAt(h, 'u1');
    for (const bad of [null, 'up', [2, 1], { col: '2', row: 1 }, { col: 2.5, row: 1 }]) {
      h.world.move('s-u1', bad);
    }
    expect(h.world.presenceOf('u1')).toMatchObject({ x: 2, y: 2 });
    expect(h.sent).toHaveLength(0);
  });
});

describe('SpaceWorld status', () => {
  /** Encodes the changes since the last call, as the room's patch would. */
  function patcher(h: Harness): () => number {
    const encoder = new Encoder(h.state);
    encoder.encodeAll();
    encoder.discardChanges();
    return () => {
      const bytes = encoder.encode();
      encoder.discardChanges();
      return bytes.length;
    };
  }

  it('updates the Presence Status, raises seq, and patches it to other clients (Req 21.2)', async () => {
    const h = setup();
    await joinAt(h, 'u1');
    const decoded = new SpaceState();
    const decoder = new Decoder(decoded);
    const encoder = new Encoder(h.state);
    decoder.decode(encoder.encodeAll());
    encoder.discardChanges();
    const before = h.world.presenceOf('u1')!.seq;

    h.world.status('s-u1', { status: 'dnd' });
    expect(h.world.presenceOf('u1')!.status).toBe('dnd');
    expect(h.world.presenceOf('u1')!.seq).toBeGreaterThan(before);
    decoder.decode(encoder.encode());
    expect(decoded.presences.get('u1')).toMatchObject({ status: 'dnd' });
    expect(h.sent).toHaveLength(0);
  });

  it('rejects invalid values: keeps the Status and seq, patches nothing, replies nothing (Req 21.6)', async () => {
    const h = setup();
    await joinAt(h, 'u1');
    h.world.status('s-u1', { status: 'busy' });
    const before = { ...h.world.presenceOf('u1')!.toJSON() };
    const patch = patcher(h);
    for (const bad of [
      null,
      'away',
      ['away'],
      {},
      { status: 'Away' },
      { status: 'offline' },
      { status: 3 },
    ]) {
      h.world.status('s-u1', bad);
    }
    expect(h.world.presenceOf('u1')!.toJSON()).toEqual(before);
    expect(patch()).toBe(0);
    expect(h.sent).toHaveLength(0);
  });

  it('treats the current Status as a no-op', async () => {
    const h = setup();
    await joinAt(h, 'u1');
    const before = h.world.presenceOf('u1')!.seq;
    const patch = patcher(h);
    h.world.status('s-u1', { status: 'available' });
    expect(h.world.presenceOf('u1')!.seq).toBe(before);
    expect(patch()).toBe(0);
    // A real change does produce a patch, so the zero above is meaningful.
    h.world.status('s-u1', { status: 'away' });
    expect(patch()).toBeGreaterThan(0);
  });

  it('ignores Status changes from unknown and dropped sessions', async () => {
    const h = setup();
    await joinAt(h, 'u1');
    h.world.status('nobody', { status: 'busy' });
    h.world.drop('s-u1');
    h.world.status('s-u1', { status: 'busy' });
    expect(h.world.presenceOf('u1')!.status).toBe('available');
  });
});

describe('SpaceWorld avatar', () => {
  const lookA = (): AvatarConfig => ({
    body: catalog.bodies[0]!,
    outfit: catalog.outfits[0]!,
    head: catalog.headwear[0]!,
    accessory: catalog.accessories[0]!,
    tint: catalog.tints[0]!,
    aura: catalog.auras[0]!,
  });
  const lookB = (): AvatarConfig => ({
    ...lookA(),
    body: catalog.bodies[1]!,
    outfit: catalog.outfits[1]!,
    aura: catalog.auras[1]!,
  });
  const FAR = new Date(Date.UTC(2100, 0, 1));
  const NOW = new Date(Date.UTC(2026, 0, 1));

  /** Creates a stored User with `look`, then joins that User; returns the id and session. */
  async function joinUser(
    h: Harness,
    hash: string,
    look: AvatarConfig = lookA(),
  ): Promise<{ userId: string; sessionId: string }> {
    const user = await h.profiles.createUserWithSession(hash, FAR);
    await h.profiles.saveProfile(user.id, 'Casper', look);
    const sessionId = `s-${hash}`;
    await h.world.join(sessionId, {
      userId: user.id,
      role: 'GUEST',
      name: 'Casper',
      avatarConfig: JSON.stringify(look),
    });
    return { userId: user.id, sessionId };
  }

  it('applies a valid change after saving it, raises seq, and patches it to other clients (Req 3.5, 12.7)', async () => {
    const h = setup();
    const me = await joinUser(h, 'a'.repeat(64));
    const other = await joinUser(h, 'b'.repeat(64));
    const decoded = new SpaceState();
    const decoder = new Decoder(decoded);
    const encoder = new Encoder(h.state);
    decoder.decode(encoder.encodeAll());
    encoder.discardChanges();
    const before = h.world.presenceOf(me.userId)!.seq;

    await h.world.avatar(me.sessionId, {
      name: '  Mort  ',
      avatarConfig: JSON.stringify(lookB()),
    });

    const presence = h.world.presenceOf(me.userId)!;
    expect(presence.avatarConfig).toBe(serializeAvatar(lookB()));
    expect(presence.name).toBe('Mort');
    expect(presence.seq).toBeGreaterThan(before);
    decoder.decode(encoder.encode());
    expect(decoded.presences.get(me.userId)).toMatchObject({
      avatarConfig: serializeAvatar(lookB()),
      name: 'Mort',
    });
    expect(decoded.presences.get(other.userId)!.avatarConfig).toBe(serializeAvatar(lookA()));
    // Saved on the User record, so the next join shows the same look.
    const stored = await h.profiles.findSessionUser('a'.repeat(64), NOW);
    expect(stored).toMatchObject({ displayName: 'Mort', avatarConfig: lookB() });
    expect(h.rejected).toHaveLength(0);
  });

  it.each([
    ['invalid JSON', { name: 'Mort', avatarConfig: '{"body":' }, 'avatarConfig'],
    ['a non-string config', { name: 'Mort', avatarConfig: { body: 'bedsheet' } }, 'avatarConfig'],
    ['an unknown part', { name: 'Mort', outfit: 'no-such-outfit' }, 'outfit'],
    ['a missing part', { name: 'Mort', drop: 'aura' }, 'aura'],
    ['an empty name', { name: '   ' }, 'name'],
    ['a 33-character name', { name: 'x'.repeat(33) }, 'name'],
    ['a non-object message', null, 'avatar'],
  ])(
    'rejects %s: keeps every previous look, patches nothing, saves nothing (Req 3.10)',
    async (_label, spec, field) => {
      const h = setup();
      const me = await joinUser(h, 'a'.repeat(64));
      const other = await joinUser(h, 'b'.repeat(64));
      let message: unknown = spec;
      if (spec !== null && !('avatarConfig' in spec)) {
        const config: Record<string, string> = { ...lookB() };
        if ('outfit' in spec) config['outfit'] = spec.outfit;
        if ('drop' in spec) delete config[spec.drop];
        message = { name: spec.name, avatarConfig: JSON.stringify(config) };
      }
      const before = [me.userId, other.userId].map((id) => h.world.presenceOf(id)!.toJSON());
      const encoder = new Encoder(h.state);
      encoder.encodeAll();
      encoder.discardChanges();

      await h.world.avatar(me.sessionId, message);

      expect([me.userId, other.userId].map((id) => h.world.presenceOf(id)!.toJSON())).toEqual(
        before,
      );
      expect(encoder.encode().length).toBe(0);
      expect(h.rejected).toEqual([
        { sessionId: me.sessionId, rejection: { field, message: expect.any(String) } },
      ]);
      if (field === 'name')
        expect(h.rejected[0]!.rejection.message).toBe(DISPLAY_NAME_RULE_MESSAGE);
      const stored = await h.profiles.findSessionUser('a'.repeat(64), NOW);
      expect(stored).toMatchObject({ displayName: 'Casper', avatarConfig: lookA() });
    },
  );

  it('rejects the change and keeps the previous look when saving fails', async () => {
    let failing = false;
    const h = setup({}, false, { failOn: (op) => failing && op === 'saveProfile' });
    const me = await joinUser(h, 'a'.repeat(64));
    const before = h.world.presenceOf(me.userId)!.toJSON();
    failing = true;
    await h.world.avatar(me.sessionId, { name: 'Mort', avatarConfig: JSON.stringify(lookB()) });
    expect(h.world.presenceOf(me.userId)!.toJSON()).toEqual(before);
    expect(h.rejected).toEqual([
      {
        sessionId: me.sessionId,
        rejection: { field: 'profile', message: LOOK_SAVE_FAILED_MESSAGE },
      },
    ]);
    expect(h.logs.join('\n')).toContain('saving look failed');
  });

  it('applies changes from one User in the order they arrived', async () => {
    const h = setup();
    const me = await joinUser(h, 'a'.repeat(64));
    const first = h.world.avatar(me.sessionId, {
      name: 'One',
      avatarConfig: JSON.stringify(lookB()),
    });
    const second = h.world.avatar(me.sessionId, {
      name: 'Two',
      avatarConfig: JSON.stringify(lookA()),
    });
    await Promise.all([first, second]);
    expect(h.world.presenceOf(me.userId)).toMatchObject({
      name: 'Two',
      avatarConfig: serializeAvatar(lookA()),
    });
    const stored = await h.profiles.findSessionUser('a'.repeat(64), NOW);
    expect(stored).toMatchObject({ displayName: 'Two', avatarConfig: lookA() });
  });

  it('treats the current look and name as a no-op', async () => {
    const h = setup();
    const me = await joinUser(h, 'a'.repeat(64));
    const before = h.world.presenceOf(me.userId)!.seq;
    await h.world.avatar(me.sessionId, { name: 'Casper', avatarConfig: serializeAvatar(lookA()) });
    expect(h.world.presenceOf(me.userId)!.seq).toBe(before);
    expect(h.rejected).toHaveLength(0);
  });

  it('ignores changes from unknown and dropped sessions', async () => {
    const h = setup();
    const me = await joinUser(h, 'a'.repeat(64));
    const message = { name: 'Mort', avatarConfig: serializeAvatar(lookB()) };
    await h.world.avatar('nobody', message);
    h.world.drop(me.sessionId);
    await h.world.avatar(me.sessionId, message);
    expect(h.world.presenceOf(me.userId)!.name).toBe('Casper');
    expect(h.rejected).toHaveLength(0);
  });

  it('joins with the stored look in canonical form, or none when it is not valid', async () => {
    const h = setup();
    const { aura, ...rest } = lookA();
    await h.world.join('s1', {
      userId: 'u1',
      role: 'GUEST',
      name: 'u1',
      avatarConfig: JSON.stringify({ aura, ...rest }),
    });
    expect(h.world.presenceOf('u1')!.avatarConfig).toBe(serializeAvatar(lookA()));
    await h.world.join('s2', ghost('u2'));
    expect(h.world.presenceOf('u2')!.avatarConfig).toBe('');
  });
});

describe('SpaceWorld disconnects', () => {
  it('keeps Presence, position, and Status through a drop and a reconnect within 10 s (Req 11.7, 21.7, 26.6)', async () => {
    const h = setup();
    await joinAt(h, 'u1');
    const presence = h.world.presenceOf('u1')!;
    presence.status = 'busy';
    h.world.drop('s-u1');
    h.world.move('s-u1', { col: 2, row: 1 }); // a dropped session cannot move
    await vi.advanceTimersByTimeAsync(RECONNECT_GRACE_MS - 1);
    expect(h.world.reconnect('s-u1')).toBe(true);
    await vi.advanceTimersByTimeAsync(RECONNECT_GRACE_MS * 2);
    expect(h.world.presenceOf('u1')).toBe(presence);
    expect(presence).toMatchObject({ x: 2, y: 2, status: 'busy' });
    expect(h.expired).toEqual([]);
  });

  it('removes the Presence and saves the last Tile 10 s after a drop (Req 11.6, 26.5)', async () => {
    const h = setup();
    await joinAt(h, 'u1');
    h.world.move('s-u1', { col: 1, row: 2 });
    h.world.drop('s-u1');
    await vi.advanceTimersByTimeAsync(RECONNECT_GRACE_MS - 1);
    expect(h.world.presenceOf('u1')).toBeDefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(h.world.presenceOf('u1')).toBeUndefined();
    await h.world.settled();
    expect(await h.positions.findLastPosition(SPACE, 'u1')).toEqual({
      col: 1,
      row: 2,
      direction: 'west',
    });
    expect(h.expired).toEqual(['s-u1']);
    expect(h.world.reconnect('s-u1')).toBe(false);
  });

  it('saves the last Tile and direction on leave and places the User there next time (Req 26.2, 5.2)', async () => {
    const h = setup();
    await joinAt(h, 'u1');
    h.world.move('s-u1', { col: 2, row: 3 });
    await h.world.leave('s-u1');
    expect(h.state.presences.size).toBe(0);
    expect(await h.positions.findLastPosition(SPACE, 'u1')).toEqual({
      col: 2,
      row: 3,
      direction: 'south',
    });
    await h.world.join('s-again', ghost('u1'));
    expect(h.world.presenceOf('u1')).toMatchObject({ x: 2, y: 3 });
  });

  it('still removes the Presence when the save fails and keeps the prior saved position (Req 26.7)', async () => {
    const h = setup({}, true);
    // Seed the prior value directly, bypassing the failing save.
    const prior = new MemoryLastPositionStore();
    await prior.saveLastPosition(SPACE, 'u1', { col: 1, row: 1, direction: 'north' });
    const world = new SpaceWorld({
      spaceId: SPACE,
      map: makeMap(),
      state: h.state,
      positions: {
        findLastPosition: (s, u) => prior.findLastPosition(s, u),
        saveLastPosition: (s, u, p) => h.positions.saveLastPosition(s, u, p),
      },
      send: () => undefined,
      catalog,
      profiles: h.profiles,
      rejectAvatar: () => undefined,
      chats: h.chats,
      members: h.members,
      sendChat: () => undefined,
      rejectChat: () => undefined,
      log: (m) => h.logs.push(m),
    });
    await world.join('s1', ghost('u1'));
    world.move('s1', { col: 2, row: 1 });
    await world.leave('s1');
    expect(h.state.presences.size).toBe(0);
    expect(h.logs.some((m) => m.includes('saving last position failed'))).toBe(true);
    await world.join('s2', ghost('u1'));
    expect(world.presenceOf('u1')).toMatchObject({ x: 1, y: 1 });
  });
});

describe('SpaceWorld Private_Area membership', () => {
  const LIBRARY = 'The Library';
  // The Library's doorway on the Hollowmere Office map: the Lobby Tile below it, the
  // two doorway Tiles in the wall (in no Area), and the first Tile inside The Library.
  const LOBBY_TILE: Tile = { col: 25, row: 14 };
  const DOORWAY: Tile[] = [
    { col: 25, row: 13 },
    { col: 25, row: 12 },
  ];
  const LIBRARY_TILE: Tile = { col: 25, row: 11 };

  function officeMap(): GameMap {
    const parsed = parseMapFile(
      readFileSync(HOLLOWMERE_OFFICE_MAP_PATH, 'utf8'),
      'hollowmere-office.json',
    );
    if (!parsed.ok) throw new Error(parsed.error.message);
    return parsed.value;
  }

  it('uses doorway Tiles that belong to no Area', () => {
    const map = officeMap();
    expect(areaContaining(map, LOBBY_TILE)?.name).toBe('Lobby');
    for (const t of DOORWAY) expect(areaContaining(map, t)).toBeNull();
    expect(areaContaining(map, LIBRARY_TILE)?.name).toBe(LIBRARY);
  });

  it('sets inPrivateAreaId on entering The Library and clears it on stepping out (Req 18.1, 18.8)', async () => {
    const h = setup({ map: officeMap() });
    await joinAt(h, 'u1', LOBBY_TILE);
    const presence = h.world.presenceOf('u1')!;
    expect(presence.inPrivateAreaId).toBe('');

    const decoded = new SpaceState();
    const decoder = new Decoder(decoded);
    const encoder = new Encoder(h.state);
    decoder.decode(encoder.encodeAll());
    encoder.discardChanges();
    const step = (t: Tile): string => {
      vi.advanceTimersByTime(MIN_STEP_INTERVAL_MS);
      h.world.move('s-u1', t);
      expect(presence).toMatchObject({ x: t.col, y: t.row });
      // The next patch carries the new value to other clients.
      decoder.decode(encoder.encode());
      encoder.discardChanges();
      expect(decoded.presences.get('u1')!.inPrivateAreaId).toBe(presence.inPrivateAreaId);
      return presence.inPrivateAreaId;
    };

    expect(DOORWAY.map(step)).toEqual(['', '']);
    expect(step(LIBRARY_TILE)).toBe(LIBRARY);
    expect(step(DOORWAY[1]!)).toBe('');
    expect(step(LIBRARY_TILE)).toBe(LIBRARY);
    expect([...DOORWAY].reverse().map(step)).toEqual(['', '']);
    expect(step(LOBBY_TILE)).toBe('');
    expect(h.sent).toHaveLength(0);
  });

  it('keeps inPrivateAreaId when a step is rejected', async () => {
    const h = setup({ map: officeMap() });
    await joinAt(h, 'u1', LIBRARY_TILE);
    h.world.move('s-u1', DOORWAY[1]!); // accepted: leaves The Library
    h.world.move('s-u1', LIBRARY_TILE); // rate-limited: stays on the doorway
    expect(h.world.presenceOf('u1')).toMatchObject({ x: 25, y: 12, inPrivateAreaId: '' });
  });

  it('sets inPrivateAreaId on join at a saved Tile inside a Private_Area', async () => {
    const h = setup({ map: officeMap() });
    await joinAt(h, 'u1', LIBRARY_TILE);
    expect(h.world.presenceOf('u1')).toMatchObject({
      x: LIBRARY_TILE.col,
      y: LIBRARY_TILE.row,
      inPrivateAreaId: LIBRARY,
    });
  });
});

describe('SpaceWorld media hooks', () => {
  function withMedia(failSave = false): Harness & { events: string[] } {
    const events: string[] = [];
    const h = setup(
      {
        media: {
          presenceChanged: () => events.push('changed'),
          left: (userId) => events.push(`left:${userId}`),
        },
      },
      failSave,
    );
    return { ...h, events };
  }

  it('reports join, accepted steps, and Status changes, but not rejected requests', async () => {
    const h = withMedia();
    await joinAt(h, 'u1');
    expect(h.events).toEqual(['changed']);

    h.world.move('s-u1', { col: 3, row: 2 }); // the wall: rejected
    h.world.status('s-u1', { status: 'available' }); // unchanged
    h.world.status('s-u1', { status: 'haunted' }); // invalid
    expect(h.events).toEqual(['changed']);

    h.world.move('s-u1', { col: 2, row: 3 });
    h.world.status('s-u1', { status: 'dnd' });
    expect(h.events).toEqual(['changed', 'changed', 'changed']);
  });

  it('exposes only authoritative Presence fields to the media decision (Req 13.6)', async () => {
    const h = withMedia();
    await joinAt(h, 'u1', { col: 4, row: 6 });
    h.world.status('s-u1', { status: 'busy' });
    expect(h.world.mediaPresences()).toEqual([
      { userId: 'u1', col: 4, row: 6, status: 'busy', inPrivateAreaId: '', mapId: SPACE },
    ]);
    expect(h.world.sessionOf('u1')).toBe('s-u1');
    expect(h.world.userOf('s-u1')).toBe('u1');
  });

  it('reports a leave once the Presence is gone, even when saving fails (Req 26.3, 26.7)', async () => {
    const h = withMedia(true);
    await h.world.join('s-u1', ghost('u1'));
    const leaving = h.world.leave('s-u1');
    expect(h.events).toEqual(['changed', 'left:u1']);
    expect(h.world.mediaPresences()).toEqual([]);
    await leaving;
  });

  it('does not report a leave for a session another tab already replaced', async () => {
    const h = withMedia();
    await joinAt(h, 'u1');
    await h.world.join('s-u1-tab2', ghost('u1'));
    await h.world.leave('s-u1');
    expect(h.events).toEqual(['changed', 'changed']);
  });
});

describe('SpaceWorld chat (Chat_Service)', () => {
  const sessionsOf = (h: Harness): string[] => h.delivered.map((d) => d.sessionId).sort();

  it('delivers Nearby to the sender and outside Users within Proximity_Radius, and stores nothing (Req 19.1, 19.5)', async () => {
    const h = setup();
    await joinAt(h, 'u1', { col: 0, row: 0 });
    await joinAt(h, 'u2', { col: 3, row: 0 }); // 3 Tiles away
    await joinAt(h, 'u3', { col: 7, row: 7 }); // far away
    await h.world.chat('s-u1', { channel: 'nearby', body: 'boo', clientId: 'c1' });

    expect(sessionsOf(h)).toEqual(['s-u1', 's-u2']);
    const own = h.delivered.find((d) => d.sessionId === 's-u1')!.delivery;
    const other = h.delivered.find((d) => d.sessionId === 's-u2')!.delivery;
    expect(own).toEqual({
      id: 'm1',
      channel: 'nearby',
      senderId: 'u1',
      senderName: 'u1',
      senderAvatarConfig: '',
      recipientId: '',
      body: 'boo',
      createdAt: 1_000_000,
      clientId: 'c1',
    });
    expect(other).not.toHaveProperty('clientId');
    expect(h.chats.all()).toEqual([]);
    expect(h.chatRejected).toEqual([]);
  });

  it('uses the Presence held when the message arrives', async () => {
    const h = setup();
    await joinAt(h, 'u1', { col: 0, row: 0 });
    await joinAt(h, 'u2', { col: 4, row: 0 }); // 4 Tiles: out of range
    await h.world.chat('s-u1', { channel: 'nearby', body: 'far' });
    expect(sessionsOf(h)).toEqual(['s-u1']);
    h.world.move('s-u2', { col: 3, row: 0 });
    await h.world.chat('s-u1', { channel: 'nearby', body: 'near' });
    expect(h.delivered.filter((d) => d.delivery.body === 'near').map((d) => d.sessionId)).toEqual([
      's-u1',
      's-u2',
    ]);
  });

  it('delivers Nearby from inside a Private_Area to that Private_Area only, at any distance (Req 19.2)', async () => {
    const map = parseMapFile(
      readFileSync(HOLLOWMERE_OFFICE_MAP_PATH, 'utf8'),
      'hollowmere-office.json',
    );
    if (!map.ok) throw new Error(map.error.message);
    const library = map.value.areas.find((a) => a.name === 'The Library')!;
    const inside: Tile = { col: 25, row: 11 };
    let far: Tile | null = null;
    for (let row = library.row; row < library.row + library.h; row++) {
      for (let col = library.col; col < library.col + library.w; col++) {
        const d = Math.hypot(col - inside.col, row - inside.row);
        if (d > 3.5 && isWalkable(map.value, { col, row })) far = { col, row };
      }
    }
    expect(far).not.toBeNull();

    const h = setup({ map: map.value });
    await joinAt(h, 'u1', inside);
    await joinAt(h, 'u2', far!); // same Private_Area, beyond Proximity_Radius
    await joinAt(h, 'u3', { col: 25, row: 14 }); // Lobby, 3 Tiles away
    expect(h.world.presenceOf('u2')!.inPrivateAreaId).toBe('The Library');
    await h.world.chat('s-u1', { channel: 'nearby', body: 'hush' });
    expect(sessionsOf(h)).toEqual(['s-u1', 's-u2']);

    // From the Lobby, the Users inside The Library do not receive it.
    h.delivered.length = 0;
    await h.world.chat('s-u3', { channel: 'nearby', body: 'hello?' });
    expect(sessionsOf(h)).toEqual(['s-u3']);
  });

  it('stores an Everyone message before delivering it to every connected User (Req 19.3, 19.5)', async () => {
    const deliveredAtInsert: number[] = [];
    const ref: { h?: Harness } = {};
    const h = setup(
      {},
      false,
      {},
      {
        failInsert: () => {
          deliveredAtInsert.push(ref.h!.delivered.length);
          return false;
        },
      },
    );
    ref.h = h;
    await joinAt(h, 'u1', { col: 0, row: 0 });
    await joinAt(h, 'u2', { col: 7, row: 7 });
    await joinAt(h, 'u3', { col: 7, row: 0 });
    h.world.drop('s-u3'); // in the grace window: not connected, so not delivered

    await h.world.chat('s-u1', { channel: 'everyone', body: 'hi all', clientId: 'e1' });
    expect(deliveredAtInsert).toEqual([0]);
    expect(sessionsOf(h)).toEqual(['s-u1', 's-u2']);
    expect(h.chats.all()).toEqual([
      {
        id: 'm1',
        spaceId: SPACE,
        channel: 'everyone',
        senderId: 'u1',
        recipientId: '',
        body: 'hi all',
        createdAt: 1_000_000,
        senderName: 'u1',
        senderAvatarConfig: '',
      },
    ]);
  });

  it("delivers one User's stored messages in the order they were sent", async () => {
    const h = setup();
    await joinAt(h, 'u1');
    const first = h.world.chat('s-u1', { channel: 'everyone', body: 'one' });
    const second = h.world.chat('s-u1', { channel: 'everyone', body: 'two' });
    await Promise.all([first, second]);
    expect(h.delivered.map((d) => d.delivery.body)).toEqual(['one', 'two']);
  });

  it('delivers a Direct_Message to the sender and recipient only, and stores it (Req 19.4, 19.9)', async () => {
    const h = setup();
    await joinAt(h, 'u1', { col: 0, row: 0 });
    await joinAt(h, 'u2', { col: 7, row: 7 });
    await joinAt(h, 'u3', { col: 1, row: 0 }); // right next to the sender
    await h.world.chat('s-u1', { channel: 'dm', body: 'psst', recipientId: 'u2', clientId: 'd1' });

    expect(sessionsOf(h)).toEqual(['s-u1', 's-u2']);
    expect(h.delivered.find((d) => d.sessionId === 's-u2')!.delivery).toMatchObject({
      channel: 'dm',
      senderId: 'u1',
      recipientId: 'u2',
      body: 'psst',
    });
    expect(h.chats.all()).toMatchObject([{ channel: 'dm', senderId: 'u1', recipientId: 'u2' }]);
  });

  it('stores a Direct_Message to an offline member and delivers it to the sender only', async () => {
    const h = setup();
    await joinAt(h, 'u1');
    h.members.records.set('u4', { spaceId: SPACE, userId: 'u4', role: 'GUEST', banned: false });
    await h.world.chat('s-u1', { channel: 'dm', body: 'later', recipientId: 'u4' });
    expect(sessionsOf(h)).toEqual(['s-u1']);
    expect(h.chats.all()).toMatchObject([{ recipientId: 'u4', body: 'later' }]);
  });

  it.each([
    ['a non-member', 'nobody', null],
    ['a banned member', 'u4', { spaceId: SPACE, banned: true }],
    ['a member of another Space', 'u4', { spaceId: 'space-2', banned: false }],
  ] as const)(
    'rejects a Direct_Message to %s without storing or delivering it (Req 19.10)',
    async (_case, recipientId, record) => {
      const h = setup();
      await joinAt(h, 'u1');
      await joinAt(h, 'u2');
      if (record !== null) {
        h.members.records.set(recipientId, { userId: recipientId, role: 'MEMBER', ...record });
      }
      await h.world.chat('s-u1', { channel: 'dm', body: 'hi', recipientId, clientId: 'r1' });
      expect(h.delivered).toEqual([]);
      expect(h.chats.all()).toEqual([]);
      expect(h.chatRejected).toEqual([
        {
          sessionId: 's-u1',
          rejection: {
            clientId: 'r1',
            field: 'recipientId',
            message: CHAT_RECIPIENT_REJECTED_MESSAGE,
          },
        },
      ]);
    },
  );

  it.each([
    ['everyone', {}],
    ['dm', { recipientId: 'u2' }],
  ])('delivers nothing when storing a %s message fails (Req 19.11)', async (channel, extra) => {
    const h = setup({}, false, {}, { failInsert: () => true });
    await joinAt(h, 'u1');
    await joinAt(h, 'u2');
    await h.world.chat('s-u1', { channel, body: 'lost', clientId: 'f1', ...extra });
    expect(h.delivered).toEqual([]);
    expect(h.chatRejected).toEqual([
      {
        sessionId: 's-u1',
        rejection: { clientId: 'f1', field: 'storage', message: CHAT_NOT_SENT_MESSAGE },
      },
    ]);
    expect(h.logs.some((m) => m.includes('storing chat message failed'))).toBe(true);
  });

  it('rejects an invalid body or Channel to the sender only, echoing clientId (Req 19.6)', async () => {
    const h = setup();
    await joinAt(h, 'u1');
    await joinAt(h, 'u2');
    await h.world.chat('s-u1', { channel: 'everyone', body: '   ', clientId: 'v1' });
    await h.world.chat('s-u1', { channel: 'nearby', body: 'x'.repeat(2001), clientId: 'v2' });
    await h.world.chat('s-u1', { channel: 'shout', body: 'hi', clientId: 'v3' });
    await h.world.chat('s-u1', { channel: 'dm', body: 'hi', clientId: 'x'.repeat(65) });
    await h.world.chat('s-u1', 'not an object');
    expect(h.delivered).toEqual([]);
    expect(h.chats.all()).toEqual([]);
    expect(h.chatRejected.map((r) => r.rejection)).toEqual([
      { clientId: 'v1', field: 'body', message: CHAT_BODY_RULE_MESSAGE },
      { clientId: 'v2', field: 'body', message: CHAT_BODY_RULE_MESSAGE },
      { clientId: 'v3', field: 'channel', message: expect.any(String) },
      { clientId: '', field: 'recipientId', message: CHAT_RECIPIENT_REJECTED_MESSAGE },
    ]);
    expect(h.chatRejected.every((r) => r.sessionId === 's-u1')).toBe(true);
  });

  it('sends the body exactly as typed', async () => {
    const h = setup();
    await joinAt(h, 'u1');
    const body = '  <b>boo</b> & 👻  ';
    await h.world.chat('s-u1', { channel: 'nearby', body });
    expect(h.delivered[0]!.delivery.body).toBe(body);
  });

  it('rate-limits a User to 5 messages per 2 s', async () => {
    const h = setup();
    await joinAt(h, 'u1');
    for (let i = 0; i < 6; i++) {
      await h.world.chat('s-u1', { channel: 'nearby', body: `m${i}`, clientId: `k${i}` });
    }
    expect(h.delivered).toHaveLength(5);
    expect(h.chatRejected.map((r) => r.rejection)).toEqual([
      { clientId: 'k5', field: 'rate', message: CHAT_RATE_MESSAGE },
    ]);
    vi.advanceTimersByTime(2000);
    await h.world.chat('s-u1', { channel: 'nearby', body: 'again' });
    expect(h.delivered).toHaveLength(6);
  });

  it('ignores chat from a dropped session', async () => {
    const h = setup();
    await joinAt(h, 'u1');
    h.world.drop('s-u1');
    await h.world.chat('s-u1', { channel: 'everyone', body: 'hi' });
    expect(h.delivered).toEqual([]);
    expect(h.chatRejected).toEqual([]);
  });
});
