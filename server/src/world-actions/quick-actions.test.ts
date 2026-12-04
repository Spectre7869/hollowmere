import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ACTION_DENIED_MESSAGE,
  dist,
  isWalkable,
  KNOCK_HEARD_MESSAGE,
  KNOCK_MESSAGE,
  KNOCK_RESULT_MESSAGE,
  parseMapFile,
  REACTION_MESSAGE,
  REACTION_SHOWN_MESSAGE,
  RING_MESSAGE,
  RING_RECEIVED_MESSAGE,
  TRICK_OR_TREAT_MESSAGE,
  TRICK_OR_TREAT_RECEIVED_MESSAGE,
  WAVE_MESSAGE,
  WAVE_RECEIVED_MESSAGE,
  WAVE_SHOWN_MESSAGE,
  type GameMap,
  type PartCatalog,
  type Tile,
} from '@hollowmere/shared';
import { MemoryChatStore } from '../chat-store';
import { MemoryLastPositionStore } from '../last-position-store';
import { MemorySessionStore } from '../memory-session-store';
import { MemorySpaceStore } from '../memory-space-store';
import { loadPartCatalog } from '../part-catalog';
import { SpaceState } from '../presence-schema';
import { createRateLimits } from '../rate-limits';
import { HOLLOWMERE_OFFICE_MAP_PATH } from '../space-templates';
import { SpaceWorld } from '../space-world';
import { RATE_DENIED_MESSAGE, type WorldActionMap } from './context';
import {
  createQuickActions,
  KNOCK_INVALID_MESSAGE,
  TARGET_DND_MESSAGE,
  TARGET_INVALID_MESSAGE,
} from './quick-actions';

const SPACE = 'space-1';
const LIBRARY = 'The Library';
const FOCUS = 'Focus Room';

interface Sent {
  sessionId: string;
  type: string;
  payload: Record<string, unknown>;
}

let catalog: PartCatalog;
let map: GameMap;
let world: SpaceWorld;
let positions: MemoryLastPositionStore;
let sent: Sent[];
let actions: WorldActionMap;
let ids: number;

beforeAll(async () => {
  const loaded = await loadPartCatalog();
  if (!loaded.ok) throw new Error(loaded.error.message);
  catalog = loaded.value;
  const parsed = parseMapFile(
    readFileSync(HOLLOWMERE_OFFICE_MAP_PATH, 'utf8'),
    'hollowmere-office.json',
  );
  if (!parsed.ok) throw new Error(parsed.error.message);
  map = parsed.value;
});

/** Walkable Tiles of an Area in row-major order. */
function walkableIn(areaName: string): Tile[] {
  const area = map.areas.find((a) => a.name === areaName);
  if (area === undefined) throw new Error(`no Area ${areaName}`);
  const out: Tile[] = [];
  for (let row = area.row; row < area.row + area.h; row += 1) {
    for (let col = area.col; col < area.col + area.w; col += 1) {
      if (isWalkable(map, { col, row })) out.push({ col, row });
    }
  }
  return out;
}

const at = (t: Tile) => ({ userId: '', status: 'available' as const, ...t });
/** A walkable Lobby Tile at most `max` Tiles from `from`, other than `from`. */
function lobbyNear(from: Tile, max: number, skip: Tile[] = []): Tile {
  const found = walkableIn('Lobby').find(
    (t) =>
      dist(at(t), at(from)) <= max &&
      ![from, ...skip].some((s) => s.col === t.col && s.row === t.row),
  );
  if (found === undefined) throw new Error('no near Lobby Tile');
  return found;
}
function lobbyFar(from: Tile, min: number): Tile {
  const found = walkableIn('Lobby').find((t) => dist(at(t), at(from)) > min);
  if (found === undefined) throw new Error('no far Lobby Tile');
  return found;
}

const sid = (userId: string): string => `s-${userId}`;
const to = (userId: string, type: string): Sent[] =>
  sent.filter((m) => m.sessionId === sid(userId) && m.type === type);
