/**
 * Pure Avatar layering helpers shared by the Avatar_Customizer preview and the World_Renderer:
 * which image each layer draws, in which order, with which source frame, and how the tint
 * swaps the outfit's neutral greys for the tint ramp. No DOM, Phaser, or React here.
 */
import { hexToRgb, type AvatarConfig, type AvatarPart } from '@hollowmere/shared';
import type {
  AnimationName,
  AvatarRenderCatalog,
  Direction,
  LayerName,
  PartInfo,
} from './avatar-catalog';

/** One image draw of a layered Avatar frame. */
export interface LayerDraw {
  layer: LayerName;
  /** Repository-relative image path. */
  path: string;
  /** Source rectangle in the image. */
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  /** Tint id whose ramp replaces the neutral greys, or null to draw the image as is. */
  tint: string | null;
}

export interface FrameSelection {
  direction: Direction;
  animation: AnimationName;
  /** Body/part animation frame index. */
  frame: number;
  /** Aura sheet frame index. */
  auraFrame: number;
}

/** The draw layer of each layered (non-body) part. */
const PART_LAYER: Readonly<Record<'outfit' | 'head' | 'accessory', LayerName>> = {
  outfit: 'outfit',
  head: 'headwear',
  accessory: 'accessory',
};

/** Frame index of a looping animation `timeMs` after it started. */
export function loopFrameAt(timeMs: number, frames: number, fps: number): number {
  if (frames <= 1 || fps <= 0 || !Number.isFinite(timeMs) || timeMs < 0) return 0;
  return Math.floor((timeMs * fps) / 1000) % frames;
}

/** The idle frame facing `direction` at `timeMs`, with the aura animating at its own rate. */
export function idleSelection(
  catalog: AvatarRenderCatalog,
  config: AvatarConfig,
  timeMs: number,
  direction: Direction = 'down',
): FrameSelection {
  const idle = catalog.animations.idle;
  const aura = catalog.auras.find((a) => a.id === config.aura);
  return {
    direction,
    animation: 'idle',
    frame: loopFrameAt(timeMs, idle.frames, idle.fps),
    auraFrame: aura === undefined ? 0 : loopFrameAt(timeMs, aura.frames, aura.fps),
  };
}

/** Fills the catalog's `framePath` template. */
export function framePath(
  catalog: AvatarRenderCatalog,
  basePath: string,
  direction: Direction,
  animation: AnimationName,
  frame: number,
): string {
  return catalog.framePath
    .replace('{path}', basePath)
    .replace('{direction}', direction)
    .replace('{animation}', animation)
    .replace('{frame}', String(frame));
}

function partList(
  catalog: AvatarRenderCatalog,
  part: keyof typeof PART_LAYER,
): readonly PartInfo[] {
  if (part === 'outfit') return catalog.outfits;
  if (part === 'head') return catalog.headwear;
  return catalog.accessories;
}

/**
 * The draws for one Avatar frame, bottom layer first, following the catalog's layer order.
 * `layers` limits the plan to some parts (thumbnails); by default every part is drawn.
 * Ids missing from the catalog are skipped, so a bad config draws less rather than throwing.
 */
export function buildLayerPlan(
  config: AvatarConfig,
  catalog: AvatarRenderCatalog,
  selection: FrameSelection,
  layers: readonly AvatarPart[] = ['body', 'outfit', 'head', 'accessory', 'aura'],
): LayerDraw[] {
  const size = catalog.frameSize;
  const body = catalog.bodies.find((b) => b.id === config.body);
  if (body === undefined) return [];
  const { direction, animation, frame } = selection;
  const byLayer = new Map<LayerName, LayerDraw>();
  const whole = { sx: 0, sy: 0, sw: size, sh: size };

  if (layers.includes('body')) {
    byLayer.set('body', {
      layer: 'body',
      path: framePath(catalog, body.path, direction, animation, frame),
      ...whole,
      tint: catalog.tintLayers.includes('body') ? config.tint : null,
    });
  }
  for (const part of ['outfit', 'head', 'accessory'] as const) {
    if (!layers.includes(part)) continue;
    const info = partList(catalog, part).find((p) => p.id === config[part]);
    if (info === undefined) continue;
    const layer = PART_LAYER[part];
    const base = catalog.bodyPartPath
      .replace('{path}', info.path)
      .replace('{body}', body.pathSegment);
    byLayer.set(layer, {
      layer,
      path: framePath(catalog, base, direction, animation, frame),
      ...whole,
      tint: info.tintable && catalog.tintLayers.includes(layer) ? config.tint : null,
    });
  }
  if (layers.includes('aura')) {
    const aura = catalog.auras.find((a) => a.id === config.aura);
    if (aura !== undefined) {
      const layer: LayerName = aura.layer === 'under' ? 'aura-under' : 'aura-over';
      byLayer.set(layer, {
        layer,
        path: aura.path,
        sx: (selection.auraFrame % aura.frames) * aura.frameWidth,
        sy: 0,
        sw: aura.frameWidth,
        sh: aura.frameHeight,
        tint: null,
      });
    }
  }
  return catalog.layerOrder.flatMap((l) => {
    const draw = byLayer.get(l);
    return draw === undefined ? [] : [draw];
  });
}

