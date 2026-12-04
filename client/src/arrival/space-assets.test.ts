import { describe, expect, it } from 'vitest';
import officeMap from '../../../assets/maps/hollowmere-office.json?raw';
import tileIndex from '../../../assets/maps/tile-index.json?raw';
import { createAssetLoader } from '../assets/asset-loader';
import { loadSpaceAssets } from './space-assets';

const ORIGIN = 'http://localhost:5173';
const MAPS: Record<string, string> = {
  'maps/hollowmere-office.json': officeMap,
  'maps/tile-index.json': tileIndex,
};

/**
 * Serves the real office Map_File and tile index; images get a stand-in body (only
 * whether each request succeeds matters here). `failPath` answers HTTP 500.
 */
function loaderFor(failPath?: string) {
  const requested: string[] = [];
  const doFetch: typeof fetch = async (input) => {
    const path = new URL(String(input)).pathname.replace(/^\/assets\//, '');
    requested.push(path);
    if (path === failPath) return new Response('', { status: 500 });
    return new Response(MAPS[path] ?? 'png');
  };
  return { loader: createAssetLoader({ origin: ORIGIN, fetch: doFetch }), requested };
}

describe('loadSpaceAssets', () => {
  it('loads the office map, the tile index, and every tile image', async () => {
    const { loader, requested } = loaderFor();
    const result = await loadSpaceAssets(loader);
    expect(result.ok).toBe(true);
    expect(requested).toContain('maps/hollowmere-office.json');
    expect(requested).toContain('maps/tile-index.json');
    expect(requested.filter((p) => p.endsWith('.png')).length).toBeGreaterThan(10);
  });

  it('fails when the Map_File fails', async () => {
    const { loader } = loaderFor('maps/hollowmere-office.json');
    expect((await loadSpaceAssets(loader)).ok).toBe(false);
  });

  it('fails when one tile image fails', async () => {
    const { loader } = loaderFor('tiles/floor/wood.png');
    const result = await loadSpaceAssets(loader);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.message).toContain('tiles/floor/wood.png');
  });
});