const lastDenied = (userId: string): Record<string, unknown> | undefined =>
  to(userId, ACTION_DENIED_MESSAGE).at(-1)?.payload;
const receiversOf = (type: string): string[] =>
  [...new Set(sent.filter((m) => m.type === type).map((m) => m.sessionId.slice(2)))].sort();

async function joinAt(userId: string, tile: Tile): Promise<void> {
  await positions.saveLastPosition(SPACE, userId, { ...tile, direction: 'south' });
  await world.join(sid(userId), { userId, name: `N-${userId}`, avatarConfig: '{}', role: 'GUEST' });
  const p = world.presenceOf(userId)!;
  // The saved Tile must be used, or the scenario is not the one described.
  expect({ col: p.x, row: p.y }).toEqual(tile);
}

const act = (type: string, from: string, message: unknown): Promise<void> =>
  Promise.resolve(actions[type]?.(sid(from), message));
const advance = (ms: number) => vi.setSystemTime(Date.now() + ms);
const setDnd = (userId: string) => world.status(sid(userId), { status: 'dnd' });

let lobbyA: Tile;
let lobbyB: Tile;
let lobbyFarTile: Tile;
let library: Tile[];

beforeEach(async () => {
  vi.useFakeTimers();
  vi.setSystemTime(1_000_000);
  sent = [];
  ids = 0;
  positions = new MemoryLastPositionStore();
  world = new SpaceWorld({
    spaceId: SPACE,
    map,
    state: new SpaceState(),
    positions,
    send: () => undefined,
    catalog,
    profiles: new MemorySessionStore(),
    rejectAvatar: () => undefined,
    chats: new MemoryChatStore(),
    members: new MemorySpaceStore(),
    sendChat: () => undefined,
    rejectChat: () => undefined,
    sendMessage: (sessionId, type, payload) =>
      sent.push({ sessionId, type, payload: payload as Record<string, unknown> }),
    limits: createRateLimits(() => Date.now()),
    random: { next: () => 0.5 },
    log: () => undefined,
  });
  actions = createQuickActions({
    map,
    presences: () => world.mediaPresences(),
    newId: () => `r${++ids}`,
  })(world.context);
  lobbyA = walkableIn('Lobby')[20]!;
  lobbyB = lobbyNear(lobbyA, 2);
  lobbyFarTile = lobbyFar(lobbyA, 6);
  library = walkableIn(LIBRARY);
  // a and b talk in the Lobby, c is far away in the Lobby, d and e are in The Library.
  await joinAt('a', lobbyA);
  await joinAt('b', lobbyB);
  await joinAt('c', lobbyFarTile);
  await joinAt('d', library[0]!);
  await joinAt('e', library[1]!);
  sent = [];
});

afterEach(() => {
  vi.useRealTimers();
});

