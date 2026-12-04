import { err, ok, type Result } from '@hollowmere/shared';
import { assetUrl, checkAssetUrl, type AssetKind, type AssetUrlContext } from './asset-url';

/**
 * The client's single entry point for fetching images, audio, maps, and fonts (Req 29.10).
 * Every request goes through the `asset-url` allowlist first, uses same-origin fetch mode,
 * and refuses redirects, so no request can reach a third-party origin.
 */

export type FontFaceFactory = (family: string, data: ArrayBuffer, descriptors?: FontFaceDescriptors) => FontFace;

export interface AssetLoaderOptions extends AssetUrlContext {
  /** Fetch implementation; defaults to the global `fetch`. */
  fetch?: typeof fetch;
  /** Creates a FontFace from font bytes; defaults to the global `FontFace` constructor. */
  createFontFace?: FontFaceFactory;
  /** Font set that loaded fonts are added to; defaults to `document.fonts` when available. */
  fontSet?: Pick<FontFaceSet, 'add'>;
}

export interface AssetLoader {
  /** Allowlisted absolute URL for an asset, for loaders (such as Phaser's) that fetch by URL. */
  url(kind: AssetKind, relativePath: string): Result<string>;
  /** Fetches an asset and returns the response; rejects disallowed URLs without any request. */
  fetchAsset(kind: AssetKind, relativePath: string): Promise<Result<Response>>;
  loadImage(relativePath: string): Promise<Result<Blob>>;
  loadAudio(relativePath: string): Promise<Result<ArrayBuffer>>;
  /** Returns the raw Map_File text; parsing with `parseMapFile` is the caller's job. */
  loadMapText(relativePath: string): Promise<Result<string>>;
  /** Loads a bundled font and registers it with the font set. */
  loadFont(family: string, relativePath: string, descriptors?: FontFaceDescriptors): Promise<Result<FontFace>>;
}

export function createAssetLoader(options: AssetLoaderOptions): AssetLoader {
  const ctx: AssetUrlContext = { origin: options.origin, basePath: options.basePath };
  const doFetch = options.fetch ?? ((input, init) => globalThis.fetch(input, init));

  const url = (kind: AssetKind, relativePath: string): Result<string> => assetUrl(kind, relativePath, ctx);

  const fetchAsset = async (kind: AssetKind, relativePath: string): Promise<Result<Response>> => {
    const target = url(kind, relativePath);
    if (!target.ok) return target;
    let response: Response;
    try {
      response = await doFetch(target.value, {
        mode: 'same-origin',
        credentials: 'same-origin',
        redirect: 'error',
      });
    } catch (cause) {
      return err('network', `Could not load ${relativePath}: ${String(cause)}`);
    }
    // Defense in depth: the final URL must also pass the allowlist.
    if (response.url !== '') {
      const finalCheck = checkAssetUrl(response.url, kind, ctx);
      if (!finalCheck.ok) return finalCheck;
    }
    if (!response.ok) {
      return err('http', `Could not load ${relativePath}: HTTP ${response.status}`);
    }
    return ok(response);
  };

  const read = async <T>(
    kind: AssetKind,
    relativePath: string,
    body: (r: Response) => Promise<T>,
  ): Promise<Result<T>> => {
    const response = await fetchAsset(kind, relativePath);
    if (!response.ok) return response;
    try {
      return ok(await body(response.value));
    } catch (cause) {
      return err('body', `Could not read ${relativePath}: ${String(cause)}`);
    }
  };

  return {
    url,
    fetchAsset,
    loadImage: (p) => read('image', p, (r) => r.blob()),
    loadAudio: (p) => read('audio', p, (r) => r.arrayBuffer()),
    loadMapText: (p) => read('map', p, (r) => r.text()),
    async loadFont(family, relativePath, descriptors) {
      const data = await read('font', relativePath, (r) => r.arrayBuffer());
      if (!data.ok) return data;
      const create =
        options.createFontFace ?? ((f: string, d: ArrayBuffer, desc?: FontFaceDescriptors) => new FontFace(f, d, desc));
      try {
        const face = create(family, data.value, descriptors);
        await face.load();
        const fontSet = options.fontSet ?? (typeof document !== 'undefined' ? document.fonts : undefined);
        fontSet?.add(face);
        return ok(face);
      } catch (cause) {
        return err('font', `Could not use font ${family}: ${String(cause)}`);
      }
    },
  };
}
