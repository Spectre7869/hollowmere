import { describe, expect, it } from 'vitest';
import { LUMINANCE, privateAreaInsideTiles, type Area, type GameMap } from '@hollowmere/shared';
import {
  DEFAULT_OVERLAY,
  dimAlphaFor,
  FADE_HIDDEN,
  fadeLevel,
  fadeTo,
  LIGHTS_ON_OVERLAY,
  litTiles,
  maxFogCoverage,
  outsideLuminance,
  outsideRects,
  outsideTransmission,
  overlayStyle,
  PRIVATE_FADE_MS,
  privateAreaNamed,
} from './private-area-view';

/**
 * A 9×9 map: a private room (interior cols 1–3, rows 2–4) under a 2-row wall, with side
 * walls at cols 0 and 4, a wall row 5 with a doorway at col 2, and a public room to the right.
 */
function testMap(): GameMap {
  const width = 9;
  const height = 9;
  const walls = new Array<number>(width * height).fill(0);
  const set = (col: number, row: number) => (walls[row * width + col] = 1);
  for (let col = 0; col <= 8; col++) {
    set(col, 0);
    set(col, 1);
    if (col !== 2) set(col, 5);
  }
  for (let row = 2; row <= 4; row++) {
    set(0, row);
    set(4, row);
  }
  const zero = () => new Array<number>(width * height).fill(0);
  const areas: Area[] = [
    { name: 'Den', type: 'private', col: 1, row: 2, w: 3, h: 3 },
    { name: 'Hall', type: 'public', col: 5, row: 2, w: 4, h: 3 },
  ];
  return {
    width,
    height,
    tileSize: 32,
    layers: { floor: zero(), walls, objects: zero(), aboveAvatar: zero(), effects: zero() },
    objects: [],
    areas,
  };
}

const at = (lit: boolean[], map: GameMap, col: number, row: number) => lit[row * map.width + col];

describe('privateAreaNamed', () => {
  it('finds only Private_Areas, and nothing for an empty id', () => {
    const map = testMap();
    expect(privateAreaNamed(map, 'Den')?.name).toBe('Den');
    expect(privateAreaNamed(map, 'Hall')).toBeNull();
    expect(privateAreaNamed(map, '')).toBeNull();
  });
});

describe('litTiles (Req 18.5)', () => {
  const map = testMap();
  const den = privateAreaNamed(map, 'Den');
  if (den === null) throw new Error('test map has no Den');
  const lit = litTiles(map, den);

  it('lights every Tile inside the Private_Area', () => {
    for (let row = 2; row <= 4; row++) {
      for (let col = 1; col <= 3; col++) expect(at(lit, map, col, row)).toBe(true);
    }
  });

  it("lights the room's enclosing walls: 2 rows above, the sides, and the row below", () => {
    for (let col = 0; col <= 4; col++) {
      expect(at(lit, map, col, 0)).toBe(true);
      expect(at(lit, map, col, 1)).toBe(true);
    }
    expect(at(lit, map, 0, 3)).toBe(true);
    expect(at(lit, map, 4, 3)).toBe(true);
    expect(at(lit, map, 1, 5)).toBe(true);
  });

  it('darkens walkable Tiles and walls beyond the ring, including the doorway', () => {
    expect(at(lit, map, 2, 5)).toBe(false); // doorway: walkable, outside the Area
    expect(at(lit, map, 5, 0)).toBe(false); // wall past the side ring
    expect(at(lit, map, 5, 3)).toBe(false); // the public room
    expect(at(lit, map, 1, 6)).toBe(false); // below the front wall
    expect(lit.filter(Boolean)).toHaveLength(9 + 10 + 6 + 4);
  });

  it('never lights a ring Tile that belongs to another Area', () => {
    const map2 = testMap();
    map2.areas.push({ name: 'Nook', type: 'public', col: 4, row: 3, w: 1, h: 1 });
    expect(at(litTiles(map2, den), map2, 4, 3)).toBe(false);
  });
});

describe('the overlay agrees with the shared lighting constants', () => {
  it('derives its dim alphas from LUMINANCE, so a white Tile lands on the shared value', () => {
    expect(outsideLuminance(255, DEFAULT_OVERLAY, 0) / 255).toBeCloseTo(
      LUMINANCE.privateOutside,
      6,
    );
    expect(outsideLuminance(255, LIGHTS_ON_OVERLAY, 0) / 255).toBeCloseTo(
      LUMINANCE.privateOutsideLightsOn,
      6,
    );
    expect(dimAlphaFor(1, DEFAULT_OVERLAY.dimColor)).toBe(0);
  });

  it('keeps a Lights_On white Tile in 50-60% with the densest fog, and the default at 50% or less', () => {
    const onFog = maxFogCoverage(LIGHTS_ON_OVERLAY);
    const on = outsideLuminance(255, LIGHTS_ON_OVERLAY, onFog) / 255;
    expect(on).toBeGreaterThanOrEqual(0.5);
    expect(on).toBeLessThanOrEqual(0.6);
    const offFog = maxFogCoverage(DEFAULT_OVERLAY);
    expect(outsideLuminance(255, DEFAULT_OVERLAY, offFog) / 255).toBeLessThanOrEqual(0.5);
  });

  it('uses the same inside Tiles as the shared luminance function', () => {
    const map = testMap();
    const den = privateAreaNamed(map, 'Den');
    if (den === null) throw new Error('test map has no Den');
    expect(litTiles(map, den)).toEqual(privateAreaInsideTiles(map, den));
  });
});

