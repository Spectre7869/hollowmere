/**
 * Checks for chat payloads from the World_Server (`chat:message`, `chat:rejected`, and
 * history items). Malformed payloads become null and are dropped.
 */
import {
  CHAT_CHANNELS,
  type ChatChannel,
  type ChatDelivery,
  type ChatRejection,
} from '@hollowmere/shared';
import { parseAttachmentList } from './attachments-upload';

const isString = (v: unknown): v is string => typeof v === 'string';

/** A `chat:message` payload or history item with every field well typed, or null. */
export function parseChatDelivery(payload: unknown): ChatDelivery | null {
  if (payload === null || typeof payload !== 'object') return null;
  const p = payload as Record<string, unknown>;
  const { id, channel, senderId, senderName, senderAvatarConfig, recipientId, body, createdAt } = p;
  if (!isString(id) || id === '' || !isString(senderId) || !isString(body)) return null;
  if (!isString(channel) || !CHAT_CHANNELS.includes(channel as ChatChannel)) return null;
  if (typeof createdAt !== 'number' || !Number.isFinite(createdAt)) return null;
  const delivery: ChatDelivery = {
    id,
    channel: channel as ChatChannel,
    senderId,
    senderName: isString(senderName) ? senderName : '',
    senderAvatarConfig: isString(senderAvatarConfig) ? senderAvatarConfig : '',
    recipientId: isString(recipientId) ? recipientId : '',
    body,
    createdAt,
  };
  if (isString(p['clientId']) && p['clientId'] !== '') delivery.clientId = p['clientId'];
  const attachments = parseAttachmentList(p['attachments']);
  if (attachments.length > 0) delivery.attachments = attachments;
  return delivery;
}

/** A `chat:rejected` payload, or null. */
export function parseChatRejection(payload: unknown): ChatRejection | null {
  if (payload === null || typeof payload !== 'object') return null;
  const { clientId, field, message } = payload as Record<string, unknown>;
  if (!isString(field) || !isString(message)) return null;
  return { clientId: isString(clientId) ? clientId : '', field, message };
}
