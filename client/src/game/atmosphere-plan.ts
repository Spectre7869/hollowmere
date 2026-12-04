/**
 * The Atmosphere layer's decisions, with no Phaser and explicit timestamps (Req 27.3, 27.4,
 * 30.3, 30.4): which effects run in which mode, their parameters, and the time functions
 * that drive them (candle flicker, rising embers, the occasional bat flight, falling rain).
 * `atmosphere.ts` draws the result.
 *
 * Atmosphere stays scenery. The office is bright by default (every Area is lit, see
 * `ambientLuminanceGrid` in `shared`), so every effect here is faint and small, and the one
 * strong darkening, the Private_Area overlay, lives in `private-area-overlay.ts`.
 *
 * Lights_On_Mode (Req 27.3, 27.4, 30.4): no candle flicker, no screen shake, no bats (a
 * moving shape that fades in over the Pumpkin Patch could startle), fog at 30% opacity and
 * not drifting, and half-density, half-speed embers, dust, and rain. Nothing in either mode
 * covers more than 25% of the viewport within 200 ms, and in Lights_On_Mode every
 * brightness modulation changes direction at most 3 times per second
 * (`brightnessChangesPerSecond`).
 */
import { fogOpacityScale, TILE_SIZE, type GameMap } from '@hollowmere/shared';
import type { PixelRect } from './avatar-effects';

/** The Area that gets rain, faint drifting fog, and bat flights (Req 30.3, 30.9). */
export const OUTDOOR_AREA_NAME = 'Pumpkin Patch';
/** The Areas that get drifting dust motes (indoor Areas, Req 30.3). */
export const DUST_AREA_NAMES: readonly string[] = ['The Library', 'Crypt Server Room'];

// ---------------------------------------------------------------------------
// Candle flicker
// ---------------------------------------------------------------------------

/**
 * Flicker of the candle and jack-o'-lantern halos: a small bounded modulation of each halo's
 * own alpha, never a screen-wide effect. The multiplier stays within 1 ± `amplitude`.
 */
export const FLICKER = {
  amplitude: 0.1,
  /** Two sine components (Hz); their sum sets the flicker. */
  hz: [3.1, 7.3],
} as const;

/** Halo alpha multiplier at `now` (ms) for the source numbered `seed`; 1 without flicker. */
export function flickerMultiplier(now: number, seed: number, lightsOn: boolean): number {
  if (lightsOn) return 1;
  const t = now / 1000;
  const phase = seed * 2.399963;
  const wave =
    0.5 *
    (Math.sin(2 * Math.PI * FLICKER.hz[0] * t + phase) +
      Math.sin(2 * Math.PI * FLICKER.hz[1] * t + phase * 1.7));
  return 1 + FLICKER.amplitude * wave;
}

// ---------------------------------------------------------------------------
// Embers
// ---------------------------------------------------------------------------

/** Embers rising from candles and jack-o'-lanterns (the `embers` Tile texture). */
export const EMBERS = {
  /** Hard cap on ember sprites on screen at once. */
  maxSprites: 24,
  /** Sprites per light source (phase-shifted). */
  perSource: 2,
  periodMs: 3200,
  risePx: 12,
  alpha: 0.7,
  /** Sources this many pixels beyond the viewport are skipped. */
  marginPx: 64,
} as const;

/** Phase 0..1 of ember number `index` at `now`, `index` offsetting each sprite. */
export function emberPhase(now: number, index: number, lightsOn: boolean): number {
  const period = lightsOn ? EMBERS.periodMs * 2 : EMBERS.periodMs;
  const p = (now / period + index / EMBERS.perSource) % 1;
  return p < 0 ? p + 1 : p;
}

/** Ember alpha for a phase: eases in over the first quarter and fades out as it rises. */
export function emberAlpha(phase: number): number {
  return EMBERS.alpha * Math.min(1, phase * 4) * (1 - phase);
}

/** Ember rise in whole pixels, so the sprite stays on the pixel grid. */
export function emberRise(phase: number): number {
  return Math.round(EMBERS.risePx * phase);
}

// ---------------------------------------------------------------------------
// Bats
// ---------------------------------------------------------------------------

/** One bat flight across the Pumpkin Patch every `cycleMs`, slow, fading in and out. */
export const BATS = {
  cycleMs: 75_000,
  flightMs: 14_000,
  fadeMs: 2_500,
  speedPxPerS: 48,
  alpha: 0.9,
  frameSize: TILE_SIZE,
  frames: 8,
  fps: 8,
} as const;

/** A bat's drawn state; `batFlightAt` fills one in place so the frame loop allocates nothing. */
export interface BatState {
  x: number;
  y: number;
  alpha: number;
  frame: number;
}

