/**
 * Build-time validation of the client's deployment URLs (Req 34.9) and the Content Security
 * Policy derived from them. Pure: no file, network, or process access, so it is unit-tested
 * directly and the Vite config only feeds it the loaded environment.
 *
 * - `VITE_LIVEKIT_URL` (required): the LiveKit signal URL, `wss://` (or `https://`, which the
 *   LiveKit SDK upgrades to wss).
 * - `VITE_WORLD_SERVER_URL` (optional): an `https://` origin for the World_Server when it is
 *   on another origin. The API is then `<origin>/api/...` and Colyseus is served at the
 *   origin's root. Unset means same-origin: the CDN routes `/api/*` and `/colyseus/*` to the
 *   server, which is the recommended setup (first-party SameSite=Lax session cookie).
 *
 * Validation returns the `Result` shape instead of throwing. This file cannot import
 * `@hollowmere/shared` (the Vite config runs in Node before any TypeScript transform of
 * workspace packages), so the shape is declared locally.
 */

export type EnvResult<T> =
  { ok: true; value: T } | { ok: false; error: { field: string; message: string } };

export type ClientEnv = Readonly<Record<string, string | undefined>>;

export interface ClientDeployConfig {
  /** The World_Server's https origin, or null for same-origin routing through the CDN. */
  worldServerOrigin: string | null;
  /** The LiveKit signal URL as configured (trimmed). */
  liveKitUrl: string;
  /** Extra `connect-src` sources beyond `'self'`, in a fixed order. */
  connectSources: string[];
}

const fail = (field: string, message: string): EnvResult<never> => ({
  ok: false,
  error: { field, message },
});

const SEE_DOCS = 'See deploy/README.md (Client).';

function parseUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

/** The https and wss sources for a host, so both HTTP checks and WebSockets are allowed. */
function httpAndWs(url: URL): string[] {
  return [`https://${url.host}`, `wss://${url.host}`];
}

/** Validates the production build environment. Messages name the variable and the rule. */
export function validateClientDeployEnv(env: ClientEnv): EnvResult<ClientDeployConfig> {
  const liveKitRaw = env['VITE_LIVEKIT_URL']?.trim() ?? '';
  if (liveKitRaw === '') {
    return fail(
      'VITE_LIVEKIT_URL',
      `VITE_LIVEKIT_URL is required for a production build (the LiveKit signal URL, e.g. wss://livekit.example.com). ${SEE_DOCS}`,
    );
  }
  const liveKit = parseUrl(liveKitRaw);
  if (
    liveKit === null ||
    (liveKit.protocol !== 'wss:' && liveKit.protocol !== 'https:') ||
    liveKit.username !== '' ||
    liveKit.password !== '' ||
    liveKit.search !== '' ||
    liveKit.hash !== ''
  ) {
    return fail(
      'VITE_LIVEKIT_URL',
      `VITE_LIVEKIT_URL must be a wss:// or https:// URL with no credentials, query, or fragment. ${SEE_DOCS}`,
    );
  }

  const serverRaw = env['VITE_WORLD_SERVER_URL']?.trim() ?? '';
  let worldServerOrigin: string | null = null;
  const connectSources = httpAndWs(liveKit);
  if (serverRaw !== '') {
    const server = parseUrl(serverRaw);
    // Only an origin is accepted: the server serves `/api` and Colyseus from its root.
    if (
      server === null ||
      server.protocol !== 'https:' ||
      server.origin !== serverRaw.replace(/\/$/, '')
    ) {
      return fail(
        'VITE_WORLD_SERVER_URL',
        `VITE_WORLD_SERVER_URL must be an https:// origin with no path (e.g. https://api.example.com), or unset for same-origin routing. ${SEE_DOCS}`,
      );
    }
    worldServerOrigin = server.origin;
    for (const source of httpAndWs(server)) {
      if (!connectSources.includes(source)) connectSources.push(source);
    }
  }

  return { ok: true, value: { worldServerOrigin, liveKitUrl: liveKitRaw, connectSources } };
}

/**
 * The Content Security Policy for the built client. Everything loads from this origin:
 * scripts, styles, and fonts from Vite's `_app/` and `/fonts/`, images and sounds from
 * `/assets/` (Req 29.10). `data:` and `blob:` images cover Phaser's built-in and generated
 * textures; `blob:` media is kept from the original `index.html` policy. Web Audio, the
 * Colyseus decoder (which falls back when `new Function` is blocked), and LiveKit need no
 * `unsafe-eval`, workers, or third-party sources. `connect-src` adds only the LiveKit and
 * cross-origin World_Server hosts; `'self'` covers same-origin `/api` and the `/colyseus`
 * WebSocket. `frame-src https:` lets the Link_Panel frame https bookshelf pages (never http
 * or other schemes); `child-src` is not needed since workers use `worker-src`.
 * `frame-ancestors` is only honored in a header, so the `<meta>` form omits it.
 */
export function contentSecurityPolicy(config: ClientDeployConfig, form: 'header' | 'meta'): string {
  const directives = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    // Phaser's iOS viewport-height probe sets a `style` attribute on a temporary div.
    // Attributes only: no inline <style> elements and no inline script.
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "media-src 'self' blob:",
    // The Link_Panel frames Cursed_Bookshelf pages, which may be on any https site (Req 24).
    'frame-src https:',
    `connect-src ${["'self'", ...config.connectSources].join(' ')}`,
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ];
  if (form === 'header') directives.push("frame-ancestors 'none'");
  return directives.join('; ');
}

/** The error message a failed validation turns into when the build stops. */
export function buildFailureMessage(error: { field: string; message: string }): string {
  return `Hollowmere client production build stopped: ${error.message}`;
}