describe('wave', () => {
  it('sends wave:received to the target and wave:shown to sender, target, and nearby', async () => {
    await act(WAVE_MESSAGE, 'a', { targetId: 'd' });
    expect(receiversOf(WAVE_RECEIVED_MESSAGE)).toEqual(['d']);
    expect(to('d', WAVE_RECEIVED_MESSAGE)[0]?.payload).toEqual({ fromId: 'a', fromName: 'N-a' });
    // b is near a; c is far, e is in The Library: neither sees the icon.
    expect(receiversOf(WAVE_SHOWN_MESSAGE)).toEqual(['a', 'b', 'd']);
    expect(to('a', WAVE_SHOWN_MESSAGE)[0]?.payload).toEqual({ userId: 'a', at: Date.now() });
    expect(to('a', WAVE_SHOWN_MESSAGE)).toHaveLength(1);
  });

  it('denies a self-target, an unknown target, and another Map with the same invalid reply', async () => {
    world.presenceOf('c')!.mapId = 'other-map';
    for (const targetId of ['a', 'nobody', 'c']) {
      await act(WAVE_MESSAGE, 'a', { targetId });
      expect(lastDenied('a')).toEqual({
        action: WAVE_MESSAGE,
        reason: 'invalid',
        field: 'targetId',
        message: TARGET_INVALID_MESSAGE,
      });
    }
    expect(receiversOf(WAVE_RECEIVED_MESSAGE)).toEqual([]);
    expect(receiversOf(WAVE_SHOWN_MESSAGE)).toEqual([]);
  });

  it('answers dnd to the sender only and delivers nothing to a Do Not Disturb target', async () => {
    setDnd('b');
    await act(WAVE_MESSAGE, 'a', { targetId: 'b' });
    expect(lastDenied('a')).toMatchObject({ reason: 'dnd', message: TARGET_DND_MESSAGE });
    expect(receiversOf(ACTION_DENIED_MESSAGE)).toEqual(['a']);
    expect(receiversOf(WAVE_RECEIVED_MESSAGE)).toEqual([]);
    expect(receiversOf(WAVE_SHOWN_MESSAGE)).toEqual([]);
  });

  it('rejects a missing targetId as invalid and ignores a non-object payload', async () => {
    await act(WAVE_MESSAGE, 'a', {});
    expect(lastDenied('a')).toMatchObject({ reason: 'invalid', field: 'targetId' });
    sent = [];
    await act(WAVE_MESSAGE, 'a', 'b');
    expect(sent).toEqual([]);
  });

  it('allows one Wave per target per 10 s (waveTarget)', async () => {
    await act(WAVE_MESSAGE, 'a', { targetId: 'b' });
    await act(WAVE_MESSAGE, 'a', { targetId: 'b' });
    expect(lastDenied('a')).toMatchObject({ reason: 'rate', message: RATE_DENIED_MESSAGE });
    expect(to('b', WAVE_RECEIVED_MESSAGE)).toHaveLength(1);
    // Another target is a separate bucket.
    await act(WAVE_MESSAGE, 'a', { targetId: 'c' });
    expect(to('c', WAVE_RECEIVED_MESSAGE)).toHaveLength(1);
    advance(10_000);
    await act(WAVE_MESSAGE, 'a', { targetId: 'b' });
    expect(to('b', WAVE_RECEIVED_MESSAGE)).toHaveLength(2);
  });

  it('allows 10 Waves per minute in total (waveAll)', async () => {
    const lobby = walkableIn('Lobby').filter(
      (t) => ![lobbyA, lobbyB, lobbyFarTile].some((s) => s.col === t.col && s.row === t.row),
    );
    for (let i = 0; i < 11; i += 1) await joinAt(`w${i}`, lobby[40 + i]!);
    sent = [];
    for (let i = 0; i < 10; i += 1) await act(WAVE_MESSAGE, 'a', { targetId: `w${i}` });
    expect(to('a', ACTION_DENIED_MESSAGE)).toEqual([]);
    await act(WAVE_MESSAGE, 'a', { targetId: 'w10' });
    expect(lastDenied('a')).toMatchObject({ reason: 'rate' });
    expect(to('w10', WAVE_RECEIVED_MESSAGE)).toEqual([]);
  });
});

