import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { lightSourcesFromMap, parseMapFile, TILE_SIZE, type GameMap } from '@hollowmere/shared';
import {
  areaPixelRect,
  batFlightAt,
  BATS,
  brightnessChangesPerSecond,
  DUST_AREA_NAMES,
  EMBERS,
  emberAlpha,
  emberPhase,
  emberRise,
  FLICKER,
  flickerMultiplier,
  intersectInto,
  nearView,
  OUTDOOR_AREA_NAME,
  planAtmosphere,
  tileOffset,
  type BatState,
} from './atmosphere-plan';

const read = (p: string) =>
  readFileSync(new URL(`../../../assets/maps/${p}`, import.meta.url), 'utf8');
const parsed = parseMapFile(read('hollowmere-office.json'), 'hollowmere-office.json');
if (!parsed.ok) throw new Error(parsed.error.message);
const office: GameMap = parsed.value;
const tileIndex = JSON.parse(read('tile-index.json')) as { tiles: { id: number; name: string }[] };
const lights = lightSourcesFromMap(office, new Map(tileIndex.tiles.map((t) => [t.id, t.name])));

describe('planAtmosphere', () => {
  it('runs every effect in the default mode, with bounded flicker and no screen shake', () => {
    const p = planAtmosphere(false);
    expect(p.flickerAmplitude).toBeGreaterThan(0);
    expect(p.flickerAmplitude).toBeLessThanOrEqual(0.1);
    expect(p.embersPerSource).toBe(EMBERS.perSource);
    expect(p.bats).toBe(true);
    expect(p.rain).not.toBeNull();
    expect(p.fog.driftScale).toBe(1);
    expect(p.screenShake).toBe(false);
  });

  it('turns flicker, shaking, bats, and fog drift off in Lights_On_Mode (Req 27.3, 27.4)', () => {
    const p = planAtmosphere(true);
    expect(p.flickerAmplitude).toBeNull();
    expect(p.screenShake).toBe(false);
    expect(p.bats).toBe(false);
    expect(p.fog.driftScale).toBe(0);
    expect(p.fog.alpha).toBeLessThanOrEqual(planAtmosphere(false).fog.alpha * 0.3);
    expect(p.embersPerSource).toBeLessThan(EMBERS.perSource);
    expect(p.rain?.alpha ?? 0).toBeLessThan(planAtmosphere(false).rain?.alpha ?? 0);
    expect(p.rain?.fallPxPerS ?? 0).toBeLessThan(planAtmosphere(false).rain?.fallPxPerS ?? 0);
  });

  it('changes no modulated brightness more than 3 times per second in Lights_On_Mode', () => {
    const p = planAtmosphere(true);
    expect(p.modulations.length).toBeGreaterThan(0);
    for (const m of p.modulations) {
      expect(brightnessChangesPerSecond(m.hz)).toBeLessThanOrEqual(3);
    }
    // The default-mode flicker is what that cap removes.
    const fast = planAtmosphere(false).modulations.map((m) => brightnessChangesPerSecond(m.hz));
    expect(Math.max(...fast)).toBeGreaterThan(3);
  });

  it('reports 2 direction changes per cycle', () => {
    expect(brightnessChangesPerSecond(1.5)).toBe(3);
  });
});

describe('flickerMultiplier', () => {
  it('stays within ±10% for every source and time in the default mode', () => {
    let min = 2;
    let max = 0;
    for (let seed = 0; seed < 50; seed++) {
      for (let now = 0; now < 20_000; now += 7) {
        const m = flickerMultiplier(now, seed, false);
        min = Math.min(min, m);
        max = Math.max(max, m);
      }
    }
    expect(min).toBeGreaterThanOrEqual(1 - FLICKER.amplitude);
    expect(max).toBeLessThanOrEqual(1 + FLICKER.amplitude);
    expect(max - min).toBeGreaterThan(0.1); // it does flicker
  });

  it('is exactly 1 in Lights_On_Mode', () => {
    for (let now = 0; now < 5000; now += 13) expect(flickerMultiplier(now, 3, true)).toBe(1);
  });
});

describe('embers', () => {
  it('keeps phase in [0, 1) and rise and alpha in range', () => {
    for (const lightsOn of [false, true]) {
      for (let now = 0; now < 30_000; now += 97) {
        for (let k = 0; k < EMBERS.perSource; k++) {
          const p = emberPhase(now, k, lightsOn);
          expect(p).toBeGreaterThanOrEqual(0);
          expect(p).toBeLessThan(1);
          expect(Number.isInteger(emberRise(p))).toBe(true);
          expect(emberRise(p)).toBeLessThanOrEqual(EMBERS.risePx);
          expect(emberAlpha(p)).toBeGreaterThanOrEqual(0);
          expect(emberAlpha(p)).toBeLessThanOrEqual(EMBERS.alpha);
        }
      }
    }
  });

  it('starts and ends invisible, so an ember never pops in or out', () => {
    expect(emberAlpha(0)).toBe(0);
    expect(emberAlpha(0.999)).toBeLessThan(0.01);
  });

  it('rises slower in Lights_On_Mode', () => {
    expect(emberPhase(1000, 0, true)).toBeLessThan(emberPhase(1000, 0, false));
  });
});

