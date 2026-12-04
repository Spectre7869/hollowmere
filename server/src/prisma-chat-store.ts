import type { PrismaClient } from './generated/prisma/client.js';
import {
  serializeStoredLook,
  type ChatHistoryRecord,
  type ChatRecord,
  type ChatStore,
  type StoredChatChannel,
} from './chat-store';

/** Column values of `ChatMessage.channel` (design.md). */
const DB_CHANNEL: Record<StoredChatChannel, string> = { everyone: 'everyone', dm: 'direct' };

const HISTORY_SELECT = {
  id: true,
  spaceId: true,
  channel: true,
  senderId: true,
  recipientId: true,
  body: true,
  createdAt: true,
  sender: { select: { displayName: true, avatarConfig: true } },
} as const;

/** Newest first, with the same id tiebreak as `sortByCreatedAt` reversed. */
const NEWEST_FIRST = [{ createdAt: 'desc' }, { id: 'desc' }] as const;

interface HistoryRow {
  id: string;
  spaceId: string;
  channel: string;
  senderId: string;
  recipientId: string | null;
  body: string;
  createdAt: Date;
  sender: { displayName: string | null; avatarConfig: unknown };
}

function toHistoryRecord(row: HistoryRow): ChatHistoryRecord {
  return {
    id: row.id,
    spaceId: row.spaceId,
    channel: row.channel === DB_CHANNEL.dm ? 'dm' : 'everyone',
    senderId: row.senderId,
    recipientId: row.recipientId ?? '',
    body: row.body,
    createdAt: row.createdAt.getTime(),
    senderName: row.sender.displayName ?? '',
    senderAvatarConfig: serializeStoredLook(row.sender.avatarConfig),
  };
}

/** `ChatStore` over the `ChatMessage` table. History shows the sender's current name and look. */
export class PrismaChatStore implements ChatStore {
  constructor(private readonly db: PrismaClient) {}

  // The sender's name and look are read from the User record, so they are not stored here.
  async insert(record: ChatRecord): Promise<void> {
    await this.db.chatMessage.create({
      data: {
        id: record.id,
        spaceId: record.spaceId,
        channel: DB_CHANNEL[record.channel],
        senderId: record.senderId,
        recipientId: record.recipientId === '' ? null : record.recipientId,
        body: record.body,
        createdAt: new Date(record.createdAt),
      },
      select: { id: true },
    });
  }

  async findById(id: string): Promise<ChatRecord | null> {
    const row = await this.db.chatMessage.findUnique({
      where: { id },
      select: {
        id: true,
        spaceId: true,
        channel: true,
        senderId: true,
        recipientId: true,
        body: true,
        createdAt: true,
      },
    });
    if (row === null) return null;
    return {
      id: row.id,
      spaceId: row.spaceId,
      channel: row.channel === DB_CHANNEL.dm ? 'dm' : 'everyone',
      senderId: row.senderId,
      recipientId: row.recipientId ?? '',
      body: row.body,
      createdAt: row.createdAt.getTime(),
    };
  }

  async delete(id: string): Promise<void> {
    await this.db.chatMessage.deleteMany({ where: { id } });
  }

  async recentEveryone(spaceId: string, limit: number): Promise<ChatHistoryRecord[]> {
    const rows = await this.db.chatMessage.findMany({
      where: { spaceId, channel: DB_CHANNEL.everyone },
      orderBy: [...NEWEST_FIRST],
      take: limit,
      select: HISTORY_SELECT,
    });
    return rows.map(toHistoryRecord);
  }

  async recentDirect(
    spaceId: string,
    a: string,
    b: string,
    limit: number,
  ): Promise<ChatHistoryRecord[]> {
    const rows = await this.db.chatMessage.findMany({
      where: {
        spaceId,
        channel: DB_CHANNEL.dm,
        OR: [
          { senderId: a, recipientId: b },
          { senderId: b, recipientId: a },
        ],
      },
      orderBy: [...NEWEST_FIRST],
      take: limit,
      select: HISTORY_SELECT,
    });
    return rows.map(toHistoryRecord);
  }
}
