/**
 * Test helpers: the real generated part catalog and an image cache that never loads, for
 * tests that render Avatar screens without a browser.
 */
import catalogText from '../../../assets/characters/part-catalog.json?raw';
import { err } from '@hollowmere/shared';
import type { AvatarAssets, AvatarImage } from './avatar-assets';
import { parseAvatarRenderCatalog, type AvatarRenderCatalog } from './avatar-catalog';
import { AvatarImageCache } from './avatar-images';

export function realCatalog(): AvatarRenderCatalog {
  const parsed = parseAvatarRenderCatalog(JSON.parse(catalogText));
  if (!parsed.ok) throw new Error(parsed.error.message);
  return parsed.value;
}

export function offlineAvatarAssets(): AvatarAssets {
  return {
    catalog: realCatalog(),
    images: new AvatarImageCache<AvatarImage>({
      load: async (path) => err('test', `no images in tests (${path})`),
      decode: () => Promise.reject(new Error('no decoding in tests')),
      tint: () => null,
    }),
  };
}
