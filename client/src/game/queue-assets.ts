import type Phaser from 'phaser';
import type { AssetLoader } from '../assets/asset-loader';
import { bus } from '../bus';

/**
 * Queues images on a Phaser loader through the asset allowlist. A refused path is reported
 * on the bus and not queued, so Phaser never requests a URL outside `assets/`.
 */
export function queueImages(
  load: Phaser.Loader.LoaderPlugin,
  assets: AssetLoader,
  images: Readonly<Record<string, string>>,
): void {
  for (const [key, path] of Object.entries(images)) {
    const url = assets.url('image', path);
    if (url.ok) {
      load.image(key, url.value);
    } else {
      bus.emit('asset:error', { kind: 'image', path, message: url.error.message });
    }
  }
}

/** Queues a horizontal strip of equal frames (frame `i` at x = i·frameWidth) the same way. */
export function queueStrip(
  load: Phaser.Loader.LoaderPlugin,
  assets: AssetLoader,
  key: string,
  strip: { path: string; frameWidth: number; frameHeight: number },
): void {
  const url = assets.url('image', strip.path);
  if (url.ok) {
    load.spritesheet(key, url.value, {
      frameWidth: strip.frameWidth,
      frameHeight: strip.frameHeight,
    });
  } else {
    bus.emit('asset:error', { kind: 'image', path: strip.path, message: url.error.message });
  }
}
