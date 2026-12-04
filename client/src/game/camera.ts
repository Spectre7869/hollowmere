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

/** The View setting (Req 58.6): Near is the zoom above, Far shows the World at 1x. */
export type ViewSetting = 'near' | 'far';

/** The zoom of the Far view (Req 58.6). */
export const FAR_ZOOM = 1;
/** Touch-only viewports narrower than this at load start in the Far view (Req 58.6). */
export const FAR_DEFAULT_MAX_WIDTH = 600;

/** The integer zoom for `view`: Far is 1x, Near is `chooseZoom` (Req 58.6, 6.16). */
export function viewZoom(view: ViewSetting, viewportWidth: number, tileSize: number): number {
  return view === 'far' ? FAR_ZOOM : chooseZoom(viewportWidth, tileSize);
}

/** The View with nothing saved: Far on touch-only devices under 600 px wide, else Near. */
export function defaultView(touchOnly: boolean, viewportWidth: number): ViewSetting {
  return touchOnly && viewportWidth < FAR_DEFAULT_MAX_WIDTH ? 'far' : 'near';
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
