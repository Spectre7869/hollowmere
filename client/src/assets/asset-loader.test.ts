import { describe, expect, it } from 'vitest';
import { createAssetLoader } from './asset-loader';

const origin = 'https://hollowmere.example';

/** A fetch that records requests and answers from an in-memory file table. */
function recordingFetch(files: Record<string, string>, finalUrl?: (url: string) => string) {
  const requests: { url: string; init: RequestInit | undefined }[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    requests.push({ url, init });
    const body = files[url];
    const response = body === undefined ? new Response('missing', { status: 404 }) : new Response(body);
    Object.defineProperty(response, 'url', { value: finalUrl ? finalUrl(url) : url });
    return response;
  }) as typeof fetch;
  return { fetchImpl, requests };
}

describe('createAssetLoader', () => {
  it('loads a map from the repo assets directory with same-origin, no-redirect fetch', async () => {
    const { fetchImpl, requests } = recordingFetch({ [`${origin}/assets/maps/m.json`]: '{"width":1}' });
    const loader = createAssetLoader({ origin, fetch: fetchImpl });
    expect(await loader.loadMapText('maps/m.json')).toEqual({ ok: true, value: '{"width":1}' });
    expect(requests).toHaveLength(1);
    expect(requests[0]?.init).toMatchObject({ mode: 'same-origin', credentials: 'same-origin', redirect: 'error' });
  });

  it('refuses a disallowed path without making any request', async () => {
    const { fetchImpl, requests } = recordingFetch({});
    const loader = createAssetLoader({ origin, fetch: fetchImpl });
    const result = await loader.loadImage('https://cdn.example.com/sprites.png');
    expect(result.ok).toBe(false);
    expect(requests).toHaveLength(0);
  });

  it('rejects a response whose final URL is on another origin', async () => {
    const { fetchImpl } = recordingFetch({ [`${origin}/assets/sounds/a.wav`]: 'RIFF' }, () => 'https://cdn.example.com/a.wav');
    const loader = createAssetLoader({ origin, fetch: fetchImpl });
    const result = await loader.loadAudio('sounds/a.wav');
    expect(result).toMatchObject({ ok: false, error: { field: 'url' } });
  });

  it('reports HTTP and network failures as errors instead of throwing', async () => {
    const { fetchImpl } = recordingFetch({});
    const loader = createAssetLoader({ origin, fetch: fetchImpl });
    expect(await loader.loadImage('tiles/missing.png')).toMatchObject({ ok: false, error: { field: 'http' } });

    const failing = createAssetLoader({
      origin,
      fetch: (async () => {
        throw new TypeError('offline');
      }) as typeof fetch,
    });
    expect(await failing.loadImage('tiles/floor/wood.png')).toMatchObject({ ok: false, error: { field: 'network' } });
  });

  it('loads bundled fonts only from /fonts/ and registers them', async () => {
    const { fetchImpl, requests } = recordingFetch({ [`${origin}/fonts/gothic.woff2`]: 'font-bytes' });
    const added: unknown[] = [];
    const face = { load: async () => face } as unknown as FontFace;
    const loader = createAssetLoader({
      origin,
      fetch: fetchImpl,
      createFontFace: () => face,
      fontSet: { add: (f: FontFace) => (added.push(f), undefined as unknown as FontFaceSet) },
    });
    expect(await loader.loadFont('Hollowmere Gothic', 'gothic.woff2')).toEqual({ ok: true, value: face });
    expect(requests.map((r) => r.url)).toEqual([`${origin}/fonts/gothic.woff2`]);
    expect(added).toEqual([face]);
  });
});