describe('trick or treat (Req 59.7)', () => {
  it('sends trickortreat:received with the sender name and choice to the target only', async () => {
    await act(TRICK_OR_TREAT_MESSAGE, 'd', { to: 'a', choice: 'treat' });
    expect(receiversOf(TRICK_OR_TREAT_RECEIVED_MESSAGE)).toEqual(['a']);
    expect(to('a', TRICK_OR_TREAT_RECEIVED_MESSAGE)[0]?.payload).toEqual({
      fromName: 'N-d',
      choice: 'treat',
    });
    advance(10_000);
    await act(TRICK_OR_TREAT_MESSAGE, 'd', { to: 'a', choice: 'trick' });
    expect(to('a', TRICK_OR_TREAT_RECEIVED_MESSAGE)[1]?.payload).toEqual({
      fromName: 'N-d',
      choice: 'trick',
    });
  });

  it('denies a self-target, an unknown target, and another Map with the same invalid reply', async () => {
    world.presenceOf('c')!.mapId = 'other-map';
    for (const target of ['d', 'nobody', 'c']) {
      await act(TRICK_OR_TREAT_MESSAGE, 'd', { to: target, choice: 'treat' });
      expect(lastDenied('d')).toEqual({
        action: TRICK_OR_TREAT_MESSAGE,
        reason: 'invalid',
        field: 'to',
        message: TARGET_INVALID_MESSAGE,
      });
    }
    expect(receiversOf(TRICK_OR_TREAT_RECEIVED_MESSAGE)).toEqual([]);
  });

  it('answers dnd to the sender only for a Do Not Disturb target', async () => {
    setDnd('a');
    await act(TRICK_OR_TREAT_MESSAGE, 'd', { to: 'a', choice: 'trick' });
    expect(lastDenied('d')).toMatchObject({ reason: 'dnd', message: TARGET_DND_MESSAGE });
    expect(receiversOf(ACTION_DENIED_MESSAGE)).toEqual(['d']);
    expect(receiversOf(TRICK_OR_TREAT_RECEIVED_MESSAGE)).toEqual([]);
  });

  it('rejects a missing target or an unknown choice, and ignores a non-object payload', async () => {
    await act(TRICK_OR_TREAT_MESSAGE, 'd', { choice: 'treat' });
    expect(lastDenied('d')).toMatchObject({ reason: 'invalid', field: 'to' });
    await act(TRICK_OR_TREAT_MESSAGE, 'd', { to: 'a', choice: 'boo' });
    expect(lastDenied('d')).toMatchObject({ reason: 'invalid', field: 'choice' });
    sent = [];
    await act(TRICK_OR_TREAT_MESSAGE, 'd', 'a');
    expect(sent).toEqual([]);
  });

  it('allows one per target per 10 s (trickTarget) and 10 per minute (trickAll)', async () => {
    await act(TRICK_OR_TREAT_MESSAGE, 'd', { to: 'a', choice: 'treat' });
    await act(TRICK_OR_TREAT_MESSAGE, 'd', { to: 'a', choice: 'trick' });
    expect(lastDenied('d')).toMatchObject({ reason: 'rate', message: RATE_DENIED_MESSAGE });
    expect(to('a', TRICK_OR_TREAT_RECEIVED_MESSAGE)).toHaveLength(1);
    const lobby = walkableIn('Lobby').filter(
      (t) => ![lobbyA, lobbyB, lobbyFarTile].some((s) => s.col === t.col && s.row === t.row),
    );
    for (let i = 0; i < 10; i += 1) await joinAt(`t${i}`, lobby[40 + i]!);
    sent = [];
    // 1 already counted for a; 9 more reach the global limit of 10.
    for (let i = 0; i < 9; i += 1) {
      await act(TRICK_OR_TREAT_MESSAGE, 'd', { to: `t${i}`, choice: 'treat' });
    }
    expect(to('d', ACTION_DENIED_MESSAGE)).toEqual([]);
    await act(TRICK_OR_TREAT_MESSAGE, 'd', { to: 't9', choice: 'treat' });
    expect(lastDenied('d')).toMatchObject({ reason: 'rate' });
    expect(to('t9', TRICK_OR_TREAT_RECEIVED_MESSAGE)).toEqual([]);
  });
});

