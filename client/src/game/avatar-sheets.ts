/**
 * Phaser textures for layered Avatars. Each look is composed once, from the cached (and
 * tinted) layer images of the Avatar_Customizer's image cache, into one canvas texture with
 * a named frame per direction × animation frame (see `avatar-sprites.ts`). Aura and effect
 * strips become one canvas texture each, with frames `0..n-1`. Textures are shared by every
 * Avatar with the same look and live as long as the scene's texture manager.
 */
import type Phaser from 'phaser';
import type { AvatarConfig } from '@hollowmere/shared';
import type { AvatarAssets, AvatarImage } from '../avatar/avatar-assets';
import { drawLayerPlan } from '../avatar/avatar-render';
import {
  offsetTarget,
  sheetFramePlan,
  sheetImagePaths,
  sheetKey,
  sheetLayout,
  stripKey,
} from './avatar-sprites';

export interface StripSpec {
  path: string;
  frameWidth: number;
  frameHeight: number;
  frames: number;
}

export class AvatarSheets {
  /** Texture keys whose images were already requested. */
  private readonly requested = new Set<string>();

  constructor(
    private readonly textures: Phaser.Textures.TextureManager,
    readonly avatar: AvatarAssets,
  ) {}

  /** Starts loading what `config`'s look sheet needs; safe to call often. */
  request(config: AvatarConfig): void {
    const key = sheetKey(config);
    if (this.requested.has(key)) return;
    this.requested.add(key);
    void this.avatar.images.preload(sheetImagePaths(this.avatar.catalog, config));
  }

  /** The texture key of `config`'s look sheet, composing it now if every image is loaded. */
  sheet(config: AvatarConfig): string | null {
    const key = sheetKey(config);
    if (this.textures.exists(key)) return key;
    this.request(config);
    const { catalog, images } = this.avatar;
    const layout = sheetLayout(catalog);
    const plans = layout.frames.map((frame) => ({
      frame,
      plan: sheetFramePlan(catalog, config, frame),
    }));
    // Wait until every layer is loaded, so a half-built look never shows.
    for (const { plan } of plans) {
      for (const draw of plan) if (images.get(draw.path, draw.tint) === undefined) return null;
    }
    const canvas = document.createElement('canvas');
    canvas.width = layout.width;
    canvas.height = layout.height;
    const ctx = canvas.getContext('2d');
    if (ctx === null) return null;
    for (const { frame, plan } of plans) {
      drawLayerPlan<AvatarImage>(
        offsetTarget<AvatarImage>(ctx, frame.x, frame.y),
        plan,
        (d) => images.get(d.path, d.tint),
        catalog.frameSize,
        1,
      );
    }
    const texture = this.textures.addCanvas(key, canvas);
    if (texture === null) return null;
    const size = catalog.frameSize;
    for (const frame of layout.frames) texture.add(frame.name, 0, frame.x, frame.y, size, size);
    return key;
  }

  /** The texture key of a horizontal strip (Aura or effect), or null until its image loads. */
  strip(spec: StripSpec): string | null {
    const key = stripKey(spec.path);
    if (this.textures.exists(key)) return key;
    const { images } = this.avatar;
    if (!this.requested.has(key)) {
      this.requested.add(key);
      void images.preload([spec.path]);
    }
    const image = images.get(spec.path);
    if (image === undefined) return null;
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext('2d');
    if (ctx === null) return null;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(image, 0, 0);
    const texture = this.textures.addCanvas(key, canvas);
    if (texture === null) return null;
    for (let i = 0; i < spec.frames; i++) {
      texture.add(i, 0, i * spec.frameWidth, 0, spec.frameWidth, spec.frameHeight);
    }
    return key;
  }
}
