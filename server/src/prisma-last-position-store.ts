import type { PrismaClient } from './generated/prisma/client.js';
import {
  toSavedPosition,
  type LastPositionStore,
  type NewSavedPosition,
  type SavedPosition,
} from './last-position-store';

/** `LastPositionStore` over the SpaceMember `lastCol`, `lastRow`, and `lastDir` columns. */
export class PrismaLastPositionStore implements LastPositionStore {
  constructor(private readonly db: PrismaClient) {}

  async findLastPosition(spaceId: string, userId: string): Promise<SavedPosition | null> {
    const member = await this.db.spaceMember.findUnique({
      where: { spaceId_userId: { spaceId, userId } },
      select: { lastCol: true, lastRow: true, lastDir: true },
    });
    return member ? toSavedPosition(member.lastCol, member.lastRow, member.lastDir) : null;
  }

  async saveLastPosition(
    spaceId: string,
    userId: string,
    position: NewSavedPosition,
  ): Promise<void> {
    // One UPDATE of all three columns: a failure leaves the previous position untouched (Req 26.7),
    // and a missing member makes `update` reject.
    await this.db.spaceMember.update({
      where: { spaceId_userId: { spaceId, userId } },
      data: { lastCol: position.col, lastRow: position.row, lastDir: position.direction },
      select: { id: true },
    });
  }
}
