/**
 * Where the client reaches the World_Server, from the build-time `VITE_WORLD_SERVER_URL`.
 *
 * Unset (the default and recommended setup) means same-origin: the API is `/api/...` and
 * Colyseus is under `/colyseus` on the page's own origin, routed to the server by the Vite
 * proxy in dev and by the CDN in production, so the `hollowmere_session` cookie is
 * first-party. Set, it is the server's https origin (validated at build time by
 * `client/vite/production-env.ts`): the API is `<origin>/api/...` and Colyseus is served at
 * the origin's root, as the server serves it natively.
 */

/** Same-origin path prefix of the World_Server's matchmaking and room endpoints. */
export const COLYSEUS_PATH = '/colyseus';

export interface ServerEndpoints {
  /** Prefix for API paths: '' for same-origin, otherwise the server origin. */
  apiBase: string;
  /** The Colyseus SDK endpoint. */
  colyseusEndpoint: string;
}

/** The endpoints for a configured server URL (trailing slashes ignored). */
export function serverEndpoints(raw: string | undefined): ServerEndpoints {
  const base = (raw ?? '').trim().replace(/\/+$/, '');
  if (base === '') return { apiBase: '', colyseusEndpoint: COLYSEUS_PATH };
  return { apiBase: base, colyseusEndpoint: base };
}

const configured = serverEndpoints(import.meta.env.VITE_WORLD_SERVER_URL);

/** The full URL of an API path such as `/api/me` for this build. */
export function apiUrl(path: string): string {
  return `${configured.apiBase}${path}`;
}

/** The Colyseus SDK endpoint for this build. */
export function colyseusEndpoint(): string {
  return configured.colyseusEndpoint;
}