/** Every image the idle animation of `config` facing `direction` needs. */
export function idleImagePaths(
  catalog: AvatarRenderCatalog,
  config: AvatarConfig,
  direction: Direction = 'down',
): string[] {
  const paths = new Set<string>();
  for (let frame = 0; frame < catalog.animations.idle.frames; frame++) {
    const plan = buildLayerPlan(config, catalog, {
      direction,
      animation: 'idle',
      frame,
      auraFrame: 0,
    });
    for (const draw of plan) paths.add(draw.path);
  }
  return [...paths];
}

/**
 * Idle images for every option the Avatar_Customizer can switch to from `config` (one part
 * changed at a time), so any single selection change draws from cache.
 */
export function neighborImagePaths(catalog: AvatarRenderCatalog, config: AvatarConfig): string[] {
  const paths = new Set<string>();
  const add = (c: AvatarConfig) => idleImagePaths(catalog, c).forEach((p) => paths.add(p));
  for (const b of catalog.bodies) add({ ...config, body: b.id });
  for (const o of catalog.outfits) add({ ...config, outfit: o.id });
  for (const h of catalog.headwear) add({ ...config, head: h.id });
  for (const a of catalog.accessories) add({ ...config, accessory: a.id });
  for (const a of catalog.auras) add({ ...config, aura: a.id });
  return [...paths];
}

/** Packs an RGB triple into one integer key. */
export const rgbKey = (r: number, g: number, b: number): number => (r << 16) | (g << 8) | b;

/**
 * The color swap for `tintId`: each neutral ramp color maps to the tint ramp color at the same
 * step. Returns null for an unknown tint or one whose ramp equals the neutral ramp.
 */
export function tintSwapFor(
  catalog: AvatarRenderCatalog,
  tintId: string,
): ReadonlyMap<number, number> | null {
  const tint = catalog.tints.find((t) => t.id === tintId);
  if (tint === undefined) return null;
  const swap = new Map<number, number>();
  catalog.neutralRamp.forEach((from, i) => {
    const to = tint.ramp[i];
    if (to === undefined || to === from) return;
    swap.set(rgbKey(...hexToRgb(from)), rgbKey(...hexToRgb(to)));
  });
  return swap.size === 0 ? null : swap;
}

/**
 * Swaps colors in RGBA pixel data in place. Alpha is kept, and fully transparent pixels are
 * left alone, so semi-transparent palette pixels stay palette colors with their own alpha.
 */
export function applyTintSwap(pixels: Uint8ClampedArray, swap: ReadonlyMap<number, number>): void {
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    if (pixels[i + 3] === 0) continue;
    const to = swap.get(rgbKey(pixels[i]!, pixels[i + 1]!, pixels[i + 2]!));
    if (to === undefined) continue;
    pixels[i] = (to >> 16) & 0xff;
    pixels[i + 1] = (to >> 8) & 0xff;
    pixels[i + 2] = to & 0xff;
  }
}

/** The part of a 2D canvas context that `drawLayerPlan` uses. */
export interface DrawTarget<Img> {
  imageSmoothingEnabled: boolean;
  clearRect(x: number, y: number, w: number, h: number): void;
  drawImage(
    image: Img,
    sx: number,
    sy: number,
    sw: number,
    sh: number,
    dx: number,
    dy: number,
    dw: number,
    dh: number,
  ): void;
}

/**
 * Draws `plan` scaled by the integer `scale` with nearest-neighbor sampling. Draws nothing and
 * returns false when any image is not ready, so a half-loaded Avatar never flashes on screen.
 */
export function drawLayerPlan<Img>(
  target: DrawTarget<Img>,
  plan: readonly LayerDraw[],
  imageFor: (draw: LayerDraw) => Img | undefined,
  frameSize: number,
  scale: number,
): boolean {
  const images: Img[] = [];
  for (const draw of plan) {
    const image = imageFor(draw);
    if (image === undefined) return false;
    images.push(image);
  }
  const size = frameSize * scale;
  target.imageSmoothingEnabled = false;
  target.clearRect(0, 0, size, size);
  plan.forEach((d, i) => {
    target.drawImage(images[i]!, d.sx, d.sy, d.sw, d.sh, 0, 0, d.sw * scale, d.sh * scale);
  });
  return true;
}