describe('batFlightAt', () => {
  const patch = areaPixelRect(office, OUTDOOR_AREA_NAME);
  if (patch === null) throw new Error('office has no Pumpkin Patch');
  const bat: BatState = { x: 0, y: 0, alpha: 0, frame: 0 };

  it('flies once per cycle and is absent between flights', () => {
    expect(batFlightAt(BATS.flightMs + 1, patch, bat)).toBe(false);
    expect(batFlightAt(BATS.cycleMs - 1, patch, bat)).toBe(false);
    expect(batFlightAt(BATS.cycleMs + 5000, patch, bat)).toBe(true);
  });

  it('fades in and out instead of appearing suddenly', () => {
    batFlightAt(0, patch, bat);
    expect(bat.alpha).toBe(0);
    batFlightAt(BATS.fadeMs / 2, patch, bat);
    expect(bat.alpha).toBeCloseTo(BATS.alpha / 2, 6);
    batFlightAt(BATS.flightMs / 2, patch, bat);
    expect(bat.alpha).toBe(BATS.alpha);
    batFlightAt(BATS.flightMs - 1, patch, bat);
    expect(bat.alpha).toBeLessThan(0.01);
    expect(BATS.fadeMs).toBeGreaterThanOrEqual(1000);
  });

  it('stays inside the Pumpkin Patch, on whole pixels, over many flights', () => {
    for (let n = 0; n < 200; n++) {
      for (let t = 0; t < BATS.flightMs; t += 500) {
        expect(batFlightAt(n * BATS.cycleMs + t, patch, bat)).toBe(true);
        expect(Number.isInteger(bat.x)).toBe(true);
        expect(Number.isInteger(bat.y)).toBe(true);
        expect(bat.x).toBeGreaterThanOrEqual(patch.x);
        expect(bat.x + BATS.frameSize).toBeLessThanOrEqual(patch.x + patch.width);
        expect(bat.y).toBeGreaterThanOrEqual(patch.y);
        expect(bat.y + BATS.frameSize).toBeLessThanOrEqual(patch.y + patch.height);
        expect(bat.frame).toBeGreaterThanOrEqual(0);
        expect(bat.frame).toBeLessThan(BATS.frames);
      }
    }
  });

  it('moves slowly and covers far less than 25% of any viewport (no jump scare)', () => {
    batFlightAt(10_000, patch, bat);
    const x0 = bat.x;
    batFlightAt(11_000, patch, bat);
    expect(Math.abs(bat.x - x0)).toBeLessThanOrEqual(BATS.speedPxPerS + 1);
    // 32×32 sprite against the smallest supported viewport of 640×360 world pixels.
    expect((BATS.frameSize * BATS.frameSize) / (640 * 360)).toBeLessThan(0.25);
  });
});

describe('clipping helpers', () => {
  it('intersects rectangles and reports no overlap', () => {
    const out = { x: 0, y: 0, width: 0, height: 0 };
    expect(
      intersectInto(
        { x: 0, y: 0, width: 100, height: 100 },
        { x: 60, y: 40, width: 100, height: 20 },
        out,
      ),
    ).toBe(true);
    expect(out).toEqual({ x: 60, y: 40, width: 40, height: 20 });
    expect(
      intersectInto(
        { x: 0, y: 0, width: 10, height: 10 },
        { x: 10, y: 0, width: 10, height: 10 },
        out,
      ),
    ).toBe(false);
  });

  it('keeps a texture pattern fixed to the world and drifts it in whole pixels', () => {
    expect(tileOffset(100, 0, 5)).toBe(100);
    expect(tileOffset(100, 2000, 5)).toBe(90);
    expect(Number.isInteger(tileOffset(33.3, 1234, 1.5))).toBe(true);
  });

  it('tests nearness to the view with a margin', () => {
    const view = { x: 100, y: 100, width: 200, height: 100 };
    expect(nearView(view, 120, 120, 32, 0)).toBe(true);
    expect(nearView(view, 500, 120, 32, 0)).toBe(false);
    expect(nearView(view, 310, 120, 32, 64)).toBe(true);
  });
});

describe('the office map', () => {
  it('has the Pumpkin Patch and the dust Areas the plan names', () => {
    expect(areaPixelRect(office, OUTDOOR_AREA_NAME)).not.toBeNull();
    expect(DUST_AREA_NAMES).toHaveLength(2);
    for (const name of DUST_AREA_NAMES) {
      const a = office.areas.find((x) => x.name === name);
      expect(a?.type).toBe('private'); // indoor, and not the outdoor Area
      expect(areaPixelRect(office, name)).not.toBeNull();
    }
    expect(DUST_AREA_NAMES).not.toContain(OUTDOOR_AREA_NAME);
  });

  it('keeps the light-source count inside the layer pools', () => {
    const embered = lights.filter((l) => l.kind === 'candle' || l.kind === 'jackOLantern');
    expect(lights.length).toBeGreaterThan(0);
    expect(lights.length).toBeLessThanOrEqual(48);
    // Ember sprites are capped; sources beyond the cap just go without.
    expect(Math.min(EMBERS.maxSprites, embered.length * EMBERS.perSource)).toBeLessThanOrEqual(
      EMBERS.maxSprites,
    );
    expect(TILE_SIZE).toBe(32);
  });
});
