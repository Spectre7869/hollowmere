/**
 * Pure rules for drawing layered Avatars in the World (Req 3.5, 12.7): which look a
 * Presence shows, how one look is packed into a single sprite sheet, and which sheet frame
 * and Aura frame to show. No Phaser here; `avatar-sheets.ts` turns these into textures.
 *
 * Each distinct look (body, outfit, head, accessory, tint) is composed once into one sheet:
 * one row per direction, the idle frames then the walk frames along each row. The Aura is
 * not baked in, because it animates at its own rate; it is drawn from its own strip under
 * or over the sheet, as the catalog's `layer` says. Avatars with the same look share a sheet.
 */
import {
  deserializeAvatar,
  type AvatarConfig,
  type AvatarPart,
  type CardinalDirection,
} from '@hollowmere/shared';
import {
  DIRECTIONS,
  type AnimationName,
  type AuraInfo,
  type AvatarRenderCatalog,
  type Direction,
} from '../avatar/avatar-catalog';
import {
  buildLayerPlan,
  loopFrameAt,
  type DrawTarget,
  type LayerDraw,
} from '../avatar/avatar-render';

/** The layers baked into a look sheet; the Aura is drawn separately. */
export const SHEET_LAYERS: readonly AvatarPart[] = ['body', 'outfit', 'head', 'accessory'];

const DIRECTION_OF: Readonly<Record<CardinalDirection, Direction>> = {
  north: 'up',
  south: 'down',
  west: 'left',
  east: 'right',
};

/** The sprite direction for a Presence or Movement_Controller facing. */
export function spriteDirection(facing: CardinalDirection): Direction {
  return DIRECTION_OF[facing];
}

/** The first option of every part: the look of a User who has not saved one yet. */
export function defaultAvatarConfig(catalog: AvatarRenderCatalog): AvatarConfig {
  const { parts } = catalog;
  return {
    body: parts.bodies[0]!,
    outfit: parts.outfits[0]!,
    head: parts.headwear[0]!,
    accessory: parts.accessories[0]!,
    tint: parts.tints[0]!,
    aura: parts.auras[0]!,
  };
}

/**
 * The look a Presence's `avatarConfig` (the `serializeAvatar` JSON) shows. An empty or
 * invalid value, which the World_Server never broadcasts for a saved look, shows the
 * default look rather than nothing.
 */
export function lookFromPresence(serialized: string, catalog: AvatarRenderCatalog): AvatarConfig {
  const parsed = deserializeAvatar(serialized, catalog.parts);
  return parsed.ok ? parsed.value : defaultAvatarConfig(catalog);
}

/** Texture key of the sheet for `config`'s look; the Aura is not part of it. */
export function sheetKey(config: AvatarConfig): string {
  return `avatar-sheet:${config.body}|${config.outfit}|${config.head}|${config.accessory}|${config.tint}`;
}

/** Texture key of an Aura or effect strip. */
export function stripKey(path: string): string {
  return `avatar-strip:${path}`;
}

/** Frame name inside a look sheet. */
export function sheetFrameName(
  direction: Direction,
  animation: AnimationName,
  frame: number,
): string {
  return `${direction}-${animation}-${frame}`;
}

export interface SheetFrame {
  name: string;
  direction: Direction;
  animation: AnimationName;
  frame: number;
  /** Top-left of the frame in the sheet, in pixels. */
  x: number;
  y: number;
}

export interface SheetLayout {
  width: number;
  height: number;
  frames: readonly SheetFrame[];
}

/** Where every direction × animation frame sits in a look sheet. */
export function sheetLayout(catalog: AvatarRenderCatalog): SheetLayout {
  const size = catalog.frameSize;
  const { idle, walk } = catalog.animations;
  const frames: SheetFrame[] = [];
  DIRECTIONS.forEach((direction, row) => {
    const add = (animation: AnimationName, count: number, offset: number): void => {
      for (let frame = 0; frame < count; frame++) {
        frames.push({
          name: sheetFrameName(direction, animation, frame),
          direction,
          animation,
          frame,
          x: (offset + frame) * size,
          y: row * size,
        });
      }
    };
    add('idle', idle.frames, 0);
    add('walk', walk.frames, idle.frames);
  });
  return {
    width: (idle.frames + walk.frames) * size,
    height: DIRECTIONS.length * size,
    frames,
  };
}

/** The layer draws of one sheet frame (body, outfit, accessory, headwear; no Aura). */
export function sheetFramePlan(
  catalog: AvatarRenderCatalog,
  config: AvatarConfig,
  frame: Pick<SheetFrame, 'direction' | 'animation' | 'frame'>,
): LayerDraw[] {
  return buildLayerPlan(config, catalog, { ...frame, auraFrame: 0 }, SHEET_LAYERS);
}

/** Every image a look sheet needs. */
export function sheetImagePaths(catalog: AvatarRenderCatalog, config: AvatarConfig): string[] {
  const paths = new Set<string>();
  for (const frame of sheetLayout(catalog).frames) {
    for (const draw of sheetFramePlan(catalog, config, frame)) paths.add(draw.path);
  }
  return [...paths];
}

/** The catalog entry of `config`'s Aura, or null when it draws nothing. */
export function auraFor(catalog: AvatarRenderCatalog, config: AvatarConfig): AuraInfo | null {
  return catalog.auras.find((a) => a.id === config.aura) ?? null;
}

/** The body/part animation frame `elapsedMs` after `animation` started. */
export function animationFrame(
  catalog: AvatarRenderCatalog,
  animation: AnimationName,
  elapsedMs: number,
): number {
  const info = catalog.animations[animation];
  return loopFrameAt(elapsedMs, info.frames, info.fps);
}

/** The frame of a one-shot effect strip at `progress` (0–1): `min(frames − 1, ⌊progress · frames⌋)`. */
export function effectStripFrame(progress: number, frames: number): number {
  if (frames <= 1 || !Number.isFinite(progress) || progress <= 0) return 0;
  return Math.min(frames - 1, Math.floor(progress * frames));
}

/**
 * A draw target that shifts every draw by (`ox`, `oy`), so `drawLayerPlan`, which draws at
 * the origin, can fill one cell of a sheet canvas.
 */
export function offsetTarget<Img>(
  target: DrawTarget<Img>,
  ox: number,
  oy: number,
): DrawTarget<Img> {
  return {
    get imageSmoothingEnabled() {
      return target.imageSmoothingEnabled;
    },
    set imageSmoothingEnabled(value: boolean) {
      target.imageSmoothingEnabled = value;
    },
    clearRect: (x, y, w, h) => target.clearRect(ox + x, oy + y, w, h),
    drawImage: (image, sx, sy, sw, sh, dx, dy, dw, dh) =>
      target.drawImage(image, sx, sy, sw, sh, ox + dx, oy + dy, dw, dh),
  };
}
