/**
 * Storage interface behind the Session_Service (Req 1.2, 1.7, 3.4). The service
 * only talks to this interface, so it runs the same against PostgreSQL
 * (`PrismaSessionStore`) and against the in-memory store used in tests
 * (`MemorySessionStore`). Sessions are looked up by the SHA-256 hash of their
 * token; the token itself is never passed to a store.
 */

export interface UserRecord {
  id: string;
  /** Trimmed display name, or null until the User first saves one (Req 3.4). */
  displayName: string | null;
  /** Saved Avatar_Config JSON, or null until the User first saves one (Req 3.7, 3.11). */
  avatarConfig: unknown;
}

export interface SessionStore {
  /**
   * Creates a new User with no name or look and one session for it, in one
   * atomic write. Rejects if `tokenHash` is already stored.
   */
  createUserWithSession(tokenHash: string, expiresAt: Date): Promise<UserRecord>;
  /** The User of the session with this hash, or null if there is none or it expired at or before `now`. */
  findSessionUser(tokenHash: string, now: Date): Promise<UserRecord | null>;
  /**
   * Deletes the session with this hash and the User it belongs to. Used only to
   * undo a just-created User whose join or Space creation did not go through.
   */
  discardUserWithSession(tokenHash: string): Promise<void>;
  /** Saves the name and Avatar_Config on the User record; resolves to null if the User does not exist. */
  saveProfile(
    userId: string,
    displayName: string,
    avatarConfig: unknown,
  ): Promise<UserRecord | null>;
}
