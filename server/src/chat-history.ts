/**
 * Chat history for the Chat_Panel (Req 19.8): the latest 50 stored messages of the
 * Everyone Channel, or of one Direct_Message pair, oldest first. Nearby messages are
 * never stored (Req 19.5), so they have no history.
 */
import {
  CHAT_HISTORY_LIMIT,
  err,
  ok,
  sortByCreatedAt,
  type ChatDelivery,
  type Result,
} from '@hollowmere/shared';
import type { AttachmentService } from './attachment-service';
import type { ChatHistoryRecord, ChatStore } from './chat-store';

/** Which history to read. */
export type ChatHistoryQuery = { channel: 'everyone' } | { channel: 'dm'; with: string };

const USER_ID_MAX_LENGTH = 128;

/**
 * Parses the query of `GET /api/spaces/:spaceId/chat`: exactly one of
 * `channel=everyone` or `dm=<userId>`.
 */
export function parseChatHistoryQuery(query: Record<string, unknown>): Result<ChatHistoryQuery> {
  const { channel, dm } = query;
  if (channel !== undefined && dm !== undefined) {
    return err('query', 'give either channel=everyone or dm=<userId>, not both');
  }
  if (dm !== undefined) {
    if (typeof dm !== 'string' || dm === '' || dm.length > USER_ID_MAX_LENGTH) {
      return err('dm', 'dm must be a User id');
    }
    return ok({ channel: 'dm', with: dm });
  }
  if (channel === 'everyone') return ok({ channel: 'everyone' });
  if (channel === 'nearby') return err('channel', 'Nearby messages are not stored');
  return err('channel', 'channel must be everyone, or give dm=<userId>');
}

function toDelivery(record: ChatHistoryRecord): ChatDelivery {
  return {
    id: record.id,
    channel: record.channel,
    senderId: record.senderId,
    senderName: record.senderName,
    senderAvatarConfig: record.senderAvatarConfig,
    recipientId: record.recipientId,
    body: record.body,
    createdAt: record.createdAt,
  };
}

/**
 * The latest `CHAT_HISTORY_LIMIT` messages for `userId`'s view of the query, oldest
 * first by createdAt with the `sortByCreatedAt` id tiebreak. Storage failures reject.
 */
export async function loadChatHistory(
  store: ChatStore,
  spaceId: string,
  userId: string,
  query: ChatHistoryQuery,
  attachments?: Pick<AttachmentService, 'infoByMessage'>,
): Promise<ChatDelivery[]> {
  const records =
    query.channel === 'everyone'
      ? await store.recentEveryone(spaceId, CHAT_HISTORY_LIMIT)
      : await store.recentDirect(spaceId, userId, query.with, CHAT_HISTORY_LIMIT);
  // The store returns the latest messages; keep the newest 50 in case it returned more.
  const latest = sortByCreatedAt(records.map(toDelivery)).slice(-CHAT_HISTORY_LIMIT);
  if (attachments === undefined || latest.length === 0) return latest;
  const byMessage = await attachments.infoByMessage(latest.map((m) => m.id));
  // `attachments` appears only on messages that have some, like live deliveries.
  return latest.map((message) => {
    const files = byMessage.get(message.id);
    return files && files.length > 0 ? { ...message, attachments: files } : message;
  });
}
