/**
 * Invite_Link parsing and the Session_Service join call (Req 1.2, 1.3, 1.4, 1.7, 1.9).
 *
 * The invite route is `/s/{spaceId}`. The client posts to `POST /api/join/:spaceId` on its
 * own origin (Vite proxies `/api` to the server in dev, the CDN in production), so the
 * `hollowmere_session` cookie is first-party and the browser's `Origin` header names an
 * allowed origin. A build with `VITE_WORLD_SERVER_URL` posts to that origin instead.
 */
import { apiUrl } from '../net/server-url';

/** The joined User as the Session_Service returns it. */
export interface JoinedUser {
  id: string;
  displayName: string | null;
  avatarConfig: unknown;
}

/** A successful `POST /api/join/:spaceId` response body. */
export interface JoinedSession {
  spaceId: string;
  spaceName: string;
  role: string;
  reused: boolean;
  user: JoinedUser;
}

/** Why a join was refused, in the terms of the screen the visitor sees. */
export type JoinRejection = 'not-found' | 'access-denied' | 'join-failed';

export type JoinOutcome =
  { kind: 'joined'; session: JoinedSession } | { kind: 'rejected'; reason: JoinRejection };

const INVITE_PATH = /^\/s\/([^/]+)\/?$/;

/**
 * The Space id in an Invite_Link path (`/s/{spaceId}`), or null when the path is not an
 * Invite_Link. The id is returned decoded; the server validates its format.
 */
export function spaceIdFromPath(pathname: string): string | null {
  const match = INVITE_PATH.exec(pathname);
  if (match === null) return null;
  let id: string;
  try {
    id = decodeURIComponent(match[1] ?? '');
  } catch {
    return null;
  }
  return id.length > 0 && !id.includes('/') ? id : null;
}

/** Same-origin path of the join endpoint for `spaceId`. */
export function joinPath(spaceId: string): string {
  return `/api/join/${encodeURIComponent(spaceId)}`;
}

const isString = (v: unknown): v is string => typeof v === 'string';

/** Checks the shape of a 200 join body; anything else counts as a failed join. */
export function parseJoinedSession(body: unknown): JoinedSession | null {
  if (typeof body !== 'object' || body === null) return null;
  const b = body as Record<string, unknown>;
  const user = b['user'];
  if (typeof user !== 'object' || user === null) return null;
  const u = user as Record<string, unknown>;
  if (!isString(b['spaceId']) || !isString(b['spaceName']) || !isString(b['role'])) return null;
  if (typeof b['reused'] !== 'boolean' || !isString(u['id'])) return null;
  const displayName = u['displayName'];
  if (displayName !== null && !isString(displayName)) return null;
  return {
    spaceId: b['spaceId'],
    spaceName: b['spaceName'],
    role: b['role'],
    reused: b['reused'],
    user: { id: u['id'], displayName, avatarConfig: u['avatarConfig'] ?? null },
  };
}

/**
 * Maps an HTTP status and error body to a rejection. 404 is "Space not found" (also for
 * malformed ids). 403 is "Access denied" only when the error field is `access`; a 403
 * from the Origin check is a failed join, as is every other status.
 */
export function rejectionFor(status: number, body: unknown): JoinRejection {
  if (status === 404) return 'not-found';
  if (status === 403) {
    const field = (body as { error?: { field?: unknown } } | null)?.error?.field;
    if (field === 'access') return 'access-denied';
  }
  return 'join-failed';
}

/** Posts the join request. Network errors and unreadable bodies are failed joins. */
export async function joinSpace(
  spaceId: string,
  doFetch: typeof fetch = (input, init) => globalThis.fetch(input, init),
): Promise<JoinOutcome> {
  let response: Response;
  try {
    response = await doFetch(apiUrl(joinPath(spaceId)), {
      method: 'POST',
      credentials: 'include',
      headers: { Accept: 'application/json' },
    });
  } catch {
    return { kind: 'rejected', reason: 'join-failed' };
  }
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  if (!response.ok) return { kind: 'rejected', reason: rejectionFor(response.status, body) };
  const session = parseJoinedSession(body);
  return session === null
    ? { kind: 'rejected', reason: 'join-failed' }
    : { kind: 'joined', session };
}
