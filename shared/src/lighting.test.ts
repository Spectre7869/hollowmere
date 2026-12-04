import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  LIGHT_RADIUS,
  LUMINANCE,
  fogOpacityScale,
  isLit,
  isWalkable,
  ambientLuminanceGrid,
  litAreasFor,
  lightSourcesFromMap,
  parseMapFile,
  privateAreaInsideTiles,
  tileLuminance,
} from './index';
import type { GameMap, LightSource } from './index';

/** A 12×8 map: wall column at col 6, area "Hall" (private) at cols 0-3 rows 0-3. */
function smallMap(): GameMap {
  const width = 12;
  const height = 8;
  const walls = new Array<number>(width * height).fill(0);
  walls[1 * width + 6] = 5;
  const zero = new Array<number>(width * height).fill(0);
  return {
    width,
    height,
    tileSize: 32,
    layers: {
      floor: [...zero],
      walls,
      objects: [...zero],
      aboveAvatar: [...zero],
      effects: [...zero],
    },
    objects: [],
    areas: [
      { name: 'Hall', type: 'private', col: 0, row: 0, w: 4, h: 4 },
      { name: 'Yard', type: 'spawn', col: 8, row: 4, w: 4, h: 4 },
    ],
  };
}

const off = { lightsOn: false, insidePrivateAreaId: null };
const on = { lightsOn: true, insidePrivateAreaId: null };
const candle = (col: number, row: number): LightSource => ({ col, row, kind: 'candle' });

describe('litAreasFor', () => {
  it('puts the spawn Area in moonlit and every other Area in ceilingLit', () => {
    expect(litAreasFor(smallMap())).toEqual({ ceilingLit: ['Hall'], moonlit: ['Yard'] });
  });

  it('on the generated office map lights all 10 Areas, only the Pumpkin Patch by moonlight', () => {
    const json = readFileSync(
      new URL('../../assets/maps/hollowmere-office.json', import.meta.url),
      'utf8',
    );
    const r = parseMapFile(json, 'hollowmere-office.json');
    if (!r.ok) throw new Error(r.error.message);
    const { ceilingLit, moonlit } = litAreasFor(r.value);
    expect(moonlit).toEqual(['Pumpkin Patch']);
    expect(ceilingLit).toHaveLength(9);
    expect(ceilingLit).not.toContain('Pumpkin Patch');
    expect([...ceilingLit, ...moonlit].sort()).toEqual(r.value.areas.map((a) => a.name).sort());
  });
});

describe('lightSourcesFromMap', () => {
  it('extracts candles, lanterns and jack-o-lanterns from every layer', () => {
    const m = smallMap();
    m.layers.objects[2 * m.width + 9] = 25;
    m.layers.effects[0] = 24;
    m.layers.aboveAvatar[5 * m.width + 5] = 30;
    m.layers.floor[7] = 7; // not a light
    const names = new Map([
      [24, 'jack-o-lantern'],
      [25, 'candle'],
      [30, 'lantern'],
      [7, 'floor-wood'],
    ]);
    expect(lightSourcesFromMap(m, names)).toEqual([
      { col: 0, row: 0, kind: 'jackOLantern' },
      { col: 9, row: 2, kind: 'candle' },
      { col: 5, row: 5, kind: 'lantern' },
    ]);
  });

  it('finds candles and jack-o-lanterns on the generated office map', () => {
    const read = (p: string) =>
      readFileSync(new URL(`../../assets/maps/${p}`, import.meta.url), 'utf8');
    const r = parseMapFile(read('hollowmere-office.json'), 'hollowmere-office.json');
    if (!r.ok) throw new Error(r.error.message);
    const index = JSON.parse(read('tile-index.json')) as { tiles: { id: number; name: string }[] };
    const lights = lightSourcesFromMap(r.value, new Map(index.tiles.map((t) => [t.id, t.name])));
    expect(lights.some((l) => l.kind === 'candle')).toBe(true);
    expect(lights.some((l) => l.kind === 'jackOLantern')).toBe(true);
  });
});