describe('knock', () => {
  it('delivers knock:heard to the Users inside and reports the count', async () => {
    await act(KNOCK_MESSAGE, 'a', { areaId: LIBRARY });
    expect(receiversOf(KNOCK_HEARD_MESSAGE)).toEqual(['d', 'e']);
    expect(to('d', KNOCK_HEARD_MESSAGE)[0]?.payload).toEqual({
      userId: 'a',
      name: 'N-a',
      areaId: LIBRARY,
      at: Date.now(),
    });
    expect(to('a', KNOCK_RESULT_MESSAGE)[0]?.payload).toEqual({ areaId: LIBRARY, delivered: 2 });
  });

  it('reaches only the insiders who are not Do Not Disturb', async () => {
    setDnd('e');
    await act(KNOCK_MESSAGE, 'a', { areaId: LIBRARY });
    expect(receiversOf(KNOCK_HEARD_MESSAGE)).toEqual(['d']);
    expect(to('a', KNOCK_RESULT_MESSAGE)[0]?.payload).toEqual({ areaId: LIBRARY, delivered: 1 });
  });

  it('answers delivered 0 for an empty room', async () => {
    await act(KNOCK_MESSAGE, 'a', { areaId: FOCUS });
    expect(receiversOf(KNOCK_HEARD_MESSAGE)).toEqual([]);
    expect(to('a', KNOCK_RESULT_MESSAGE)[0]?.payload).toEqual({ areaId: FOCUS, delivered: 0 });
  });

  it('denies a knock from inside the room, on a public Area, and on an unknown Area alike', async () => {
    for (const [from, areaId] of [
      ['d', LIBRARY],
      ['a', 'Lobby'],
      ['a', 'Nowhere'],
    ] as const) {
      await act(KNOCK_MESSAGE, from, { areaId });
      expect(lastDenied(from)).toEqual({
        action: KNOCK_MESSAGE,
        reason: 'invalid',
        field: 'areaId',
        message: KNOCK_INVALID_MESSAGE,
      });
    }
    expect(receiversOf(KNOCK_HEARD_MESSAGE)).toEqual([]);
    expect(receiversOf(KNOCK_RESULT_MESSAGE)).toEqual([]);
  });

  it('allows one Knock per Private_Area per 10 s (knockArea)', async () => {
    await act(KNOCK_MESSAGE, 'a', { areaId: LIBRARY });
    await act(KNOCK_MESSAGE, 'a', { areaId: LIBRARY });
    expect(lastDenied('a')).toMatchObject({ reason: 'rate' });
    expect(to('d', KNOCK_HEARD_MESSAGE)).toHaveLength(1);
    await act(KNOCK_MESSAGE, 'a', { areaId: FOCUS });
    expect(to('a', KNOCK_RESULT_MESSAGE)).toHaveLength(2);
    advance(10_000);
    await act(KNOCK_MESSAGE, 'a', { areaId: LIBRARY });
    expect(to('d', KNOCK_HEARD_MESSAGE)).toHaveLength(2);
  });

  it('allows 6 Knocks per minute in total (knockAll)', async () => {
    const rooms = map.areas.filter((a) => a.type === 'private').map((a) => a.name);
    expect(rooms).toHaveLength(4);
    for (const areaId of rooms) await act(KNOCK_MESSAGE, 'a', { areaId });
    advance(10_000);
    for (const areaId of rooms.slice(0, 2)) await act(KNOCK_MESSAGE, 'a', { areaId });
    expect(to('a', ACTION_DENIED_MESSAGE)).toEqual([]);
    await act(KNOCK_MESSAGE, 'a', { areaId: rooms[2] });
    expect(lastDenied('a')).toMatchObject({ reason: 'rate' });
    expect(to('a', KNOCK_RESULT_MESSAGE)).toHaveLength(6);
  });
});