/** Deterministic 0..1 value from a flight number and a channel. */
function hash01(n: number, channel: number): number {
  let h = Math.imul(n + 1, 0x9e3779b1) ^ Math.imul(channel + 1, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/**
 * Where the bat is at `now` (ms) while crossing `patch`: writes into `out` and returns true,
 * or returns false between flights. The start point, height, and direction come from the
 * flight number, so the schedule is the same for every client and needs no state. It fades
 * in and out over `BATS.fadeMs`, so it never appears suddenly (Req 27.4).
 */
export function batFlightAt(now: number, patch: PixelRect, out: BatState): boolean {
  const n = Math.floor(now / BATS.cycleMs);
  const t = now - n * BATS.cycleMs;
  if (t >= BATS.flightMs) return false;
  const travel = (BATS.speedPxPerS * BATS.flightMs) / 1000;
  const span = Math.max(0, patch.width - BATS.frameSize - travel);
  const leftToRight = hash01(n, 3) < 0.5;
  const x0 = patch.x + span * hash01(n, 1) + (leftToRight ? 0 : travel);
  const bandTop = patch.y + 2 * TILE_SIZE;
  const bandHeight = Math.max(0, patch.height - 5 * TILE_SIZE);
  const y0 = bandTop + bandHeight * hash01(n, 2);
  const along = (BATS.speedPxPerS * t) / 1000;
  out.x = Math.round(x0 + (leftToRight ? along : -along));
  out.y = Math.round(y0 + 3 * Math.sin((2 * Math.PI * t) / 2400));
  out.alpha = BATS.alpha * Math.min(1, t / BATS.fadeMs, (BATS.flightMs - t) / BATS.fadeMs);
  out.frame = Math.floor((t / 1000) * BATS.fps) % BATS.frames;
  return true;
}

// ---------------------------------------------------------------------------
// Rain, fog, dust (tiling textures clipped to a rectangle)
// ---------------------------------------------------------------------------

/** Falling rain over the Pumpkin Patch: faint and low density. */
export const RAIN = { alpha: 0.35, fallPxPerS: 150 } as const;
/** Drifting fog over the Pumpkin Patch: mood only, far fainter than the Private_Area fog. */
export const COURTYARD_FOG = { alpha: 0.5, scale: 2, driftX: 5, driftY: 1.5 } as const;
/** Dust motes in The Library and the Crypt Server Room. */
export const DUST = { alpha: 0.5, scale: 1, driftX: 1.5, driftY: -3 } as const;

/** Rect where `a` and `b` overlap, written into `out`; false when they do not overlap. */
export function intersectInto(a: PixelRect, b: PixelRect, out: PixelRect): boolean {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.width, b.x + b.width);
  const bottom = Math.min(a.y + a.height, b.y + b.height);
  if (right <= x || bottom <= y) return false;
  out.x = x;
  out.y = y;
  out.width = right - x;
  out.height = bottom - y;
  return true;
}

/**
 * Texture offset along one axis for a TileSprite placed at `origin` (its clip rectangle's x
 * or y), so its pattern is fixed to the world and then drifts by `drift` px/s. Whole pixels
 * only, so tiled pixel art stays crisp.
 */
export function tileOffset(origin: number, now: number, drift: number): number {
  return Math.round(origin - (drift * now) / 1000);
}

// ---------------------------------------------------------------------------
// The plan
// ---------------------------------------------------------------------------

/** One brightness modulation and how fast it changes direction. */
export interface Modulation {
  name: string;
  /** Cycles per second. */
  hz: number;
}

/** Direction changes per second of a sinusoidal brightness modulation at `hz` (two per cycle). */
export function brightnessChangesPerSecond(hz: number): number {
  return 2 * hz;
}

/** Everything the layer draws in one mode. */
export interface AtmospherePlan {
  lightsOn: boolean;
  /** Always false: the World_Renderer has no screen shake in either mode (Req 27.3). */
  screenShake: false;
  /** Halo flicker amplitude (alpha fraction), or null for steady halos. */
  flickerAmplitude: number | null;
  /** Ember sprites per source, 0..`EMBERS.perSource`. */
  embersPerSource: number;
  /** True when bats cross the Pumpkin Patch. */
  bats: boolean;
  /** Rain: alpha and fall speed, in px/s, or null. */
  rain: { alpha: number; fallPxPerS: number } | null;
  /** Courtyard fog: alpha scale (at most 30% of default in Lights_On_Mode) and drift speed scale. */
  fog: { alpha: number; driftScale: number };
  /** Dust alpha and drift speed scale. */
  dust: { alpha: number; driftScale: number };
  /** Every brightness modulation this plan runs. */
  modulations: readonly Modulation[];
}

/** The effects and parameters for a mode. */
export function planAtmosphere(lightsOn: boolean): AtmospherePlan {
  const calm = lightsOn ? 0.5 : 1;
  const modulations: Modulation[] = [
    { name: 'ember', hz: 1000 / (lightsOn ? EMBERS.periodMs * 2 : EMBERS.periodMs) },
  ];
  if (!lightsOn) {
    modulations.push(
      { name: 'flicker-slow', hz: FLICKER.hz[0] },
      { name: 'flicker-fast', hz: FLICKER.hz[1] },
      { name: 'bat-fade', hz: 1000 / (2 * BATS.fadeMs) },
    );
  }
  return {
    lightsOn,
    screenShake: false,
    flickerAmplitude: lightsOn ? null : FLICKER.amplitude,
    embersPerSource: lightsOn ? 1 : EMBERS.perSource,
    bats: !lightsOn,
    rain: { alpha: RAIN.alpha * calm, fallPxPerS: RAIN.fallPxPerS * calm },
    fog: { alpha: COURTYARD_FOG.alpha * fogOpacityScale(lightsOn), driftScale: lightsOn ? 0 : 1 },
    dust: { alpha: DUST.alpha * calm, driftScale: calm },
    modulations,
  };
}

/** A named Area's rectangle in Map pixels, or null when the Map has no such Area. */
export function areaPixelRect(map: GameMap, name: string): PixelRect | null {
  const a = map.areas.find((x) => x.name === name);
  if (a === undefined) return null;
  return {
    x: a.col * TILE_SIZE,
    y: a.row * TILE_SIZE,
    width: a.w * TILE_SIZE,
    height: a.h * TILE_SIZE,
  };
}

/** True when a `size`-pixel square at (`x`, `y`) lies within `margin` of `view`. */
export function nearView(
  view: PixelRect,
  x: number,
  y: number,
  size: number,
  margin: number,
): boolean {
  return (
    x + size >= view.x - margin &&
    x <= view.x + view.width + margin &&
    y + size >= view.y - margin &&
    y <= view.y + view.height + margin
  );
}