describe('isLit', () => {
  const m = smallMap();
  it('is lit exactly within 2 Tiles (Chebyshev) of a light source', () => {
    const lights = [candle(10, 1)];
    expect(LIGHT_RADIUS).toBe(2);
    expect(isLit(m, { col: 8, row: 3 }, lights, [])).toBe(true); // corner at distance 2
    expect(isLit(m, { col: 12 - 1, row: 3 }, lights, [])).toBe(true);
    expect(isLit(m, { col: 7, row: 1 }, lights, [])).toBe(false); // distance 3
    expect(isLit(m, { col: 10, row: 4 }, lights, [])).toBe(false); // distance 3
  });

  it('counts every light kind, including Aura', () => {
    for (const kind of ['candle', 'lantern', 'jackOLantern', 'aura'] as const) {
      expect(isLit(m, { col: 5, row: 5 }, [{ col: 5, row: 7, kind }], [])).toBe(true);
    }
  });

  it('is lit inside a lit Area and dark in a wall-adjacent tile outside every Area', () => {
    expect(isLit(m, { col: 1, row: 1 }, [], ['Hall'])).toBe(true);
    expect(isLit(m, { col: 4, row: 1 }, [], ['Hall'])).toBe(false);
    expect(isLit(m, { col: 1, row: 1 }, [], [])).toBe(false);
  });

  it('is never lit outside the Map', () => {
    expect(isLit(m, { col: -1, row: 0 }, [candle(0, 0)], ['Hall'])).toBe(false);
  });
});

describe('tileLuminance, Lights_On_Mode off', () => {
  const m = smallMap();
  const lit = ['Hall', 'Yard'];

  it('caps Tiles outside every light radius at 40%', () => {
    const v = tileLuminance(m, { col: 5, row: 6 }, [candle(10, 1)], lit, off);
    expect(v).toBeLessThanOrEqual(0.4);
    expect(v).toBeGreaterThan(0);
  });

  it('renders lit walkable Tiles at 70% or more (light radius, ceiling, moonlight)', () => {
    const lights = [candle(5, 6)];
    expect(tileLuminance(m, { col: 6, row: 6 }, lights, lit, off)).toBeGreaterThanOrEqual(0.7);
    expect(tileLuminance(m, { col: 1, row: 1 }, [], lit, off)).toBeGreaterThanOrEqual(0.7);
    const moon = tileLuminance(m, { col: 9, row: 5 }, [], lit, off);
    expect(moon).toBeGreaterThanOrEqual(0.7);
    expect(moon).toBeLessThan(tileLuminance(m, { col: 1, row: 1 }, [], lit, off));
  });

  it('does not cap a non-walkable Tile inside a light radius', () => {
    const wall = { col: 6, row: 1 };
    expect(isWalkable(m, wall)).toBe(false);
    expect(tileLuminance(m, wall, [candle(6, 3)], [], off)).toBeGreaterThan(0.4);
    expect(tileLuminance(m, wall, [], [], off)).toBeLessThanOrEqual(0.4);
  });

  it("uses the Private_Area overlay for Tiles outside the local User's room, at most 40%", () => {
    const o = { lightsOn: false, insidePrivateAreaId: 'Hall' };
    expect(tileLuminance(m, { col: 9, row: 5 }, [], lit, o)).toBeLessThanOrEqual(0.4);
    expect(tileLuminance(m, { col: 6, row: 6 }, [candle(6, 6)], lit, o)).toBeLessThanOrEqual(0.4);
    expect(tileLuminance(m, { col: 1, row: 1 }, [], lit, o)).toBe(LUMINANCE.lit);
  });

  it('ignores an insidePrivateAreaId that names no Private_Area', () => {
    const o = { lightsOn: false, insidePrivateAreaId: 'Yard' };
    expect(tileLuminance(m, { col: 1, row: 1 }, [], lit, o)).toBe(LUMINANCE.lit);
  });
});

describe('tileLuminance, Lights_On_Mode on', () => {
  const m = smallMap();

  it('draws every walkable Tile at 50% or more, lit or not', () => {
    expect(tileLuminance(m, { col: 5, row: 6 }, [], [], on)).toBeGreaterThanOrEqual(0.5);
    expect(tileLuminance(m, { col: 5, row: 6 }, [candle(5, 6)], [], on)).toBeGreaterThanOrEqual(
      0.5,
    );
  });

  it('draws Tiles outside the Private_Area at 50–60%', () => {
    const o = { lightsOn: true, insidePrivateAreaId: 'Hall' };
    for (const [t, lights] of [
      [{ col: 9, row: 5 }, []],
      [{ col: 5, row: 6 }, [candle(5, 6)]],
      [{ col: 6, row: 1 }, []],
    ] as const) {
      const v = tileLuminance(m, t, lights, ['Hall', 'Yard'], o);
      expect(v).toBeGreaterThanOrEqual(0.5);
      expect(v).toBeLessThanOrEqual(0.6);
    }
    expect(tileLuminance(m, { col: 1, row: 1 }, [], ['Hall'], o)).toBe(LUMINANCE.lit);
  });

  it('limits fog to 30% of the default opacity', () => {
    expect(fogOpacityScale(false)).toBe(1);
    expect(fogOpacityScale(true)).toBeLessThanOrEqual(0.3);
  });
});