describe('outsideRects', () => {
  it('covers exactly the unlit Tiles, once each', () => {
    const map = testMap();
    const den = privateAreaNamed(map, 'Den');
    if (den === null) throw new Error('test map has no Den');
    const lit = litTiles(map, den);
    const rects = outsideRects(lit, map.width, map.height);
    const count = new Array<number>(lit.length).fill(0);
    for (const r of rects) {
      for (let row = r.row; row < r.row + r.h; row++) {
        for (let col = r.col; col < r.col + r.w; col++) {
          const i = row * map.width + col;
          count[i] = (count[i] ?? 0) + 1;
        }
      }
    }
    lit.forEach((isLit, i) => expect(count[i]).toBe(isLit ? 0 : 1));
    // Rows 6–8 are one run each and merge into one rectangle.
    expect(rects).toContainEqual({ col: 0, row: 6, w: 9, h: 3 });
  });

  it('returns one rectangle for a fully dark map and none for a fully lit one', () => {
    expect(outsideRects(new Array(6).fill(false), 3, 2)).toEqual([{ col: 0, row: 0, w: 3, h: 2 }]);
    expect(outsideRects(new Array(6).fill(true), 3, 2)).toEqual([]);
  });
});

describe('overlay darkness (Req 18.5, 27)', () => {
  it('draws outside Tiles at no more than 50% brightness, even under the densest fog', () => {
    const fog = maxFogCoverage(DEFAULT_OVERLAY);
    expect(outsideLuminance(255, DEFAULT_OVERLAY, 0)).toBeLessThanOrEqual(255 * 0.5);
    expect(outsideLuminance(255, DEFAULT_OVERLAY, fog)).toBeLessThanOrEqual(255 * 0.5);
    expect(outsideTransmission(DEFAULT_OVERLAY, 0)).toBeLessThanOrEqual(0.5);
  });

  it('uses a lighter dim and 30% fog without drift in Lights_On_Mode', () => {
    expect(overlayStyle(true)).toBe(LIGHTS_ON_OVERLAY);
    expect(overlayStyle(false)).toBe(DEFAULT_OVERLAY);
    const fog = maxFogCoverage(LIGHTS_ON_OVERLAY);
    for (const f of [0, fog]) {
      const ratio = outsideLuminance(255, LIGHTS_ON_OVERLAY, f) / 255;
      expect(ratio).toBeGreaterThanOrEqual(0.5);
      expect(ratio).toBeLessThanOrEqual(0.6);
    }
    expect(LIGHTS_ON_OVERLAY.fogAlpha).toBeLessThanOrEqual(DEFAULT_OVERLAY.fogAlpha * 0.3);
    expect(LIGHTS_ON_OVERLAY.fogDrift).toBe(false);
  });

  it('leaves a Tile at full brightness when the overlay is faded out', () => {
    expect(outsideLuminance(200, DEFAULT_OVERLAY, 0.2, 0)).toBe(200);
  });
});

describe('fade', () => {
  it(`fades in linearly over ${PRIVATE_FADE_MS} ms and out again`, () => {
    const fadeIn = fadeTo(FADE_HIDDEN, 1, 1000);
    expect(fadeLevel(fadeIn, 1000)).toBe(0);
    expect(fadeLevel(fadeIn, 1150)).toBeCloseTo(0.5, 6);
    expect(fadeLevel(fadeIn, 1300)).toBe(1);
    const fadeOut = fadeTo(fadeIn, 0, 2000);
    expect(fadeLevel(fadeOut, 2150)).toBeCloseTo(0.5, 6);
    expect(fadeLevel(fadeOut, 2300)).toBe(0);
  });

  it('reverses a half-done fade from the shown level in half the time', () => {
    const fadeIn = fadeTo(FADE_HIDDEN, 1, 0);
    const back = fadeTo(fadeIn, 0, 150);
    expect(fadeLevel(back, 150)).toBeCloseTo(0.5, 6);
    expect(fadeLevel(back, 300)).toBe(0);
  });

  it('keeps a running fade when re-targeted to the same level', () => {
    const fadeIn = fadeTo(FADE_HIDDEN, 1, 0);
    expect(fadeTo(fadeIn, 1, 100)).toBe(fadeIn);
  });
});
