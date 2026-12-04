/**
 * Browser wiring for Avatar art: loads the part catalog and builds the image cache that
 * decodes with `createImageBitmap` and tints on a canvas. Every request goes through the
 * allowlisted AssetLoader.
 */
import { err, ok, type Result } from '@hollowmere/shared';
import type { AssetLoader } from '../assets/asset-loader';
import { bus } from '../bus';
import {
  parseAvatarRenderCatalog,
  PART_CATALOG_PATH,
  type AvatarRenderCatalog,
} from './avatar-catalog';
import { AvatarImageCache } from './avatar-images';
import { applyTintSwap, tintSwapFor } from './avatar-render';

export type AvatarImage = ImageBitmap | HTMLCanvasElement;

export interface AvatarAssets {
  catalog: AvatarRenderCatalog;
  images: AvatarImageCache<AvatarImage>;
}

/** Loads and validates the generated part catalog. */
export async function loadAvatarCatalog(assets: AssetLoader): Promise<Result<AvatarRenderCatalog>> {
  const text = await assets.loadMapText(PART_CATALOG_PATH);
  if (!text.ok) return text;
  let json: unknown;
  try {
    json = JSON.parse(text.value);
  } catch {
    return err('catalog', `${PART_CATALOG_PATH} is not valid JSON`);
  }
  return parseAvatarRenderCatalog(json);
}

function tintOnCanvas(
  catalog: AvatarRenderCatalog,
  image: AvatarImage,
  tintId: string,
): AvatarImage | null {
  const swap = tintSwapFor(catalog, tintId);
  if (swap === null) return null;
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (ctx === null) return null;
  ctx.drawImage(image, 0, 0);
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
  applyTintSwap(data.data, swap);
  ctx.putImageData(data, 0, 0);
  return canvas;
}

export function createBrowserAvatarImages(
  assets: AssetLoader,
  catalog: AvatarRenderCatalog,
): AvatarImageCache<AvatarImage> {
  return new AvatarImageCache<AvatarImage>({
    load: (path) => assets.loadImage(path),
    decode: (blob) => createImageBitmap(blob),
    tint: (image, tintId) => tintOnCanvas(catalog, image, tintId),
    onError: (path, message) => bus.emit('asset:error', { kind: 'image', path, message }),
  });
}

/**
 * Loads the Avatar assets once for the arrival loader. A failed load can be retried; a
 * successful one is kept, so `current` is set whenever the Avatar_Customizer is reachable.
 */
export class AvatarAssetsLoader {
  current: AvatarAssets | null = null;
  private inflight: Promise<Result<AvatarAssets>> | null = null;

  constructor(private readonly assets: AssetLoader) {}

  load(): Promise<Result<AvatarAssets>> {
    if (this.current !== null) return Promise.resolve(ok(this.current));
    if (this.inflight !== null) return this.inflight;
    const job = loadAvatarCatalog(this.assets).then((catalog) => {
      this.inflight = null;
      if (!catalog.ok) return catalog;
      this.current = {
        catalog: catalog.value,
        images: createBrowserAvatarImages(this.assets, catalog.value),
      };
      return ok(this.current);
    });
    this.inflight = job;
    return job;
  }
}
