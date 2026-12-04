import { describe, expect, it } from 'vitest';
import type { GameMap } from './map';
import {
  DEFAULT_PROXIMITY_CONFIG,
  computeSubscriptions,
  dist,
  pairKey,
  tileCenter,
  type PairKey,
  type Presence,
} from './proximity';
import type { Status } from './validation';

const W = 30;
const H = 20;
const emptyLayer = (): number[] => new Array<number>(W * H).fill(0);

const map: GameMap = {
  width: W,
  height: H,
  tileSize: 32,
  layers: {
    floor: emptyLayer(),
    walls: emptyLayer(),
    objects: emptyLayer(),
    aboveAvatar: emptyLayer(),
    effects: emptyLayer(),
  },
  objects: [],
  areas: [
    { name: 'Lobby', type: 'public', col: 0, row: 0, w: 10, h: 10 },
    { name: 'The Library', type: 'private', col: 20, row: 0, w: 10, h: 10 },
    { name: 'Focus Room', type: 'private', col: 20, row: 10, w: 10, h: 10 },
  ],
};

const cfg = DEFAULT_PROXIMITY_CONFIG;
const none = new Set<PairKey>();

function p(userId: string, col: number, row: number, status: Status = 'available'): Presence {
  return { userId, col, row, status };
}

function subs(presences: Presence[], previous: Set<PairKey> = none): string[] {
  return [...computeSubscriptions(presences, map, cfg, previous)];
}

describe('tileCenter and dist', () => {
  it('uses Tile centers', () => {
    expect(tileCenter({ col: 2, row: 3 })).toEqual({ x: 2.5, y: 3.5 });
  });

  it('is Euclidean in Tiles and symmetric', () => {
    expect(dist(p('a', 0, 0), p('b', 3, 4))).toBe(5);
    expect(dist(p('b', 3, 4), p('a', 0, 0))).toBe(5);
    expect(dist(p('a', 1, 1), p('b', 1, 1))).toBe(0);
  });
});

describe('pairKey', () => {
  it('is canonical regardless of argument order', () => {
    expect(pairKey('b', 'a')).toBe('a|b');
    expect(pairKey('a', 'b')).toBe('a|b');
  });
});

describe('computeSubscriptions: proximity (Req 13.1–13.3)', () => {
  it('connects at distances 3, sqrt(8), and sqrt(10) (all <= 3.5)', () => {
    expect(subs([p('a', 0, 0), p('b', 3, 0)])).toEqual(['a|b']);
    expect(subs([p('a', 0, 0), p('b', 2, 2)])).toEqual(['a|b']); // sqrt(8)
    expect(subs([p('a', 0, 0), p('b', 3, 1)])).toEqual(['a|b']); // sqrt(10)
  });

  it('connects at exactly Proximity_Radius (<=)', () => {
    const exact = { proximityRadius: 3, disconnectRadius: 4 };
    const set = computeSubscriptions([p('a', 0, 0), p('b', 3, 0)], map, exact, none);
    expect([...set]).toEqual(['a|b']);
  });

  it('does not open a new call in the hysteresis band (3.5 < d <= 4.5)', () => {
    // dist = 4
    expect(subs([p('a', 0, 0), p('b', 4, 0)])).toEqual([]);
    // dist = sqrt(13) ≈ 3.61
    expect(subs([p('a', 0, 0), p('b', 3, 2)])).toEqual([]);
  });

  it('keeps an existing call in the hysteresis band', () => {
    const prev = new Set(['a|b']);
    expect(subs([p('a', 0, 0), p('b', 4, 0)], prev)).toEqual(['a|b']);
    // dist = sqrt(20) ≈ 4.47
    expect(subs([p('a', 0, 0), p('b', 4, 2)], prev)).toEqual(['a|b']);
  });

  it('keeps an existing call at exactly Disconnect_Radius (<=) and closes beyond it', () => {
    const exact = { proximityRadius: 3, disconnectRadius: 4 };
    const prev = new Set(['a|b']);
    expect([...computeSubscriptions([p('a', 0, 0), p('b', 4, 0)], map, exact, prev)]).toEqual([
      'a|b',
    ]);
    expect([...computeSubscriptions([p('a', 0, 0), p('b', 5, 0)], map, exact, prev)]).toEqual([]);
  });

  it('closes an existing call beyond Disconnect_Radius (Req 13.2)', () => {
    // dist = 5
    expect(subs([p('a', 0, 0), p('b', 5, 0)], new Set(['a|b']))).toEqual([]);
  });

  it('ignores Available, Busy, and Away differences (Req 13.1)', () => {
    expect(subs([p('a', 0, 0, 'busy'), p('b', 1, 0, 'away')])).toEqual(['a|b']);
  });

  it('never connects Users on different Maps', () => {
    const a = { ...p('a', 0, 0), mapId: 'm1' };
    const b = { ...p('b', 1, 0), mapId: 'm2' };
    expect(subs([a, b])).toEqual([]);
  });

  it('decides each pair independently (Req 13.9)', () => {
    // a—b dist 3, b—c dist 3, a—c dist 6
    const ps = [p('a', 0, 0), p('b', 3, 0), p('c', 6, 0)];
    const prev = new Set(['a|b', 'b|c', 'a|c']);
    expect(subs(ps, prev)).toEqual(['a|b', 'b|c']);
  });

  it('returns sorted, canonical keys independent of input order', () => {
    const ps = [p('z', 0, 0), p('m', 1, 0), p('a', 2, 0)];
    const expected = ['a|m', 'a|z', 'm|z'];
    expect(subs(ps)).toEqual(expected);
    expect(subs([...ps].reverse())).toEqual(expected);
  });
});

