/**
 * Camera placement for the World_Renderer (Req 6.10, 6.11, 6.16). Pure, so it can be
 * tested without Phaser; the World scene applies the result on every frame.
 *
 * `computeCamera` works in Map pixels: its result is the top-left corner of the visible
 * world rectangle. Under zoom the visible rectangle is the screen size divided by the
 * zoom, and `toPhaserScroll` converts that corner into Phaser's `scrollX`/`scrollY`.
 */

export interface Size {
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

/** Smallest zoom the World ever uses (Req 6.16). */
export const MIN_ZOOM = 2;
/** Most Tiles visible across the viewport width before the zoom steps up (Req 6.16). */
export const MAX_VISIBLE_TILES = 30;

/**
 * Integer zoom for a viewport `viewportWidth` screen pixels wide (Req 6.16): the smallest
 * integer ≥ 2 that shows at most 30 Tiles across. Whenever the width is 30 Tiles or more
 * at 2×, this lands in 20–30 visible Tiles: if `z - 1` showed more than 30, `z` shows more
 * than 30·(z−1)/z ≥ 20 for z ≥ 3. At 1280 px with 32-px Tiles this is 2× (20 Tiles).
 * Narrower viewports keep 2×. Invalid sizes fall back to 2×.
 */
export function chooseZoom(viewportWidth: number, tileSize: number): number {
  if (!Number.isFinite(viewportWidth) || !Number.isFinite(tileSize)) return MIN_ZOOM;
  if (viewportWidth <= 0 || tileSize <= 0) return MIN_ZOOM;
  return Math.max(MIN_ZOOM, Math.ceil(viewportWidth / (MAX_VISIBLE_TILES * tileSize)));
}

/**
 * The View setting (Req 60.6): Near is the zoom above (2 at phone and laptop widths),
 * Medium is 1.5, and Far shows the World at 1x.
 */
export type ViewSetting = 'near' | 'medium' | 'far';

/** The zoom of the Medium view (Req 60.6); the only zoom that is not a whole number. */
export const MEDIUM_ZOOM = 1.5;
/** The zoom of the Far view (Req 58.6, 60.6). */
export const FAR_ZOOM = 1;

/** The zoom for `view`: Far is 1x, Medium 1.5x, Near `chooseZoom` (Req 60.6, 6.16). */
export function viewZoom(view: ViewSetting, viewportWidth: number, tileSize: number): number {
  if (view === 'far') return FAR_ZOOM;
  if (view === 'medium') return MEDIUM_ZOOM;
  return chooseZoom(viewportWidth, tileSize);
}

/** The View with nothing saved: Medium on touch-only devices, else Near (Req 60.6). */
export function defaultView(touchOnly: boolean): ViewSetting {
  return touchOnly ? 'medium' : 'near';
}

/** World-space size visible through a `screen`-sized camera at `zoom`. */
export function visibleWorldSize(screen: Size, zoom: number): Size {
  return { width: screen.width / zoom, height: screen.height / zoom };
}

/**
 * Phaser scroll that puts the visible world's top-left corner at `topLeft`.
 *
 * Phaser 3 zooms around the camera's center (origin 0.5): the view matrix is
 * `translate(w/2) · scale(z) · translate(-w/2)` applied after `-scroll`, so the world point
 * at the screen center is `scroll + w/2`, and the visible left edge is
 * `scroll + w/2 - w/(2z)`. Solving for scroll gives `topLeft - (w/2)(1 - 1/z)`.
 * At zoom 1 this is `topLeft` unchanged.
 */
export function toPhaserScroll(topLeft: Point, screen: Size, zoom: number): Point {
  const k = 1 - 1 / zoom;
  return {
    x: topLeft.x - (screen.width / 2) * k,
    y: topLeft.y - (screen.height / 2) * k,
  };
}

/** Camera offset along one axis. */
function axisOffset(mapLength: number, viewLength: number, avatarCenter: number): number {
  // Map not larger than the viewport on this axis: center the Map (Req 6.11).
  // The offset is <= 0, so the Map sits in the middle with equal margins.
  if (mapLength <= viewLength) return (mapLength - viewLength) / 2;
  // Otherwise center the Avatar, clamped so no area outside the Map shows (Req 6.10).
  const centered = avatarCenter - viewLength / 2;
  return Math.min(mapLength - viewLength, Math.max(0, centered));
}

/**
 * Where the visible rectangle's top-left corner goes so the local Avatar's center
 * `avatarPos` is at the viewport center, except near Map edges (clamped to the edge) and
 * on axes where the Map is smaller than the viewport (Map centered). `viewport` is the
 * visible world extent, so under zoom pass `visibleWorldSize(screen, zoom)`.
 */
export function computeCamera(mapSize: Size, viewport: Size, avatarPos: Point): Point {
  return {
    x: axisOffset(mapSize.width, viewport.width, avatarPos.x),
    y: axisOffset(mapSize.height, viewport.height, avatarPos.y),
  };
}
