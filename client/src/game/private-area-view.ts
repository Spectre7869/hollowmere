/**
 * Pure rules for the Private_Area view (Req 18.5): which Tiles stay lit while the local
 * User is inside a Private_Area, the rectangles the outside overlay covers, how dark and
 * foggy that overlay is, and its 300 ms fade. `world-scene.ts` draws the result.
 *
 * Which Tiles count as inside: the Private_Area rectangle, plus the wall Tiles that
 * enclose it (the ring defined by `privateAreaInsideTiles` in `shared`), so the room keeps
 * its walls while everything else darkens.
 *
 * Darkness and fog: a flat `midnight-deep` dim, with drifting `fog.png` layers over it. The
 * dim alpha is derived from the shared `LUMINANCE` targets (`dimAlphaFor`), so a pure-white
 * outside Tile ends at `LUMINANCE.privateOutside` (0.3) by default and at
 * `LUMINANCE.privateOutsideLightsOn` (0.55) in Lights_On_Mode before fog, and the densest
 * fog moves it by under 0.12 (about 0.40 and 0.56). Lights_On_Mode keeps fog at 30% of its
 * default opacity, with no drift.
 */
import {
  LILAC_ASH,
  LUMINANCE,
  MIDNIGHT_DEEP,
  privateAreaInsideTiles,
  type Area,
  type GameMap,
} from '@hollowmere/shared';

/**
 * Tiles drawn at normal brightness while the local User is inside `area`: the rectangle plus
 * its enclosing wall ring. The ring rule lives in `shared/src/lighting.ts`
 * (`privateAreaInsideTiles`), so the renderer and `tileLuminance` agree on what is inside.
 */
export const litTiles: (map: GameMap, area: TileRect) => boolean[] = privateAreaInsideTiles;

/** A rectangle in Tiles. */
export interface TileRect {
  col: number;
  row: number;
  w: number;
  h: number;
}

/** The Private_Area named `areaId`, or null when the Map has no such Private_Area. */
export function privateAreaNamed(map: GameMap, areaId: string): Area | null {
  if (areaId === '') return null;
  return map.areas.find((a) => a.type === 'private' && a.name === areaId) ?? null;
}

/**
 * The unlit Tiles as few rectangles: runs of unlit Tiles per row, with identical runs in
 * consecutive rows merged. Every unlit Tile is in exactly one rectangle; no lit Tile is in any.
 */
export function outsideRects(lit: readonly boolean[], width: number, height: number): TileRect[] {
  const done: TileRect[] = [];
  let open = new Map<string, TileRect>();
  for (let row = 0; row < height; row++) {
    const next = new Map<string, TileRect>();
    let col = 0;
    while (col < width) {
      if (lit[row * width + col] === true) {
        col++;
        continue;
      }
      const start = col;
      while (col < width && lit[row * width + col] !== true) col++;
      const key = `${start}:${col - start}`;
      const prev = open.get(key);
      if (prev !== undefined) {
        prev.h++;
        open.delete(key);
        next.set(key, prev);
      } else {
        next.set(key, { col: start, row, w: col - start, h: 1 });
      }
    }
    done.push(...open.values());
    open = next;
  }
  done.push(...open.values());
  return done.sort((a, b) => a.row - b.row || a.col - b.col);
}

// ---------------------------------------------------------------------------
// Darkness and fog
// ---------------------------------------------------------------------------

/** The overlay's look; colors are palette hex values. */
export interface OverlayStyle {
  dimColor: string;
  /** Alpha of the flat dim over outside Tiles. */
  dimAlpha: number;
  fogColor: string;
  /** Opacity of each fog layer (1 = the texture's own alpha). */
  fogAlpha: number;
  /** Whether the fog layers drift. */
  fogDrift: boolean;
}

/** Highest alpha in the generated `tiles/effects/fog.png` (its wisps use 16–40). */
export const FOG_TEXTURE_MAX_ALPHA = 40 / 255;
/** Fog layers drawn over the dim, at different scales and drift directions. */
export const FOG_LAYERS = [
  { scale: 2, driftX: 6, driftY: 2 },
  { scale: 3, driftX: -4, driftY: 1 },
] as const;