describe('computeSubscriptions: Do Not Disturb (Req 13.4, 13.5, 13.8, 18.7)', () => {
  it('excludes a pair when either User has DND, at any distance', () => {
    expect(subs([p('a', 0, 0, 'dnd'), p('b', 0, 0)])).toEqual([]);
    expect(subs([p('a', 0, 0), p('b', 1, 0, 'dnd')])).toEqual([]);
  });

  it('closes existing calls when a User switches to DND (Req 13.5)', () => {
    const prev = new Set(['a|b', 'a|c', 'b|c']);
    expect(subs([p('a', 0, 0, 'dnd'), p('b', 1, 0), p('c', 2, 0)], prev)).toEqual(['b|c']);
  });

  it('reconnects when a User leaves DND within Proximity_Radius (Req 13.8)', () => {
    expect(subs([p('a', 0, 0, 'available'), p('b', 1, 0)])).toEqual(['a|b']);
  });

  it('gives a DND User inside a Private_Area no subscriptions (Req 18.7)', () => {
    const ps = [p('a', 21, 1, 'dnd'), p('b', 22, 1), p('c', 28, 8)];
    expect(subs(ps)).toEqual(['b|c']);
  });

  it('reconnects a User inside a Private_Area who leaves DND (Req 18.9)', () => {
    const ps = [p('a', 21, 1, 'away'), p('b', 22, 1), p('c', 28, 8)];
    expect(subs(ps)).toEqual(['a|b', 'a|c', 'b|c']);
  });
});

describe('computeSubscriptions: Private_Areas (Req 13.7, 18.2, 18.6)', () => {
  it('connects co-members of a Private_Area regardless of distance (Req 18.2)', () => {
    // dist ≈ 11.4, far beyond Disconnect_Radius
    expect(subs([p('a', 20, 0), p('b', 29, 9)])).toEqual(['a|b']);
  });

  it('never connects a User inside a Private_Area to a User outside it (Req 13.7, 18.6)', () => {
    // a inside The Library at col 20; b outside at col 19, distance 1
    expect(subs([p('a', 20, 0), p('b', 19, 0)], new Set(['a|b']))).toEqual([]);
  });

  it('never connects Users in different Private_Areas', () => {
    // a in The Library (row 9), b in Focus Room (row 10), distance 1
    expect(subs([p('a', 20, 9), p('b', 20, 10)])).toEqual([]);
  });

  it('treats public Areas as outside every Private_Area', () => {
    expect(subs([p('a', 9, 0), p('b', 11, 0)])).toEqual(['a|b']);
  });

  it('uses Presence inPrivateAreaId when given ("" and null mean none)', () => {
    const inside: Presence = { ...p('a', 0, 0), inPrivateAreaId: 'The Library' };
    const outsideEmpty: Presence = { ...p('b', 1, 0), inPrivateAreaId: '' };
    const outsideNull: Presence = { ...p('c', 2, 0), inPrivateAreaId: null };
    expect(subs([inside, outsideEmpty, outsideNull])).toEqual(['b|c']);

    const farMember: Presence = { ...p('d', 15, 15), inPrivateAreaId: 'The Library' };
    expect(subs([inside, farMember])).toEqual(['a|d']);
  });
});
