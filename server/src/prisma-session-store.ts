import type { Prisma, PrismaClient } from './generated/prisma/client.js';
import type { SessionStore, UserRecord } from './session-store';

const USER_FIELDS = { id: true, displayName: true, avatarConfig: true } as const;

/** `SessionStore` over PostgreSQL. */
export class PrismaSessionStore implements SessionStore {
  constructor(private readonly client: PrismaClient) {}

  createUserWithSession(tokenHash: string, expiresAt: Date): Promise<UserRecord> {
    // A nested create writes the User and its Session in one transaction.
    return this.client.user.create({
      data: { sessions: { create: { tokenHash, expiresAt } } },
      select: USER_FIELDS,
    });
  }

  async findSessionUser(tokenHash: string, now: Date): Promise<UserRecord | null> {
    const session = await this.client.session.findUnique({
      where: { tokenHash },
      select: { expiresAt: true, user: { select: USER_FIELDS } },
    });
    if (!session || session.expiresAt.getTime() <= now.getTime()) return null;
    return session.user;
  }

  async discardUserWithSession(tokenHash: string): Promise<void> {
    const session = await this.client.session.findUnique({
      where: { tokenHash },
      select: { userId: true },
    });
    if (!session) return;
    // Deleting the User cascades to its sessions and Space_Member records.
    await this.client.user.deleteMany({ where: { id: session.userId } });
  }

  async saveProfile(
    userId: string,
    displayName: string,
    avatarConfig: unknown,
  ): Promise<UserRecord | null> {
    const { count } = await this.client.user.updateMany({
      where: { id: userId },
      data: { displayName, avatarConfig: avatarConfig as Prisma.InputJsonValue },
    });
    if (count === 0) return null;
    return this.client.user.findUnique({ where: { id: userId }, select: USER_FIELDS });
  }
}
