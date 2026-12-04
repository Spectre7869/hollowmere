/**
 * Drawing of spawn and despawn effects. The timing and play-or-skip rules live in the
 * pure `avatar-effects.ts`; this file only turns an `EffectFrame` into pixels.
 *
 * `createSpriteEffectView` plays the generated `effects/rise-from-grave.png`,
 * `effects/fade-in.png`, and `effects/dissolve-into-mist.png` strips (8 frames of 32×32,
 * frame `min(7, floor(progress · 8))`) over the Avatar's Tile, on top of the placeholder
 * motion (rise, fade, drift). The placeholder alone is the fallback when no strip is loaded.
 */
import type Phaser from 'phaser';
import { TILE_SIZE } from '@hollowmere/shared';
import type { EffectSheetInfo } from '../avatar/avatar-catalog';
import type { AvatarEffect, EffectFrame } from './avatar-effects';
import { effectStripFrame } from './avatar-sprites';

export interface AvatarEffectView {
  /** Draws `frame` on the Avatar whose 32×32 frame has its top-left at (`x`, `y`). */
  update(frame: EffectFrame, x: number, y: number): void;
  /** Restores the Avatar's normal drawing and frees every object the effect created. */
  destroy(): void;
}

export type AvatarEffectViewFactory = (
  scene: Phaser.Scene,
  avatar: Phaser.GameObjects.Container,
  effect: AvatarEffect,
) => AvatarEffectView;

/** How far above the ground line the rise crop mask reaches, in Map pixels. */
const MASK_HEIGHT = TILE_SIZE * 3;

/**
 * Placeholder effects built from tweens of the Avatar itself: rise-from-grave slides the
 * Avatar up out of the ground, cropped at the Tile's bottom edge; fade-in ramps its alpha;
 * dissolve-into-mist fades it out while it drifts up.
 */
export const createPlaceholderEffectView: AvatarEffectViewFactory = (scene, avatar, effect) => {
  let shape: Phaser.GameObjects.Graphics | null = null;
  if (effect === 'rise-from-grave') {
    shape = scene.make.graphics({}, false);
    avatar.setMask(shape.createGeometryMask());
  }
  return {
    update(frame, x, y) {
      avatar.setPosition(x, y + frame.offsetY);
      avatar.setAlpha(frame.alpha);
      if (shape !== null) {
        // Everything above the ground line stays visible; nothing is cropped once it is null.
        const bottom = y + (frame.cropBottom ?? MASK_HEIGHT);
        shape.clear();
        shape.fillStyle(0xffffff, 1);
        shape.fillRect(x - TILE_SIZE, bottom - MASK_HEIGHT, TILE_SIZE * 3, MASK_HEIGHT);
      }
    },
    destroy() {
      if (shape !== null) {
        avatar.clearMask(true);
        shape.destroy();
        shape = null;
      }
      avatar.setAlpha(1);
    },
  };
};

/** Supplies loaded effect strips to `createSpriteEffectView`. */
export interface EffectStrips {
  /** The catalog entry of an effect strip, or undefined when the catalog has none. */
  info(effect: AvatarEffect): EffectSheetInfo | undefined;
  /** The texture key of the strip, or null until its image has loaded. */
  texture(info: EffectSheetInfo): string | null;
}

/**
 * Plays the effect's sprite strip at the Avatar's Tile, above every Avatar and below the
 * above-avatar layer, together with the placeholder motion of the Avatar itself. The strip
 * stays at the Tile (it is not cropped or faded with the Avatar), so the grave dirt and the
 * mist read as part of the place the Avatar rises from or dissolves at.
 */
export function createSpriteEffectView(
  strips: EffectStrips,
  depth: number,
): AvatarEffectViewFactory {
  return (scene, avatar, effect) => {
    const motion = createPlaceholderEffectView(scene, avatar, effect);
    const info = strips.info(effect);
    let overlay: Phaser.GameObjects.Image | null = null;
    return {
      update(frame, x, y) {
        motion.update(frame, x, y);
        if (info === undefined) return;
        if (overlay === null) {
          const key = strips.texture(info);
          if (key === null) return;
          overlay = scene.add.image(x, y, key, 0).setOrigin(0, 0).setDepth(depth);
        }
        overlay.setPosition(x, y);
        overlay.setFrame(effectStripFrame(frame.progress, info.frames));
      },
      destroy() {
        motion.destroy();
        overlay?.destroy();
        overlay = null;
      },
    };
  };
}
