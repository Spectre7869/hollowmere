/**
 * Timing and layout of the quick-interaction icons in the World (Req 44.2, 44.6, 45.3,
 * 45.8, 47.4, 47.5, 47.7). Pure: every function takes the elapsed time explicitly, so the
 * views and tests share one set of rules.
 *
 * Every elapsed time is measured from when this client received the event
 * (`performance.now()` at receipt), not from the server's `at`, so clock skew between the
 * World_Server and the browser never shortens, lengthens, or skips an icon.
 *
 * Layout (Map pixels, relative to the Avatar frame's top-left): the 16×16 icons sit
 * centered over the Avatar, above the name tag and the Active_Speaker flame slot, so they
 * never cover the name, the flame, or the status dot.
 */
import type { ReactionIcon } from '@hollowmere/shared';
import { REACTION_FLOAT_MS } from '@hollowmere/shared';

/** Reaction and wave glyphs are 16×16 (art-direction "P1 Additions"). */
export const QUICK_ICON_SIZE = 16;

/** Left edge of a centered 16×16 icon over a 32×32 Avatar frame. */
export const QUICK_ICON_X = 8;

/**
 * Top edge of an icon at its starting position. The 7 px name tag is about 11 px tall
 * and ends 1 px above the frame (top near y = -12); the flame slot is the 12 px above it
 * with a 2 px gap (top near y = -26). The icon's bottom sits 2 px above that.
 */
export const QUICK_ICON_Y = -44;

/** How long the wave icon shows over the sender (Req 44.2). */
export const WAVE_ICON_MS = 2000;
/** One step of the wave wiggle outside Lights_On_Mode. */
export const WAVE_WIGGLE_MS = 250;

/** How long the knock indicator shows on the Door_Tile (Req 45.3). */
export const KNOCK_INDICATOR_MS = 3000;
/** `effects/knock.png`: three 32×32 frames side by side. */
export const KNOCK_STRIP = {
  path: 'effects/knock.png',
  frameWidth: 32,
  frameHeight: 32,
  frames: 3,
} as const;
/** One frame of the knock animation outside Lights_On_Mode. */
export const KNOCK_FRAME_MS = 250;

/** How long a World reaction shows (Req 47.4); the same 2 s as `reactionFloat`. */
export const REACTION_SHOW_MS = REACTION_FLOAT_MS;
/** At most this many Reactions show over one Avatar (Req 47.5). */
export const REACTION_STACK_LIMIT = 6;
/**
 * Horizontal offset of each stack slot, in Map pixels. All six differ, and a new Reaction
 * takes slot `sequence % 6`. Live Reactions of one Avatar are always the most recent ones
 * (all share one lifetime and the oldest goes first), so they hold distinct slots.
 */
export const REACTION_SLOT_OFFSETS: readonly number[] = Object.freeze([0, 6, -6, 10, -10, 3]);

export const WAVE_TEXTURE_KEY = 'quick:wave';
export const WAVE_ICON_PATH = 'icons/wave.png';
export const KNOCK_TEXTURE_KEY = 'quick:knock';

/** Texture key of a Reaction icon. */
export function reactionTextureKey(icon: ReactionIcon): string {
  return `quick:reaction:${icon}`;
}

/** Asset path of a Reaction icon. */
export function reactionIconPath(icon: ReactionIcon): string {
  return `icons/reactions/${icon}.png`;
}

/**
 * Horizontal wiggle of the wave icon `elapsedMs` after receipt: 0 or 1 px, alternating
 * every 250 ms, or always 0 in Lights_On_Mode (no movement, Req 44.6). Returns null once
 * 2 s have passed, when the icon goes (Req 44.2).
 */
export function waveIconOffset(elapsedMs: number, lightsOn: boolean): number | null {
  const t = Number.isNaN(elapsedMs) ? 0 : Math.max(0, elapsedMs);
  if (t >= WAVE_ICON_MS) return null;
  if (lightsOn) return 0;
  return Math.floor(t / WAVE_WIGGLE_MS) % 2;
}

/**
 * Frame of the knock strip `elapsedMs` after receipt: frames 0, 1, 2 looping every 250 ms,
 * or the first frame only in Lights_On_Mode (Req 45.8). Returns null once 3 s have passed,
 * when the indicator goes (Req 45.3).
 */
export function knockFrameAt(elapsedMs: number, lightsOn: boolean): number | null {
  const t = Number.isNaN(elapsedMs) ? 0 : Math.max(0, elapsedMs);
  if (t >= KNOCK_INDICATOR_MS) return null;
  if (lightsOn) return 0;
  return Math.floor(t / KNOCK_FRAME_MS) % KNOCK_STRIP.frames;
}

/** True while a Reaction received `elapsedMs` ago still shows (Req 47.4). */
export function reactionShowing(elapsedMs: number): boolean {
  return !(elapsedMs >= REACTION_SHOW_MS);
}

/** Horizontal offset of stack slot `slot` (taken modulo the limit). */
export function reactionSlotOffset(slot: number): number {
  const i = ((slot % REACTION_STACK_LIMIT) + REACTION_STACK_LIMIT) % REACTION_STACK_LIMIT;
  return REACTION_SLOT_OFFSETS[i]!;
}

/**
 * A drawn icon. Phaser's `Image` satisfies it; tests use a recording stand-in, so the
 * views below run without a renderer.
 */
export interface IconSprite {
  setPosition(x: number, y: number): unknown;
  setAlpha(alpha: number): unknown;
  setFrame(frame: number): unknown;
  destroy(): void;
}

/** Creates an icon from a loaded texture, or returns null when the texture is missing. */
export type IconFactory = (texture: string, frame: number) => IconSprite | null;

/** Where Avatars are drawn: the World scene's Avatar map satisfies it. */
export interface AvatarPositions {
  get(userId: string): { readonly x: number; readonly y: number } | undefined;
}
