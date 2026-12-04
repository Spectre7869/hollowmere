import { describe, expect, it } from 'vitest';
import { err, ok } from '@hollowmere/shared';
import { AvatarImageCache } from './avatar-images';

function setup() {
  const requested: string[] = [];
  const errors: string[] = [];
  let tints = 0;
  const cache = new AvatarImageCache<string>({
    load: async (path) => {
      requested.push(path);
      return path.includes('missing') ? err('http', 'HTTP 404') : ok(new Blob([path]));
    },
    decode: async (blob) => `img:${await blob.text()}`,
    tint: (image, tintId) => {
      tints++;
      return tintId === 'chrome' ? null : `${image}+${tintId}`;
    },
    onError: (path) => errors.push(path),
  });
  return { cache, requested, errors, tintCount: () => tints };
}

describe('AvatarImageCache', () => {
  it('loads each path once and notifies listeners', async () => {
    const { cache, requested } = setup();
    let loads = 0;
    cache.subscribe(() => loads++);
    await Promise.all([cache.preload(['a.png', 'b.png']), cache.preload(['a.png'])]);
    await cache.preload(['a.png']);
    expect(requested).toEqual(['a.png', 'b.png']);
    expect(loads).toBe(2);
    expect(cache.get('a.png')).toBe('img:a.png');
  });

  it('caches tinted variants and falls back to the base image when no swap applies', async () => {
    const { cache, tintCount } = setup();
    expect(cache.get('a.png', 'magenta')).toBeUndefined();
    await cache.preload(['a.png']);
    expect(cache.get('a.png', 'magenta')).toBe('img:a.png+magenta');
    expect(cache.get('a.png', 'magenta')).toBe('img:a.png+magenta');
    expect(cache.get('a.png', 'chrome')).toBe('img:a.png');
    expect(tintCount()).toBe(2);
  });

  it('reports a failed image once and does not request it again', async () => {
    const { cache, requested, errors } = setup();
    await cache.preload(['missing.png']);
    await cache.preload(['missing.png']);
    expect(errors).toEqual(['missing.png']);
    expect(requested).toEqual(['missing.png']);
    expect(cache.get('missing.png')).toBeUndefined();
  });
});
