/**
 * Authorization of a WebSocket join into a SpaceRoom (Req 1.4).
 *
 * The visitor's `hollowmere_session` HttpOnly cookie, set by `POST /api/join/:spaceId`,
 * is sent by the browser on the WebSocket upgrade request, and Colyseus 0.18
 * passes the upgrade request's headers to the room's instance-level `onAuth`.
 * The join is therefore authenticated with the same session as the HTTP API;
 * no ticket or token travels in the join options. The User id always comes from
 * the session, never from anything the client sends.
 *
 * Cross-site WebSocket hijacking: browsers attach cookies to WebSocket upgrades
 * regardless of CORS, so the upgrade's `Origin` must be the server's own origin
 * or one of the allowed origins, as for the state-changing `/api` endpoints.
 */
import { err, ok, type Result, type SpaceRole } from '@hollowmere/shared';
import { sessionTokenFromCookieHeader } from './api-routes';
import { ACCESS_DENIED_MESSAGE, NO_SESSION_MESSAGE, type SessionService } from './session-service';
import type { SpaceStore } from './space-store';

export const ORIGIN_NOT_ALLOWED_MESSAGE = 'Request origin is not allowed';

/** Who is joining, as established by the server. */
export interface JoinIdentity {
  userId: string;
  /** Trimmed display name; '' until the User saves one. */
  name: string;
  /** Serialized Avatar_Config JSON; '' until the User saves one. */
  avatarConfig: string;
  /** The Role on the Space_Member record read at join (Req 35.1, 35.10). */
  role: SpaceRole;
}

export interface JoinAuthDeps {
  sessions: Pick<SessionService, 'authenticate'>;
  spaces: Pick<SpaceStore, 'findMember'>;
  allowedOrigins: readonly string[];
}

/** True when `origin` is an allowed origin or names the same host the request was sent to. */
export function isAllowedOrigin(
  origin: string | null,
  host: string | null,
  allowed: readonly string[],
): boolean {
  if (origin === null || origin === '') return false;
  if (allowed.includes(origin)) return true;
  if (host === null || host === '') return false;
  try {
    const parsed = new URL(origin);
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.host === host;
  } catch {
    return false;
  }
}

/**
 * Checks the Origin, the session cookie, and the Space_Member record. Returns
 * `origin`, `session`, or `access` errors; storage failures reject.
 */
export async function authorizeJoin(
  deps: JoinAuthDeps,
  spaceId: string,
  headers: Headers,
): Promise<Result<JoinIdentity>> {
  if (!isAllowedOrigin(headers.get('origin'), headers.get('host'), deps.allowedOrigins)) {
    return err('origin', ORIGIN_NOT_ALLOWED_MESSAGE);
  }
  const user = await deps.sessions.authenticate(
    sessionTokenFromCookieHeader(headers.get('cookie')),
  );
  if (user === null) return err('session', NO_SESSION_MESSAGE);
  // `POST /api/join/:spaceId` creates the Space_Member; the room never creates one.
  const member = await deps.spaces.findMember(spaceId, user.id);
  if (member === null || member.banned) return err('access', ACCESS_DENIED_MESSAGE);
  return ok({
    userId: user.id,
    name: user.displayName ?? '',
    avatarConfig: serializeAvatarConfig(user.avatarConfig),
    role: member.role,
  });
}

function serializeAvatarConfig(value: unknown): string {
  if (value === null || value === undefined) return '';
  return typeof value === 'string' ? value : JSON.stringify(value);
}
