import { describe, expect, it } from 'vitest';
import type { Area, GameMap, Tile } from './map';
import { chooseSpawnTile, findSpawnArea, SPAWN_AREA_NAME, type RandomSource } from './spawn';

/** Builds a GameMap with Collision_Tiles at the given Tiles. */
function makeMap(width: number, height: number, walls: Tile[], areas: Area[]): GameMap {
  const count = width * height;
  const wallLayer = new Array<number>(count).fill(0);
  for (const t of walls) wallLayer[t.row * width + t.col] = 1;
  const empty = (): number[] => new Array<number>(count).fill(0);
  return {
    width,
    height,
    tileSize: 32,
    layers: {
      floor: new Array<number>(count).fill(1),
      walls: wallLayer,
      objects: empty(),
      aboveAvatar: empty(),
      effects: empty(),
    },
    objects: [],
    areas,
  };
}

const pumpkinPatch: Area = { name: SPAWN_AREA_NAME, type: 'spawn', col: 2, row: 3, w: 3, h: 2 };
const library: Area = { name: 'The Library', type: 'private', col: 0, row: 0, w: 2, h: 2 };

const fixed = (v: number): RandomSource => ({ next: () => v });

function inArea(a: Area, t: Tile): boolean {
  return t.col >= a.col && t.col < a.col + a.w && t.row >= a.row && t.row < a.row + a.h;
}

describe('chooseSpawnTile', () => {
  const map = makeMap(8, 6, [{ col: 6, row: 1 }], [library, pumpkinPatch]);

  it('uses a saved position that is in bounds and walkable (Req 5.2)', () => {
    const r = chooseSpawnTile(map, { col: 1, row: 1 }, fixed(0.5));
    expect(r).toEqual({ ok: true, value: { col: 1, row: 1 } });
  });

  it('does not consult the rng when the saved position is used', () => {
    const rng: RandomSource = {
      next: () => {
        throw new Error('rng should not be called');
      },
    };
    expect(chooseSpawnTile(map, { col: 0, row: 5 }, rng).ok).toBe(true);
  });

  it('places in the Spawn_Area when there is no saved position (Req 5.1)', () => {
    for (const saved of [null, undefined]) {
      const r = chooseSpawnTile(map, saved, fixed(0));
      expect(r).toEqual({ ok: true, value: { col: 2, row: 3 } });
    }
  });

  it('ignores a saved Collision_Tile or out-of-bounds position (Req 5.3)', () => {
    const bad: Tile[] = [
      { col: 6, row: 1 },
      { col: -1, row: 0 },
      { col: 8, row: 0 },
      { col: 0, row: 6 },
      { col: 1.5, row: 1 },
    ];
    for (const saved of bad) {
      const r = chooseSpawnTile(map, saved, fixed(0.99));
      expect(r.ok).toBe(true);
      if (r.ok) {
        expect(r.value).not.toEqual(saved);
        expect(inArea(pumpkinPatch, r.value)).toBe(true);
      }
    }
  });

  it('skips Collision_Tiles inside the Spawn_Area', () => {
    const walled = makeMap(
      8,
      6,
      [
        { col: 2, row: 3 },
        { col: 3, row: 3 },
        { col: 4, row: 3 },
        { col: 2, row: 4 },
        { col: 4, row: 4 },
      ],
      [pumpkinPatch],
    );
    for (const v of [0, 0.5, 0.999]) {
      expect(chooseSpawnTile(walled, null, fixed(v))).toEqual({
        ok: true,
        value: { col: 3, row: 4 },
      });
    }
  });

  it('maps rng values across the walkable Tiles in row-major order', () => {
    // 6 candidates: (2,3) (3,3) (4,3) (2,4) (3,4) (4,4)
    expect(chooseSpawnTile(map, null, fixed(0.5))).toEqual({ ok: true, value: { col: 2, row: 4 } });
    expect(chooseSpawnTile(map, null, fixed(0.999))).toEqual({
      ok: true,
      value: { col: 4, row: 4 },
    });
  });

  it('clamps out-of-contract rng values to a valid Tile', () => {
    for (const v of [1, 5, -0.5, Number.NaN]) {
      const r = chooseSpawnTile(map, null, fixed(v));
      expect(r.ok).toBe(true);
      if (r.ok) expect(inArea(pumpkinPatch, r.value)).toBe(true);
    }
  });

  it('returns a copy, not the saved Tile object', () => {
    const saved = { col: 1, row: 1 };
    const r = chooseSpawnTile(map, saved, fixed(0));
    expect(r.ok && r.value).not.toBe(saved);
  });

  it('returns an error when the Map has no spawn Area', () => {
    const noSpawn = makeMap(4, 4, [], [library]);
    const r = chooseSpawnTile(noSpawn, null, fixed(0));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.field).toBe('areas');
  });

  it('returns an error when the Spawn_Area has no walkable Tile', () => {
    const small: Area = { name: SPAWN_AREA_NAME, type: 'spawn', col: 0, row: 0, w: 1, h: 1 };
    const blocked = makeMap(2, 2, [{ col: 0, row: 0 }], [small]);
    const r = chooseSpawnTile(blocked, { col: 9, row: 9 }, fixed(0));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.message).toContain(SPAWN_AREA_NAME);
  });
});

describe('findSpawnArea', () => {
  it('prefers the spawn Area named Pumpkin Patch', () => {
    const other: Area = { name: 'Side Yard', type: 'spawn', col: 0, row: 0, w: 1, h: 1 };
    const map = makeMap(8, 6, [], [other, pumpkinPatch]);
    expect(SPAWN_AREA_NAME).toBe('Pumpkin Patch');
    expect(findSpawnArea(map)).toBe(pumpkinPatch);
  });

  it('falls back to the first spawn Area, or null when there is none', () => {
    const other: Area = { name: 'Side Yard', type: 'spawn', col: 0, row: 0, w: 1, h: 1 };
    expect(findSpawnArea(makeMap(4, 4, [], [library, other]))).toBe(other);
    expect(findSpawnArea(makeMap(4, 4, [], [library]))).toBeNull();
  });
});