describe('ring', () => {
  it('sends ring:received with the Area of the ringer', async () => {
    await act(RING_MESSAGE, 'd', { targetId: 'a' });
    expect(receiversOf(RING_RECEIVED_MESSAGE)).toEqual(['a']);
    expect(to('a', RING_RECEIVED_MESSAGE)[0]?.payload).toEqual({
      fromId: 'd',
      fromName: 'N-d',
      areaName: LIBRARY,
    });
  });

  it("sends an empty areaName when the ringer's Tile is in no Area", async () => {
    // (25, 13) is the Library doorway, which belongs to no Area.
    await joinAt('x', { col: 25, row: 13 });
    await act(RING_MESSAGE, 'x', { targetId: 'a' });
    expect(to('a', RING_RECEIVED_MESSAGE)[0]?.payload).toEqual({
      fromId: 'x',
      fromName: 'N-x',
      areaName: '',
    });
  });

  it('denies self, unknown, and Do Not Disturb targets', async () => {
    await act(RING_MESSAGE, 'a', { targetId: 'a' });
    expect(lastDenied('a')).toMatchObject({ reason: 'invalid', message: TARGET_INVALID_MESSAGE });
    await act(RING_MESSAGE, 'a', { targetId: 'nobody' });
    expect(lastDenied('a')).toMatchObject({ reason: 'invalid', message: TARGET_INVALID_MESSAGE });
    setDnd('b');
    await act(RING_MESSAGE, 'a', { targetId: 'b' });
    expect(lastDenied('a')).toMatchObject({ reason: 'dnd' });
    expect(receiversOf(RING_RECEIVED_MESSAGE)).toEqual([]);
  });

  it('allows one Ring per target per 30 s (ringTarget)', async () => {
    await act(RING_MESSAGE, 'a', { targetId: 'b' });
    advance(29_000);
    await act(RING_MESSAGE, 'a', { targetId: 'b' });
    expect(lastDenied('a')).toMatchObject({ reason: 'rate' });
    advance(1_000);
    await act(RING_MESSAGE, 'a', { targetId: 'b' });
    expect(to('b', RING_RECEIVED_MESSAGE)).toHaveLength(2);
  });

  it('allows 6 Rings per minute in total (ringAll)', async () => {
    await joinAt('f', library[2]!);
    await joinAt('g', library[3]!);
    sent = [];
    for (const targetId of ['b', 'c', 'd', 'e', 'f', 'g']) {
      await act(RING_MESSAGE, 'a', { targetId });
    }
    expect(to('a', ACTION_DENIED_MESSAGE)).toEqual([]);
    await joinAt('h', library[4]!);
    await act(RING_MESSAGE, 'a', { targetId: 'h' });
    expect(lastDenied('a')).toMatchObject({ reason: 'rate' });
    expect(to('h', RING_RECEIVED_MESSAGE)).toEqual([]);
  });
});

describe('reaction', () => {
  it('sends reaction:shown to the sender and nearby Users only, Do Not Disturb included', async () => {
    setDnd('b');
    await act(REACTION_MESSAGE, 'a', { icon: 'heart' });
    expect(receiversOf(REACTION_SHOWN_MESSAGE)).toEqual(['a', 'b']);
    expect(to('b', REACTION_SHOWN_MESSAGE)[0]?.payload).toEqual({
      id: 'r1',
      userId: 'a',
      icon: 'heart',
      at: Date.now(),
    });
  });

  it('reaches everyone in the same Private_Area at any distance', async () => {
    await act(REACTION_MESSAGE, 'd', { icon: 'ghost' });
    expect(receiversOf(REACTION_SHOWN_MESSAGE)).toEqual(['d', 'e']);
  });

  it('rejects an icon outside REACTION_ICONS', async () => {
    await act(REACTION_MESSAGE, 'a', { icon: 'skull' });
    expect(lastDenied('a')).toMatchObject({ reason: 'invalid', field: 'icon' });
    expect(receiversOf(REACTION_SHOWN_MESSAGE)).toEqual([]);
  });

  it('allows 6 reactions per 3 s (reaction)', async () => {
    for (let i = 0; i < 6; i += 1) await act(REACTION_MESSAGE, 'a', { icon: 'clap' });
    await act(REACTION_MESSAGE, 'a', { icon: 'clap' });
    expect(lastDenied('a')).toMatchObject({ reason: 'rate' });
    expect(to('a', REACTION_SHOWN_MESSAGE)).toHaveLength(6);
    advance(3_000);
    await act(REACTION_MESSAGE, 'a', { icon: 'clap' });
    expect(to('a', REACTION_SHOWN_MESSAGE)).toHaveLength(7);
  });
});
