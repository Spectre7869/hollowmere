import { err, ok, type Result } from '@hollowmere/shared';

/**
 * URL allowlist for every image, sound, map, and font the client loads (Req 29.10).
 *
 * The client may load:
 * - images, audio, and maps from the repository `assets/` directory, served at `<base>assets/`;
 * - fonts bundled with the repository, served at `<base>fonts/` (from `client/public/fonts/`).
 *
 * Anything else is rejected: other origins, other schemes, credentials in the URL,
 * query strings or fragments, paths outside the allowed prefix (including `..` tricks
 * and encoded separators), and file extensions that do not match the asset kind.
 * This module is pure so it can be unit-tested without a browser.
 */

export type AssetKind = 'image' | 'audio' | 'map' | 'font';

export interface AssetUrlContext {
  /** Origin of the page, for example `https://hollowmere.example` or `http://localhost:5173`. */
  origin: string;
  /** Base path the client is served under; must start and end with `/`. Defaults to `/`. */
  basePath?: string;
}

/** URL path segment, under the base path, for the repository `assets/` directory. */
export const REPO_ASSETS_SEGMENT = 'assets/';
/** URL path segment, under the base path, for fonts bundled with the repository. */
export const BUNDLED_FONTS_SEGMENT = 'fonts/';

const EXTENSIONS: Readonly<Record<AssetKind, readonly string[]>> = {
  image: ['.png'],
  audio: ['.wav'],
  map: ['.json'],
  font: ['.woff2', '.woff', '.ttf', '.otf'],
};

function prefixFor(kind: AssetKind): string {
  return kind === 'font' ? BUNDLED_FONTS_SEGMENT : REPO_ASSETS_SEGMENT;
}

function normalizeBasePath(basePath: string | undefined): Result<string> {
  const base = basePath ?? '/';
  if (!base.startsWith('/') || !base.endsWith('/')) {
    return err('basePath', 'Base path must start and end with "/".');
  }
  return ok(base);
}

function parseOrigin(origin: string): Result<URL> {
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return err('origin', 'Page origin is not a valid URL.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return err('origin', 'Page origin must use http or https.');
  }
  return ok(parsed);
}

/**
 * Checks that `url` (absolute or relative to the page) is an allowed location for an
 * asset of `kind`. Returns the normalized absolute URL string on success.
 */
export function checkAssetUrl(url: string, kind: AssetKind, ctx: AssetUrlContext): Result<string> {
  const originResult = parseOrigin(ctx.origin);
  if (!originResult.ok) return originResult;
  const baseResult = normalizeBasePath(ctx.basePath);
  if (!baseResult.ok) return baseResult;
  const page = originResult.value;

  if (url.length === 0) return err('url', 'Asset URL is empty.');
  // Backslashes are treated as path separators by URL parsing; reject them outright.
  if (url.includes('\\')) return err('url', 'Asset URL must not contain backslashes.');
  // Protocol-relative URLs ("//host/...") point at another origin.
  if (url.startsWith('//')) return err('url', 'Asset URL must be same-origin.');

  let parsed: URL;
  try {
    parsed = new URL(url, page);
  } catch {
    return err('url', 'Asset URL is not a valid URL.');
  }

  if (parsed.protocol !== page.protocol || parsed.host !== page.host) {
    return err('url', 'Asset URL must be same-origin; third-party origins are not allowed.');
  }
  if (parsed.username !== '' || parsed.password !== '') {
    return err('url', 'Asset URL must not contain credentials.');
  }
  if (parsed.search !== '' || parsed.hash !== '' || url.includes('?') || url.includes('#')) {
    return err('url', 'Asset URL must not contain a query string or fragment.');
  }

  const path = parsed.pathname;
  // Encoded separators or dots could be decoded later by a server into a different path.
  if (/%(2e|2f|5c)/i.test(path)) {
    return err('url', 'Asset URL must not contain encoded dots or separators.');
  }

  const prefix = baseResult.value + prefixFor(kind);
  if (!path.startsWith(prefix) || path.length === prefix.length) {
    const where = kind === 'font' ? 'bundled fonts' : 'the repository assets directory';
    return err('url', `A ${kind} must be loaded from ${where} (${prefix}).`);
  }

  const lower = path.toLowerCase();
  if (!EXTENSIONS[kind].some((ext) => lower.endsWith(ext))) {
    return err('url', `A ${kind} must have one of these extensions: ${EXTENSIONS[kind].join(', ')}.`);
  }

  return ok(parsed.href);
}

/**
 * Builds and checks the URL for an asset given its path relative to the allowed directory,
 * for example `assetUrl('image', 'tiles/floor/wood.png', ctx)` or
 * `assetUrl('font', 'gothic.woff2', ctx)`.
 */
export function assetUrl(kind: AssetKind, relativePath: string, ctx: AssetUrlContext): Result<string> {
  if (relativePath.length === 0) return err('path', 'Asset path is empty.');
  if (relativePath.startsWith('/') || /^[a-z][a-z0-9+.-]*:/i.test(relativePath)) {
    return err('path', 'Asset path must be relative to its asset directory.');
  }
  const segments = relativePath.split('/');
  if (segments.some((s) => s === '' || s === '.' || s === '..')) {
    return err('path', 'Asset path must not contain empty, "." or ".." segments.');
  }
  const baseResult = normalizeBasePath(ctx.basePath);
  if (!baseResult.ok) return baseResult;
  return checkAssetUrl(baseResult.value + prefixFor(kind) + relativePath, kind, ctx);
}
