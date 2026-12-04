/**
 * The Active_Speaker candle flame above an Avatar (Req 17.4, 17.6, 17.9). Pure: which
 * frame to show and where, in Map pixels. The World scene draws it with the Avatar's name
 * tag, above every Map layer, for each User in the latest `media:speaking` set.
 *
 * - The flame sits centered above the name tag, with a 1 px gap over the tag's outline, so
 *   it never covers the name tag or the status dot under the feet.
 * - It flickers by looping the generated strip; in Lights_On_Mode it shows frame 0 only, so
 *   its shape, size, and brightness stay constant from frame to frame (Req 17.9).
 */
import { loopFrameAt } from '../avatar/avatar-render';

/** The generated strip (`scripts/src/generators/effects.ts`, `CANDLE_FLAME_SHEET`). */
export const CANDLE_FLAME = {
  path: 'effects/candle-flame.png',
  frameWidth: 8,
  frameHeight: 12,
  frames: 4,
  fps: 8,
} as const;

export const CANDLE_FLAME_TEXTURE_KEY = 'effect:candle-flame';

/** Flame frame at `now` (ms): the flicker loop, or the static frame 0 in Lights_On_Mode. */
export function flameFrame(now: number, lightsOnMode: boolean): number {
  if (lightsOnMode) return 0;
  return loopFrameAt(now, CANDLE_FLAME.frames, CANDLE_FLAME.fps);
}

/**
 * Top-left of the flame for a name tag box whose top-left is (`tag.x`, `tag.y`) and width
 * `tag.width`: centered on the tag, its bottom 1 px above the tag's 1 px outline.
 */
export function flamePlacement(tag: { x: number; y: number; width: number }): {
  x: number;
  y: number;
} {
  return {
    x: Math.round(tag.x + tag.width / 2 - CANDLE_FLAME.frameWidth / 2),
    y: tag.y - 2 - CANDLE_FLAME.frameHeight,
  };
}
