import { createHash, randomBytes } from 'node:crypto';
import { err, ok, type PartCatalog, type Result } from '@hollowmere/shared';
import {
  inviteLinkFor,
  isSpaceId,
  SPACE_NOT_FOUND_MESSAGE,
  type SpaceService,
} from './space-service';
import type { MemberRecord, SpaceRecord } from './space-store';
import type { SessionStore, UserRecord } from './session-store';
import { validateProfileInput } from './user-profile';

/**
 * Session tokens are 32 crypto-random bytes in base64url: 43 URL-safe
 * characters and 256 bits, so they cannot be guessed. Only their SHA-256 hash
 * is stored (`hashSessionToken`).
 */
export const SESSION_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/** A Temporary_Session lasts 7 days from issue; it is not extended on reuse. */
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export const ACCESS_DENIED_MESSAGE = 'Access denied';
export const NO_SESSION_MESSAGE = 'No valid session';

export function generateSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

/** Lowercase hex SHA-256 of a session token: the only form of the token that is stored. */
export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

export function isSessionToken(value: unknown): value is string {
  return typeof value === 'string' && SESSION_TOKEN_PATTERN.test(value);
}

/** A newly issued session. `token` goes to the visitor once and is never stored or logged. */
export interface IssuedSession {
  user: UserRecord;
  token: string;
  expiresAt: Date;
}

export interface JoinOutcome {
  space: SpaceRecord;
  user: UserRecord;
  member: MemberRecord;
  /** True when the visitor's existing valid session was reused (Req 1.7). */
  reused: boolean;
  /** Set only when this join issued a new Temporary_Session (Req 1.2). */
  issued: IssuedSession | null;
}

export interface SessionServiceDeps {
  store: SessionStore;
  spaces: SpaceService;
  /** Part catalog that saved Avatar_Configs are validated against (Req 3.10). */
  catalog: PartCatalog;
  /** Override for tests; defaults to the system clock. */
  now?: () => Date;
  /** Override for tests; defaults to `generateSessionToken`. Must return tokens matching `SESSION_TOKEN_PATTERN`. */
  newToken?: () => string;
}

export interface SessionService {
  /** The User of a valid, unexpired session token; null for a missing, malformed, unknown, or expired token. */
  authenticate(token: string | undefined): Promise<UserRecord | null>;
  /** Creates a new User with no name or look and a Temporary_Session for it. */
  issue(): Promise<IssuedSession>;
  /** Undoes `issue` for a session whose request did not go through, so no Temporary_Session is left issued. */
  discard(issued: IssuedSession): Promise<void>;
  /**
   * `POST /api/join/:spaceId` (Req 1.2, 1.3, 1.4, 1.7, 2.4, 2.6). Returns
   * `spaceId` "Space not found" for a malformed or unknown Space without
   * issuing a session, and `access` "Access denied" for a banned member.
   * Storage failures reject, so the caller can report "joining failed" (Req 1.9).
   */
  join(inviteCode: string, token: string | undefined): Promise<Result<JoinOutcome>>;
  /**
   * Validates and saves the name and Avatar_Config on the User record (Req 3.4, 3.6).
   * The Avatar_Config is checked against the part catalog and stored in canonical form (Req 3.10).
   */
  saveProfile(userId: string, body: unknown): Promise<Result<UserRecord>>;
}

/** The Session_Service: issues, validates, and reuses Temporary_Sessions. */
export function createSessionService(deps: SessionServiceDeps): SessionService {
  const { store, spaces } = deps;
  const now = deps.now ?? (() => new Date());
  const newToken = deps.newToken ?? generateSessionToken;

  async function authenticate(token: string | undefined): Promise<UserRecord | null> {
    // A malformed token is never hashed or looked up.
    if (!isSessionToken(token)) return null;
    return store.findSessionUser(hashSessionToken(token), now());
  }

  async function issue(): Promise<IssuedSession> {
    const token = newToken();
    if (!isSessionToken(token)) throw new Error('generated session token is malformed');
    const expiresAt = new Date(now().getTime() + SESSION_TTL_MS);
    const user = await store.createUserWithSession(hashSessionToken(token), expiresAt);
    return { user, token, expiresAt };
  }

  async function discard(issued: IssuedSession): Promise<void> {
    await store.discardUserWithSession(hashSessionToken(issued.token));
  }

  const notFound = (): Result<never> => err('spaceId', SPACE_NOT_FOUND_MESSAGE);

  async function join(inviteCode: string, token: string | undefined): Promise<Result<JoinOutcome>> {
    // Malformed, unknown, and replaced codes are rejected before any session work (Req 1.3, 40.4).
    // From here on everything uses the stable space.id, never the code.
    if (typeof inviteCode !== 'string' || !isSpaceId(inviteCode)) return notFound();
    const space = await spaces.resolveInvite(inviteLinkFor(inviteCode));
    if (!space.ok) return notFound();

    const existing = await authenticate(token);
    if (existing !== null) {
      // Reuse the session (Req 1.7). An existing Space_Member keeps its Role (Req 2.6);
      // a User new to this Space becomes a Guest (Req 2.4).
      const member = await spaces.ensureMember(space.value.id, existing.id);
      if (!member.ok) return notFound();
      if (member.value.member.banned) return err('access', ACCESS_DENIED_MESSAGE);
      return ok({
        space: space.value,
        user: existing,
        member: member.value.member,
        reused: true,
        issued: null,
      });
    }

    // No valid session: issue a Temporary_Session with no credentials and a Guest record (Req 1.2, 2.4).
    // A brand-new User has no Space_Member record, so it can never be banned here.
    const issued = await issue();
    let member: Awaited<ReturnType<SpaceService['ensureMember']>>;
    try {
      member = await spaces.ensureMember(space.value.id, issued.user.id);
    } catch (error) {
      await discard(issued).catch(() => undefined);
      throw error;
    }
    if (!member.ok) {
      // The Space disappeared between the lookup and the join: leave no session behind (Req 1.3).
      await discard(issued);
      return notFound();
    }
    return ok({
      space: space.value,
      user: issued.user,
      member: member.value.member,
      reused: false,
      issued,
    });
  }

  async function saveProfile(userId: string, body: unknown): Promise<Result<UserRecord>> {
    const profile = validateProfileInput(body, deps.catalog);
    if (!profile.ok) return profile;
    const saved = await store.saveProfile(
      userId,
      profile.value.displayName,
      profile.value.avatarConfig,
    );
    return saved === null ? err('session', NO_SESSION_MESSAGE) : ok(saved);
  }

  return { authenticate, issue, discard, join, saveProfile };
}
