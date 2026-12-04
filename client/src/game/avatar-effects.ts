/**
 * Spawn and despawn effects for Avatars (Req 5.4–5.7, 11.7, 26.1, 26.6). Pure: callers
 * pass explicit timestamps (ms) and rectangles in Map pixels, so the play-or-skip rules
 * and the timing are tested without Phaser. The World scene draws each `EffectFrame`
 * through an `AvatarEffectView` (avatar-effect-view.ts).
 *
 * Play-or-skip rules:
 * - The arriving User always sees their own spawn effect (Req 5.4, 5.5).
 * - Another User sees it only when the Avatar's entry was observed live by this World
 *   (`spawnedAt` is set and not earlier than `viewerSince`) and the spawn Tile is inside
 *   the camera view at that moment (Req 5.4, 5.5, 5.7). A Presence that was already in
 *   the Space when this client joined, or that came back from a reconnect, has
 *   `spawnedAt === null` and is drawn fully at once (Req 5.7, 11.7).
 * - The effect is chosen by the Area of the spawn Tile: rise-from-grave inside the
 *   Pumpkin Patch (the spawn Area), fade-in inside the Lobby. Other Areas have no spawn
 *   effect in the requirements, so the Avatar is drawn fully at once.
 * - On removal, dissolve-into-mist plays only when the camera view contains any part of
 *   the Avatar; it completes within 1.5 s (Req 26.1). Otherwise the Avatar is removed at once.
 */
import {
  areaContaining,
  TILE_SIZE,
  type CardinalDirection,
  type GameMap,
  type Tile,
} from '@hollowmere/shared';

export type SpawnEffect = 'rise-from-grave' | 'fade-in';
export type AvatarEffect = SpawnEffect | 'dissolve-into-mist';

/** Spawn effects last 500–2000 ms (Req 5.4, 5.5). */
export const MIN_SPAWN_EFFECT_MS = 500;
export const MAX_SPAWN_EFFECT_MS = 2000;
/** The dissolve completes within 1.5 s (Req 26.1). */
export const MAX_DESPAWN_EFFECT_MS = 1500;

export const EFFECT_DURATION_MS: Readonly<Record<AvatarEffect, number>> = {
  'rise-from-grave': 1200,
  'fade-in': 800,
  'dissolve-into-mist': 1000,
};

/** Name of the Area whose Tiles spawn with the fade-in effect (Req 5.5). */
export const LOBBY_AREA_NAME = 'Lobby';

/** Pose an Avatar holds during, and ends in after, a spawn effect (Req 5.6). */
export const SPAWN_POSE: { readonly facing: CardinalDirection; readonly animation: 'idle' } = {
  facing: 'south',
  animation: 'idle',
};

/** How far the dissolving Avatar drifts up, in Map pixels. */
export const DISSOLVE_DRIFT_PX = 6;

/** An axis-aligned rectangle in Map pixels. */
export interface PixelRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** True when the rectangles share any area (touching edges do not count). */
export function rectsOverlap(a: PixelRect, b: PixelRect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** The Map-pixel rectangle of a Tile. */
export function tileRect(tile: Tile): PixelRect {
  return { x: tile.col * TILE_SIZE, y: tile.row * TILE_SIZE, width: TILE_SIZE, height: TILE_SIZE };
}

/**
 * Spawn effect for an Avatar entering on `tile`: rise-from-grave in a spawn Area (the
 * Pumpkin Patch), fade-in in the Lobby, otherwise none.
 */
export function spawnEffectForTile(map: GameMap, tile: Tile): SpawnEffect | null {
  const area = areaContaining(map, tile);
  if (area === null) return null;
  if (area.type === 'spawn') return 'rise-from-grave';
  if (area.name === LOBBY_AREA_NAME) return 'fade-in';
  return null;
}

export interface SpawnDecision {
  map: GameMap;
  /** The Tile the Avatar entered on. */
  tile: Tile;
  /** True for the local User's own Avatar (the arriving User). */
  local: boolean;
  /**
   * When this client saw the Presence enter the World, on the World's clock; null when it
   * was already present at join, came back from a reconnect, or was not seen entering.
   */
  spawnedAt: number | null;
  /** When this World started showing Avatars, on the same clock. */
  viewerSince: number;
  /** The camera's visible Map rectangle now. */
  view: PixelRect;
}

/** The spawn effect to play, or null to draw the Avatar fully at once. */
export function chooseSpawnEffect(d: SpawnDecision): SpawnEffect | null {
  if (d.spawnedAt === null) return null;
  if (!d.local) {
    // A World that started after the entry is a late viewer (Req 5.7).
    if (d.spawnedAt < d.viewerSince) return null;
    if (!rectsOverlap(tileRect(d.tile), d.view)) return null;
  }
  return spawnEffectForTile(d.map, d.tile);
}

/** True when the removed Avatar, drawn at `avatar`, is visible and should dissolve (Req 26.1). */
export function shouldDissolve(avatar: PixelRect, view: PixelRect): boolean {
  return rectsOverlap(avatar, view);
}

/** How to draw an Avatar at one moment of an effect. */
export interface EffectFrame {
  /** 0 at the start, 1 at the end. */
  progress: number;
  /** Opacity of the Avatar, 0–1. */
  alpha: number;
  /** Vertical offset from the Avatar's Tile position, in whole Map pixels (down is +). */
  offsetY: number;
  /**
   * For rise-from-grave, the ground line the Avatar is cropped at, as a distance below the
   * Avatar's top edge in Map pixels; null when nothing is cropped.
   */
  cropBottom: number | null;
  /** True once the effect has finished. */
  done: boolean;
}

/** The frame of `effect` after `elapsedMs`. A finished spawn effect draws the Avatar fully. */
export function effectFrame(effect: AvatarEffect, elapsedMs: number): EffectFrame {
  const duration = EFFECT_DURATION_MS[effect];
  const t = Number.isFinite(elapsedMs) ? elapsedMs : duration;
  const progress = Math.min(1, Math.max(0, t / duration));
  const done = progress >= 1;
  switch (effect) {
    case 'rise-from-grave': {
      // Ease out: the Avatar climbs fast, then settles onto its Tile.
      const eased = 1 - (1 - progress) ** 2;
      return {
        progress,
        alpha: 1,
        offsetY: done ? 0 : Math.round(TILE_SIZE * (1 - eased)),
        cropBottom: done ? null : TILE_SIZE,
        done,
      };
    }
    case 'fade-in':
      return { progress, alpha: progress, offsetY: 0, cropBottom: null, done };
    case 'dissolve-into-mist':
      return {
        progress,
        alpha: 1 - progress,
        offsetY: -Math.round(DISSOLVE_DRIFT_PX * progress),
        cropBottom: null,
        done,
      };
  }
}
