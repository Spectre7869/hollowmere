/**
 * Mobile basic mode decisions (Req 33). Pure: the client reads the browser once at load
 * and passes the facts in.
 */

/** Viewports narrower than this (CSS pixels) can load basic mode (Req 33.1, 33.2). */
export const BASIC_MODE_MAX_WIDTH = 768;

/** Basic mode renders at most this share of the Atmosphere particles (Req 33.6). */
export const BASIC_PARTICLE_SHARE = 0.5;

export type ClientMode = 'basic' | 'full';

export interface ModeInput {
  /** The browser reports touch input. */
  touch: boolean;
  /** The device has a mouse or trackpad pointer. */
  finePointer: boolean;
  /** Viewport width at load, in CSS pixels. */
  viewportWidth: number;
}

/**
 * Basic mode if and only if the device reports touch, reports no mouse or trackpad, and the
 * viewport is under 768 CSS pixels wide at load (Req 33.1, 33.2). A width that is not a
 * number counts as wide, so the standard mode loads.
 */
export function selectMode(input: ModeInput): ClientMode {
  const narrow = input.viewportWidth < BASIC_MODE_MAX_WIDTH;
  return input.touch && !input.finePointer && narrow ? 'basic' : 'full';
}

/**
 * The number of Atmosphere particles to render for a mode, given the standard-mode count
 * `base`. Basic mode rounds down to at most half; the result is never negative and never
 * more than `base` (Req 33.6).
 */
export function particleBudget(mode: ClientMode, base: number): number {
  const safe = Number.isFinite(base) ? Math.max(0, Math.floor(base)) : 0;
  return mode === 'basic' ? Math.floor(safe * BASIC_PARTICLE_SHARE) : safe;
}