describe('privateAreaInsideTiles', () => {
  it('is the Area rectangle plus its enclosing wall ring, and nothing walkable outside it', () => {
    const m = smallMap();
    m.layers.walls[2 * m.width + 9] = 5; // wall 2 rows above the Yard: in its ring
    m.layers.walls[7 * m.width + 6] = 5; // wall 2 columns left of the Yard: outside the ring
    const yard = m.areas[1];
    if (yard === undefined) throw new Error('no area');
    const inside = privateAreaInsideTiles(m, yard);
    expect(inside[5 * m.width + 9]).toBe(true); // interior
    expect(inside[2 * m.width + 9]).toBe(true); // ring wall
    expect(inside[7 * m.width + 6]).toBe(false); // wall beyond the ring
    expect(inside[1 * m.width + 9]).toBe(false); // walkable Tile above the ring
    expect(inside[3 * m.width + 9]).toBe(false); // walkable Tile in the ring rows is not a wall
  });
});

describe("tileLuminance with insideTiles (the renderer's wall ring)", () => {
  it('keeps ring Tiles at full brightness while the rest of the Map takes the overlay value', () => {
    const m = smallMap();
    m.layers.walls[0 * m.width + 4] = 5; // the Hall's side wall, outside its rectangle
    const hall = m.areas[0];
    if (hall === undefined) throw new Error('no area');
    const insideTiles = privateAreaInsideTiles(m, hall);
    const o = { lightsOn: false, insidePrivateAreaId: 'Hall', insideTiles };
    expect(insideTiles[0 * m.width + 4]).toBe(true);
    expect(tileLuminance(m, { col: 4, row: 0 }, [], ['Hall'], o)).toBe(LUMINANCE.lit);
    expect(tileLuminance(m, { col: 9, row: 0 }, [], ['Hall'], o)).toBe(LUMINANCE.privateOutside);
    // Without insideTiles the rectangle alone decides, so the same wall Tile darkens.
    const rectOnly = { lightsOn: false, insidePrivateAreaId: 'Hall' };
    expect(tileLuminance(m, { col: 4, row: 0 }, [], ['Hall'], rectOnly)).toBe(
      LUMINANCE.privateOutside,
    );
  });
});

describe('ambientLuminanceGrid on the generated office map', () => {
  const read = (p: string) =>
    readFileSync(new URL(`../../assets/maps/${p}`, import.meta.url), 'utf8');
  const r = parseMapFile(read('hollowmere-office.json'), 'hollowmere-office.json');
  if (!r.ok) throw new Error(r.error.message);
  const map = r.value;
  const index = JSON.parse(read('tile-index.json')) as { tiles: { id: number; name: string }[] };
  const lights = lightSourcesFromMap(map, new Map(index.tiles.map((t) => [t.id, t.name])));

  it('never darkens a walkable Tile below the moonlight level, so lit rooms stay bright', () => {
    const grid = ambientLuminanceGrid(map, lights, litAreasFor(map), false);
    for (let row = 0; row < map.height; row++) {
      for (let col = 0; col < map.width; col++) {
        const v = grid[row * map.width + col] ?? 0;
        if (isWalkable(map, { col, row })) expect(v).toBeGreaterThanOrEqual(0.7);
      }
    }
    for (const a of map.areas) {
      const v = grid[a.row * map.width + a.col] ?? 0;
      expect(v).toBe(a.type === 'spawn' ? LUMINANCE.moonlit : LUMINANCE.lit);
    }
  });

  it('dims only the moonlit Pumpkin Patch (doorways and walls stay lit), and stays above 50% in Lights_On_Mode', () => {
    const off = ambientLuminanceGrid(map, lights, litAreasFor(map), false);
    const dim = off.filter((v) => v < 1).length;
    const patch = map.areas.find((a) => a.type === 'spawn');
    if (patch === undefined) throw new Error('no spawn Area');
    expect(dim).toBeGreaterThanOrEqual(patch.w * patch.h);
    expect(Math.min(...off)).toBeGreaterThanOrEqual(LUMINANCE.moonlit);
    const on = ambientLuminanceGrid(map, lights, litAreasFor(map), true);
    expect(Math.min(...on)).toBeGreaterThanOrEqual(0.5);
  });
});
