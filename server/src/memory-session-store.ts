import { randomUUID } from 'node:crypto';
import type { SessionStore, UserRecord } from './session-store';

export type SessionStoreOperation = keyof SessionStore;

export interface MemorySessionStoreOptions {
  /** Called before every operation; return true to make that operation reject (failure injection). */
  failOn?: (operation: SessionStoreOperation) => boolean;
}

interface StoredSession {
  userId: string;
  expiresAt: number;
}

/** In-process `SessionStore` for tests. Values are copied in and out, so callers cannot alias stored state. */
export class MemorySessionStore implements SessionStore {
  private readonly users = new Map<string, UserRecord>();
  private readonly sessions = new Map<string, StoredSession>();

  constructor(private readonly options: MemorySessionStoreOptions = {}) {}

  private begin(operation: SessionStoreOperation): void {
    if (this.options.failOn?.(operation)) throw new Error(`injected failure in ${operation}`);
  }

  async createUserWithSession(tokenHash: string, expiresAt: Date): Promise<UserRecord> {
    this.begin('createUserWithSession');
    if (this.sessions.has(tokenHash)) throw new Error('duplicate session token hash');
    const user: UserRecord = { id: randomUUID(), displayName: null, avatarConfig: null };
    this.users.set(user.id, user);
    this.sessions.set(tokenHash, { userId: user.id, expiresAt: expiresAt.getTime() });
    return copyUser(user);
  }

  async findSessionUser(tokenHash: string, now: Date): Promise<UserRecord | null> {
    this.begin('findSessionUser');
    const session = this.sessions.get(tokenHash);
    if (!session || session.expiresAt <= now.getTime()) return null;
    const user = this.users.get(session.userId);
    return user ? copyUser(user) : null;
  }

  async discardUserWithSession(tokenHash: string): Promise<void> {
    this.begin('discardUserWithSession');
    const session = this.sessions.get(tokenHash);
    if (!session) return;
    this.users.delete(session.userId);
    for (const [hash, s] of this.sessions)
      if (s.userId === session.userId) this.sessions.delete(hash);
  }

  async saveProfile(
    userId: string,
    displayName: string,
    avatarConfig: unknown,
  ): Promise<UserRecord | null> {
    this.begin('saveProfile');
    const user = this.users.get(userId);
    if (!user) return null;
    user.displayName = displayName;
    user.avatarConfig = structuredClone(avatarConfig);
    return copyUser(user);
  }

  /** Committed counts, for tests that check no session was issued. */
  counts(): { users: number; sessions: number } {
    return { users: this.users.size, sessions: this.sessions.size };
  }

  /** Stored token hashes, for tests that check the raw token is never stored. */
  tokenHashes(): string[] {
    return [...this.sessions.keys()];
  }
}

function copyUser(user: UserRecord): UserRecord {
  return {
    id: user.id,
    displayName: user.displayName,
    avatarConfig: structuredClone(user.avatarConfig),
  };
}
