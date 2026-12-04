import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { doorTiles, parseMapFile, type Area, type GameMap } from './map';

const parsed = parseMapFile(
  readFileSync(new URL('../../assets/maps/hollowmere-office.json', import.meta.url), 'utf8'),
  'hollowmere-office.json',
);
if (!parsed.ok) throw new Error(parsed.error.message);
const office = parsed.value;

function area(name: string): Area {
  const a = office.areas.find((x) => x.name === name);
  if (!a) throw new Error(`no Area ${name}`);
  return a;
}

describe('doorTiles on the Hollowmere Office map', () => {
  it('The Library has its doorway below the room', () => {
    expect(doorTiles(office, area('The Library'))).toEqual([
      { col: 25, row: 12 },
      { col: 26, row: 12 },
    ]);
  });

  it('Séance Conference Room has its doorway below the room', () => {
    expect(doorTiles(office, area('Séance Conference Room'))).toEqual([
      { col: 8, row: 12 },
      { col: 9, row: 12 },
    ]);
  });

  it('Focus Room has its doorway below the room', () => {
    expect(doorTiles(office, area('Focus Room'))).toEqual([
      { col: 38, row: 12 },
      { col: 39, row: 12 },
    ]);
  });

  it('Crypt Server Room has a 3-Tile doorway below the room', () => {
    expect(doorTiles(office, area('Crypt Server Room'))).toEqual([
      { col: 50, row: 12 },
      { col: 51, row: 12 },
      { col: 52, row: 12 },
    ]);
  });

  it('every Door_Tile is walkable, outside the rectangle, and next to a walkable inside Tile', () => {
    for (const a of office.areas.filter((x) => x.type === 'private')) {
      for (const d of doorTiles(office, a)) {
        const walls = office.layers.walls;
        expect(walls[d.row * office.width + d.col]).toBe(0);
        const inside =
          d.col >= a.col && d.col < a.col + a.w && d.row >= a.row && d.row < a.row + a.h;
        expect(inside).toBe(false);
      }
    }
  });
});

describe('doorTiles edge cases', () => {
  // 4×4 open map; Area covers the top-left 2×2.
  const open: GameMap = {
    width: 4,
    height: 4,
    tileSize: 32,
    layers: {
      floor: new Array<number>(16).fill(1),
      walls: new Array<number>(16).fill(0),
      objects: new Array<number>(16).fill(0),
      aboveAvatar: new Array<number>(16).fill(0),
      effects: new Array<number>(16).fill(0),
    },
    objects: [],
    areas: [],
  };
  const room: Area = { name: 'Room', type: 'private', col: 0, row: 0, w: 2, h: 2 };

  it('excludes diagonal-only neighbors and off-map Tiles, in row-major order', () => {
    expect(doorTiles(open, room)).toEqual([
      { col: 2, row: 0 },
      { col: 2, row: 1 },
      { col: 0, row: 2 },
      { col: 1, row: 2 },
    ]);
  });

  it('a Tile next to a walled inside Tile is not a Door_Tile', () => {
    const walls = new Array<number>(16).fill(0);
    walls[1 * 4 + 1] = 5; // inside Tile (1,1) is a wall
    const map: GameMap = { ...open, layers: { ...open.layers, walls } };
    expect(doorTiles(map, room)).toEqual([
      { col: 2, row: 0 },
      { col: 0, row: 2 },
    ]);
  });
});
