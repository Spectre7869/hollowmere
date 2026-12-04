import { describe, expect, it } from 'vitest';
import {
  chebyshevToObject,
  inFacingZone,
  interactionView,
  nearestInteractive,
} from './interaction';
import type { MapObject } from './map';

const obj = (id: string, col: number, row: number, w = 1, h = 1): MapObject => ({
  id,
  type: 'bookshelf',
  col,
  row,
  w,
  h,
  props: {},
});

describe('chebyshevToObject', () => {
  it('is 0 inside and counts diagonals as 1', () => {
    const o = obj('a', 5, 5, 2, 1);
    expect(chebyshevToObject({ col: 6, row: 5 }, o)).toBe(0);
    expect(chebyshevToObject({ col: 4, row: 4 }, o)).toBe(1);
    expect(chebyshevToObject({ col: 7, row: 6 }, o)).toBe(1);
    expect(chebyshevToObject({ col: 8, row: 5 }, o)).toBe(2);
    expect(chebyshevToObject({ col: 5, row: 7 }, o)).toBe(2);
  });
});

describe('inFacingZone', () => {
  it('includes the ±45° boundaries and excludes beyond them', () => {
    expect(inFacingZone(1, -1, 'north')).toBe(true);
    expect(inFacingZone(-1, -1, 'north')).toBe(true);
    expect(inFacingZone(1.5, -1, 'north')).toBe(false);
    expect(inFacingZone(1, 0, 'east')).toBe(true);
    expect(inFacingZone(1, 1, 'east')).toBe(true);
    expect(inFacingZone(1, 1, 'south')).toBe(true);
    expect(inFacingZone(0.5, 1, 'west')).toBe(false);
    expect(inFacingZone(0, 0, 'south')).toBe(false);
  });
});

describe('nearestInteractive', () => {
  const avatar = { col: 5, row: 5 };

  it('returns null when nothing is within 1 Tile', () => {
    expect(nearestInteractive(avatar, 'south', [obj('far', 7, 5), obj('far2', 3, 3)])).toBeNull();
    expect(nearestInteractive(avatar, 'south', [])).toBeNull();
  });

  it('finds an object on a diagonal neighbor', () => {
    expect(nearestInteractive(avatar, 'north', [obj('d', 6, 6)])?.id).toBe('d');
  });

  it('reaches a multi-tile object through any occupied Tile', () => {
    // A 2-wide whiteboard at cols 6–7: the Avatar touches col 6 even though the center is 2 away.
    const board = { ...obj('board', 6, 4, 2, 1), type: 'chalkboard' as const };
    expect(nearestInteractive(avatar, 'south', [board])?.id).toBe('board');
  });

  it('picks the smallest center distance', () => {
    const diagonal = obj('diag', 4, 4);
    const side = obj('side', 6, 5);
    expect(nearestInteractive(avatar, 'north', [diagonal, side])?.id).toBe('side');
  });

  it('measures to the center of a multi-tile object', () => {
    // The 2×2 object touches the Avatar's east neighbor, but its center (7, 5) is
    // √2.5 from the Avatar's center (5.5, 5.5); the Tile to the north is 1 away.
    const big = obj('big', 6, 4, 2, 2);
    const north = obj('north', 5, 4);
    expect(nearestInteractive(avatar, 'east', [big, north])?.id).toBe('north');
  });

  it('breaks distance ties by facing direction', () => {
    const north = obj('n', 5, 4);
    const south = obj('s', 5, 6);
    const west = obj('w', 4, 5);
    const east = obj('e', 6, 5);
    const all = [north, south, west, east];
    expect(nearestInteractive(avatar, 'north', all)?.id).toBe('n');
    expect(nearestInteractive(avatar, 'south', all)?.id).toBe('s');
    expect(nearestInteractive(avatar, 'west', all)?.id).toBe('w');
    expect(nearestInteractive(avatar, 'east', all)?.id).toBe('e');
  });

  it('treats a diagonal on the 45° boundary as in the facing zone', () => {
    const ne = obj('ne', 6, 4);
    const sw = obj('sw', 4, 6);
    expect(nearestInteractive(avatar, 'north', [sw, ne])?.id).toBe('ne');
    expect(nearestInteractive(avatar, 'east', [sw, ne])?.id).toBe('ne');
    expect(nearestInteractive(avatar, 'west', [ne, sw])?.id).toBe('sw');
  });

  it('falls back to Map_File order when neither or both are in the facing zone', () => {
    const west = obj('w', 4, 5);
    const east = obj('e', 6, 5);
    expect(nearestInteractive(avatar, 'north', [west, east])?.id).toBe('w');
    expect(nearestInteractive(avatar, 'north', [east, west])?.id).toBe('e');
    // Both NE and NW lie on the north zone's boundaries.
    const ne = obj('ne', 6, 4);
    const nw = obj('nw', 4, 4);
    expect(nearestInteractive(avatar, 'north', [ne, nw])?.id).toBe('ne');
    expect(nearestInteractive(avatar, 'north', [nw, ne])?.id).toBe('nw');
  });
});

describe('interactionView', () => {
  it('marks the same object for hint and highlight, or nothing', () => {
    const objects = [obj('a', 6, 5), obj('b', 4, 5)];
    expect(interactionView({ col: 5, row: 5 }, 'west', objects)).toEqual({
      hintObjectId: 'b',
      highlightedObjectId: 'b',
    });
    expect(interactionView({ col: 9, row: 9 }, 'west', objects)).toEqual({
      hintObjectId: null,
      highlightedObjectId: null,
    });
  });
});
