import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { knockAreasAvailable } from './knock';
import { AREA_TYPES, doorTiles, type Area, type GameMap, type Tile } from './map';

// Brute-force oracle: scan every Tile of the Map, independent of map.ts helpers.
function oracleWalkable(map: GameMap, t: Tile): boolean {
  return (
    t.col >= 0 &&
    t.row >= 0 &&
    t.col < map.width &&
    t.row < map.height &&
    map.layers.walls[t.row * map.width + t.col] === 0
  );
}

function oracleInside(a: Area, t: Tile): boolean {
  return t.col >= a.col && t.col < a.col + a.w && t.row >= a.row && t.row < a.row + a.h;
}

function oracleDoorTiles(map: GameMap, a: Area): Tile[] {
  const out: Tile[] = [];
  for (let row = 0; row < map.height; row++) {
    for (let col = 0; col < map.width; col++) {
      const t = { col, row };
      if (oracleInside(a, t) || !oracleWalkable(map, t)) continue;
      const neighbors = [
        { col, row: row - 1 },
        { col: col + 1, row },
        { col, row: row + 1 },
        { col: col - 1, row },
      ];
      if (neighbors.some((n) => oracleInside(a, n) && oracleWalkable(map, n))) out.push(t);
    }
  }
  return out;
}

function oracleKnock(map: GameMap, t: Tile): Area[] {
  return map.areas.filter(
    (a) =>
      a.type === 'private' &&
      !oracleInside(a, t) &&
      oracleDoorTiles(map, a).some(
        (d) => Math.abs(d.col - t.col) <= 1 && Math.abs(d.row - t.row) <= 1,
      ),
  );
}

const mapAndTile = fc
  .record({ width: fc.integer({ min: 1, max: 8 }), height: fc.integer({ min: 1, max: 8 }) })
  .chain(({ width, height }) => {
    const area = fc
      .record({
        col: fc.integer({ min: 0, max: width - 1 }),
        row: fc.integer({ min: 0, max: height - 1 }),
        type: fc.constantFrom(...AREA_TYPES),
      })
      .chain(({ col, row, type }) =>
        fc.record({
          name: fc.string({ minLength: 1, maxLength: 4 }),
          type: fc.constant(type),
          col: fc.constant(col),
          row: fc.constant(row),
          w: fc.integer({ min: 1, max: width - col }),
          h: fc.integer({ min: 1, max: height - row }),
        }),
      );
    const n = width * height;
    return fc.record({
      map: fc.record({
        width: fc.constant(width),
        height: fc.constant(height),
        tileSize: fc.constant(32 as const),
        layers: fc.record({
          floor: fc.constant(new Array<number>(n).fill(1)),
          // About one Tile in three is a wall.
          walls: fc.array(fc.constantFrom(0, 0, 7), { minLength: n, maxLength: n }),
          objects: fc.constant(new Array<number>(n).fill(0)),
          aboveAvatar: fc.constant(new Array<number>(n).fill(0)),
          effects: fc.constant(new Array<number>(n).fill(0)),
        }),
        objects: fc.constant([]),
        areas: fc.array(area, { maxLength: 4 }),
      }),
      // Include Tiles one step off the Map edge.
      tile: fc.record({
        col: fc.integer({ min: -1, max: width }),
        row: fc.integer({ min: -1, max: height }),
      }),
    });
  });

describe('knock availability', () => {
  // Feature: hollowmere, Property 65: Knock availability and Door_Tiles
  // **Validates: Requirements 45.1, 45.5, 45.9**
  it('Property 65: knockAreasAvailable and doorTiles match a brute-force oracle', () => {
    fc.assert(
      fc.property(mapAndTile, ({ map, tile }) => {
        const m = map as GameMap;
        for (const a of m.areas) {
          expect(doorTiles(m, a)).toEqual(oracleDoorTiles(m, a));
        }
        expect(knockAreasAvailable(m, tile)).toEqual(oracleKnock(m, tile));
      }),
      { numRuns: 300 },
    );
  });
});
