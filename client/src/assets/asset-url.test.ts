import { describe, expect, it } from 'vitest';
import { assetUrl, checkAssetUrl, type AssetUrlContext } from './asset-url';

const ctx: AssetUrlContext = { origin: 'https://hollowmere.example' };

describe('checkAssetUrl', () => {
  it('accepts same-origin repo assets for images, audio, and maps', () => {
    expect(checkAssetUrl('/assets/tiles/floor/wood.png', 'image', ctx)).toEqual({
      ok: true,
      value: 'https://hollowmere.example/assets/tiles/floor/wood.png',
    });
    expect(checkAssetUrl('https://hollowmere.example/assets/sounds/creak.wav', 'audio', ctx).ok).toBe(true);
    expect(checkAssetUrl('/assets/maps/hollowmere-office.json', 'map', ctx).ok).toBe(true);
  });

  it('accepts bundled fonts only under /fonts/', () => {
    expect(checkAssetUrl('/fonts/gothic.woff2', 'font', ctx).ok).toBe(true);
    expect(checkAssetUrl('/assets/gothic.woff2', 'font', ctx).ok).toBe(false);
    expect(checkAssetUrl('/fonts/wood.png', 'image', ctx).ok).toBe(false);
  });

  it.each([
    'https://fonts.googleapis.com/css2?family=Creepster',
    'https://cdn.example.com/assets/tiles/floor/wood.png',
    '//cdn.example.com/assets/tiles/floor/wood.png',
    'http://hollowmere.example/assets/tiles/floor/wood.png',
    'https://hollowmere.example:8443/assets/tiles/floor/wood.png',
    'https://user:pw@hollowmere.example/assets/tiles/floor/wood.png',
    'data:image/png;base64,AAAA',
    'blob:https://hollowmere.example/123',
  ])('rejects a third-party or non-same-origin URL: %s', (url) => {
    const result = checkAssetUrl(url, 'image', ctx);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.field).toBe('url');
  });

  it.each([
    '/assets/../secret.png',
    '/assets/%2e%2e/secret.png',
    '/assets/tiles%2fwood.png',
    '/assets\\tiles\\wood.png',
    '/assets/',
    '/assets/tiles/floor/wood.png?v=1',
    '/assets/tiles/floor/wood.png#x',
    '/other/wood.png',
    '/assets/tiles/floor/wood.svg',
    '',
  ])('rejects a path outside the allowed directory or with the wrong form: %s', (url) => {
    expect(checkAssetUrl(url, 'image', ctx).ok).toBe(false);
  });

  it('honors a non-root base path', () => {
    const based = { ...ctx, basePath: '/play/' };
    expect(checkAssetUrl('/play/assets/ui/parchment.png', 'image', based).ok).toBe(true);
    expect(checkAssetUrl('/assets/ui/parchment.png', 'image', based).ok).toBe(false);
  });

  it('reports invalid context fields', () => {
    expect(checkAssetUrl('/assets/a.png', 'image', { origin: 'not a url' })).toMatchObject({
      ok: false,
      error: { field: 'origin' },
    });
    expect(checkAssetUrl('/assets/a.png', 'image', { ...ctx, basePath: 'play' })).toMatchObject({
      ok: false,
      error: { field: 'basePath' },
    });
  });
});

describe('assetUrl', () => {
  it('builds allowlisted URLs from relative paths', () => {
    expect(assetUrl('image', 'icons/chat.png', ctx)).toEqual({
      ok: true,
      value: 'https://hollowmere.example/assets/icons/chat.png',
    });
    expect(assetUrl('font', 'body.woff2', { ...ctx, basePath: '/play/' })).toEqual({
      ok: true,
      value: 'https://hollowmere.example/play/fonts/body.woff2',
    });
  });

  it.each(['', '/icons/chat.png', 'https://cdn.example.com/a.png', '../secret.png', 'icons/./chat.png', 'icons//chat.png'])(
    'rejects a non-relative or escaping path: %s',
    (p) => {
      const result = assetUrl('image', p, ctx);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.field).toBe('path');
    },
  );
});
