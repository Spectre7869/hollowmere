import officeMap from '../../../assets/maps/hollowmere-office.json?raw';
import { isWalkable, parseMapFile, type GameMap } from '@hollowmere/shared';
import { describe, expect, it } from 'vitest';
import {
  ALL_CANDY_TEXT,
  CandyHunt,
  candyChipText,
  candyFoundText,
  candySpots,
  candyStorageKey,
  loadCandyProgress,
} from './candy-hunt';

const office = (() => {
  const parsed = parseMapFile(officeMap, 'hollowmere-office.json');
  if (!parsed.ok) throw new Error(parsed.error.message);
  return parsed.value;
})();

/** A 10×6 open Map with two Areas and a spawn Area; `walls` are blocked Tiles. */
function small(walls: [number, number][] = []): GameMap {
  const width = 10;
  const height = 6;
  const zero = () => new Array<number>(width * height).fill(0);
  const wallLayer = zero();
  for (const [col, row] of walls) wallLayer[row * width + col] = 1;
  return {
    width,
    height,
    tileSize: 32,
    layers: {
      floor: zero(),
      walls: wallLayer,
      objects: zero(),
      aboveAvatar: zero(),
      effects: zero(),
    },
    objects: [],
    areas: [
      { name: 'Pumpkin Patch', type: 'spawn', col: 0, row: 0, w: 2, h: 6 },
      { name: 'Lobby', type: 'public', col: 2, row: 0, w: 4, h: 4 },
      { name: 'Focus Room', type: 'private', col: 6, row: 0, w: 3, h: 3 },
    ],
  };
}

const mem = (initial: Record<string, string> = {}) => {
  const data = { ...initial };
  return {
    data,
    getItem: (k: string) => data[k] ?? null,
    setItem: (k: string, v: string) => void (data[k] = v),
  };
};

describe('candySpots (Req 59.1)', () => {
  it('puts one candy in each named Area except the spawn Area, nearest the center', () => {
    expect(candySpots(small())).toEqual([
      // A 4×4 Area has four Tiles equally near its center: the lower row and column win.
      { areaName: 'Lobby', tile: { col: 3, row: 1 } },
      { areaName: 'Focus Room', tile: { col: 7, row: 1 } },
    ]);
  });

  it('moves off a blocked center Tile to the nearest walkable one', () => {
    const spots = candySpots(small([[7, 1]]));
    expect(spots[1]).toEqual({ areaName: 'Focus Room', tile: { col: 7, row: 0 } });
  });

  it('gives the same walkable Tiles every time on the office Map', () => {
    const first = candySpots(office);
    expect(candySpots(office)).toEqual(first);
    const nonSpawn = office.areas.filter((a) => a.type !== 'spawn');
    expect(first.map((s) => s.areaName)).toEqual(nonSpawn.map((a) => a.name));
    for (const spot of first) {
      expect(isWalkable(office, spot.tile)).toBe(true);
      const area = office.areas.find((a) => a.name === spot.areaName)!;
      expect(spot.tile.col).toBeGreaterThanOrEqual(area.col);
      expect(spot.tile.col).toBeLessThan(area.col + area.w);
      expect(spot.tile.row).toBeGreaterThanOrEqual(area.row);
      expect(spot.tile.row).toBeLessThan(area.row + area.h);
    }
  });
});

describe('CandyHunt (Req 59.3, 59.4)', () => {
  it('collects a candy once, counting toward the total, and saves it per Space', () => {
    const storage = mem();
    const hunt = new CandyHunt(storage);
    hunt.start('space-1', small());
    expect(hunt.visit({ col: 0, row: 0 })).toBeNull();
    const find = hunt.visit({ col: 3, row: 1 });
    expect(find).toMatchObject({ found: 1, total: 2, all: false });
    expect(hunt.visit({ col: 3, row: 1 })).toBeNull();
    expect(hunt.getSnapshot().found.has('Lobby')).toBe(true);
    expect(JSON.parse(storage.data[candyStorageKey('space-1')]!)).toEqual({
      found: ['Lobby'],
      bonus: 0,
    });
    expect(hunt.visit({ col: 7, row: 1 })).toMatchObject({ found: 2, total: 2, all: true });
  });

  it('restores a Space’s progress and keeps Spaces apart', () => {
    const storage = mem({
      [candyStorageKey('space-1')]: JSON.stringify({ found: ['Lobby', 'Gone Room'], bonus: 2 }),
    });
    const hunt = new CandyHunt(storage);
    hunt.start('space-1', small());
    expect([...hunt.getSnapshot().found]).toEqual(['Lobby']);
    expect(hunt.getSnapshot().bonus).toBe(2);
    hunt.start('space-2', small());
    expect(hunt.getSnapshot().found.size).toBe(0);
  });

  it('adds bonus candies, and ignores them before the Hunt starts', () => {
    const storage = mem();
    const hunt = new CandyHunt(storage);
    hunt.addBonus();
    expect(storage.data).toEqual({});
    hunt.start('space-1', small());
    hunt.addBonus();
    expect(hunt.getSnapshot().bonus).toBe(1);
    hunt.stop();
    expect(hunt.getSnapshot().spots).toEqual([]);
    expect(hunt.visit({ col: 3, row: 1 })).toBeNull();
  });

  it('treats bad or unreadable storage as no progress and survives a failed save', () => {
    expect(loadCandyProgress(mem({ [candyStorageKey('s')]: 'nope' }), 's')).toEqual({
      found: [],
      bonus: 0,
    });
    const throwing = {
      getItem: (): string | null => {
        throw new Error('blocked');
      },
      setItem: (): void => {
        throw new Error('quota');
      },
    };
    const hunt = new CandyHunt(throwing);
    hunt.start('s', small());
    expect(hunt.visit({ col: 3, row: 1 })?.found).toBe(1);
  });

  it('words the chip and the letters', () => {
    expect(candyChipText(3, 8, 0)).toBe('🍬 3/8');
    expect(candyChipText(3, 8, 1)).toBe('🍬 3/8 +1');
    expect(candyFoundText(3, 8)).toBe('Candy found! 3/8');
    expect(ALL_CANDY_TEXT).toBe('You found every candy in Hollowmere!');
  });
});