/**
 * Dim alpha that takes a pure-white Tile (255) to `target` (0..1) of its luminance under a
 * flat dim in `dimColor`, before fog: `(1 − a) + a · L(dim)/255 = target`.
 */
export function dimAlphaFor(target: number, dimColor: string): number {
  return (1 - target) / (1 - luminance(dimColor) / 255);
}

export const DEFAULT_OVERLAY: OverlayStyle = {
  dimColor: MIDNIGHT_DEEP,
  dimAlpha: dimAlphaFor(LUMINANCE.privateOutside, MIDNIGHT_DEEP),
  fogColor: LILAC_ASH,
  fogAlpha: 1,
  fogDrift: true,
};

/** Lights_On_Mode: lighter dim, fog at 30% of default opacity, no drift (Req 27). */
export const LIGHTS_ON_OVERLAY: OverlayStyle = {
  dimColor: MIDNIGHT_DEEP,
  dimAlpha: dimAlphaFor(LUMINANCE.privateOutsideLightsOn, MIDNIGHT_DEEP),
  fogColor: LILAC_ASH,
  fogAlpha: 0.3,
  fogDrift: false,
};

export function overlayStyle(lightsOnMode: boolean): OverlayStyle {
  return lightsOnMode ? LIGHTS_ON_OVERLAY : DEFAULT_OVERLAY;
}

/** Relative luminance (0–255 scale, Rec. 709 weights on sRGB values) of a `#rrggbb` color. */
export function luminance(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16);
  return 0.2126 * ((n >> 16) & 0xff) + 0.7152 * ((n >> 8) & 0xff) + 0.0722 * (n & 0xff);
}

/** Combined fog coverage where every layer's densest wisp overlaps (0–1). */
export function maxFogCoverage(style: OverlayStyle): number {
  const layer = FOG_TEXTURE_MAX_ALPHA * style.fogAlpha;
  return 1 - (1 - layer) ** FOG_LAYERS.length;
}

/**
 * On-screen luminance of an outside pixel with base luminance `base` (0–255) under the
 * overlay at `fade` (0–1), with fog coverage `fog` (0 to `maxFogCoverage`).
 */
export function outsideLuminance(base: number, style: OverlayStyle, fog: number, fade = 1): number {
  const dim = style.dimAlpha * fade;
  const f = fog * fade;
  const dimmed = base * (1 - dim) + luminance(style.dimColor) * dim;
  return dimmed * (1 - f) + luminance(style.fogColor) * f;
}

/** Fraction of an outside Tile's own light that reaches the screen at full overlay. */
export function outsideTransmission(style: OverlayStyle, fog: number): number {
  return (1 - style.dimAlpha) * (1 - fog);
}

// ---------------------------------------------------------------------------
// Fade
// ---------------------------------------------------------------------------

/** A full fade in or out takes this long. */
export const PRIVATE_FADE_MS = 300;

/** A linear fade of the overlay level from `from` to `to`, started at `startedAt`. */
export interface FadeState {
  from: number;
  to: number;
  startedAt: number;
}

export const FADE_HIDDEN: FadeState = { from: 0, to: 0, startedAt: 0 };

/** The overlay level (0 hidden, 1 full) at `now`. */
export function fadeLevel(fade: FadeState, now: number): number {
  const span = Math.abs(fade.to - fade.from) * PRIVATE_FADE_MS;
  if (span === 0 || now - fade.startedAt >= span) return fade.to;
  if (now <= fade.startedAt) return fade.from;
  return fade.from + ((fade.to - fade.from) * (now - fade.startedAt)) / span;
}

/**
 * Fades toward `to` from the level shown at `now`, at the full-fade speed, so reversing a
 * half-done fade takes half the time. Re-targeting the current target changes nothing.
 */
export function fadeTo(fade: FadeState, to: number, now: number): FadeState {
  if (fade.to === to) return fade;
  return { from: fadeLevel(fade, now), to, startedAt: now };
}
