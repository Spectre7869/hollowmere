import { describe, expect, it } from 'vitest';
import type { GameMap } from './map';
import {
  DEFAULT_PROXIMITY_CONFIG,
  computeSubscriptions,
  pairKey,
  type PairKey,
  type Presence,
} from './proximity';
import { audioAudience, peersOf, screenShareAudience } from './screen-share';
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
  ],
};

function p(userId: string, col: number, row: number, status: Status = 'available'): Presence {
  return { userId, col, row, status };
}

function desiredFor(presences: Presence[], previous: Set<PairKey> = new Set()): Set<PairKey> {
  return computeSubscriptions(presences, map, DEFAULT_PROXIMITY_CONFIG, previous);
}

describe('peersOf', () => {
  it('returns the other side of every pair that holds the User, sorted', () => {
    const desired = new Set<PairKey>([pairKey('b', 'a'), pairKey('a', 'c'), pairKey('b', 'c')]);
    expect(peersOf('a', desired)).toEqual(['b', 'c']);
    expect(peersOf('b', desired)).toEqual(['a', 'c']);
    expect(peersOf('z', desired)).toEqual([]);
  });

  it('does not match a User id that is only a prefix of another', () => {
    expect(peersOf('a', new Set<PairKey>([pairKey('ab', 'c')]))).toEqual([]);
  });

  it('returns an empty list for an empty pair set', () => {
    expect(peersOf('a', new Set())).toEqual([]);
  });
});

describe('screenShareAudience and audioAudience', () => {
  it('give a Proximity_Call pair each other as the audience', () => {
    const desired = desiredFor([p('a', 2, 2), p('b', 4, 2)]);
    expect(screenShareAudience('a', desired)).toEqual(['b']);
    expect(screenShareAudience('b', desired)).toEqual(['a']);
    expect(audioAudience('a', desired)).toEqual(screenShareAudience('a', desired));
  });

  it('give every other User in a Private_Area group, at any distance', () => {
    const desired = desiredFor([
      p('a', 20, 0),
      p('b', 29, 9),
      p('c', 25, 5),
      p('outside', 21, 12), // outside the room, but close to nobody
    ]);
    expect(screenShareAudience('a', desired)).toEqual(['b', 'c']);
    expect(screenShareAudience('b', desired)).toEqual(['a', 'c']);
    expect(screenShareAudience('c', desired)).toEqual(['a', 'b']);
    expect(screenShareAudience('outside', desired)).toEqual([]);
  });

  it('exclude a User outside the Private_Area even when standing next to the door', () => {
    const desired = desiredFor([p('in', 20, 0), p('out', 19, 0)]);
    expect(screenShareAudience('in', desired)).toEqual([]);
    expect(screenShareAudience('out', desired)).toEqual([]);
  });

  it('give a Do Not Disturb sharer an empty audience, and never list a DND User', () => {
    const desired = desiredFor([p('dnd', 2, 2, 'dnd'), p('a', 3, 2), p('b', 4, 2)]);
    expect(screenShareAudience('dnd', desired)).toEqual([]);
    expect(audioAudience('dnd', desired)).toEqual([]);
    expect(screenShareAudience('a', desired)).toEqual(['b']);
    expect(screenShareAudience('b', desired)).toEqual(['a']);
  });

  it('do not link a third User to a User who is only near the middle one', () => {
    // a and c are 6 Tiles apart (out of range); b stands between them within 3 Tiles of both.
    const desired = desiredFor([p('a', 0, 5), p('b', 3, 5), p('c', 6, 5)]);
    expect(screenShareAudience('b', desired)).toEqual(['a', 'c']);
    expect(screenShareAudience('a', desired)).toEqual(['b']);
    expect(screenShareAudience('c', desired)).toEqual(['b']);
  });

  it('keep a pair in the hysteresis band only while it was already paired', () => {
    const presences = [p('a', 0, 0), p('b', 4, 0)]; // 4 Tiles apart
    expect(screenShareAudience('a', desiredFor(presences))).toEqual([]);
    expect(screenShareAudience('a', desiredFor(presences, new Set([pairKey('a', 'b')])))).toEqual([
      'b',
    ]);
  });
});
