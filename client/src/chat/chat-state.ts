/**
 * Chat_Panel state as a pure reducer (Req 19.6–19.11, 20.1–20.5).
 *
 * - Messages are kept per conversation: Nearby, Everyone, and one list per Direct_Message
 *   peer. Each list is deduplicated by id (history and live deliveries overlap) and
 *   ordered oldest first with `sortByCreatedAt` (Req 20.3, 19.8).
 * - Exactly one tab is selected (Req 20.1). A message from another User on a tab the User
 *   cannot see (not selected, or the panel is closed) adds to that tab's unread count;
 *   selecting the tab, or opening the panel on it, marks it read (Req 20.4, 20.5). Within
 *   the Direct messages tab, a DM from a peer other than the selected one also counts on
 *   that peer's entry in the recipient picker.
 * - Each conversation keeps its own draft. A send records a pending entry by clientId and
 *   keeps the draft; the sender's own delivery clears the draft (if unchanged since the
 *   send), and a rejection keeps it and shows the rule or error (Req 19.6, 19.10, 19.11).
 */
import {
  CHAT_BODY_MAX_LENGTH,
  CHAT_BODY_RULE_MESSAGE,
  CHAT_NOT_SENT_MESSAGE,
  CHAT_RECIPIENT_REJECTED_MESSAGE,
  sortByCreatedAt,
  validateChatBody,
  type AttachmentInfo,
  type ChatDelivery,
  type ChatRejection,
  type ChatSendRequest,
} from '@hollowmere/shared';
import {
  ATTACHMENT_LIMIT_MESSAGE,
  ATTACHMENT_UPLOADING_MESSAGE,
  conversationTakesAttachments,
  type PendingAttachment,
} from './attachments-upload';

export type ChatTab = 'nearby' | 'everyone' | 'dm';
export const CHAT_TABS: readonly ChatTab[] = ['nearby', 'everyone', 'dm'];
export const CHAT_TAB_LABELS: Readonly<Record<ChatTab, string>> = {
  nearby: 'Nearby',
  everyone: 'Everyone',
  dm: 'Direct messages',
};

/** A conversation: a Channel, or the Direct_Message pair with one peer. */
export type ConversationKey = 'nearby' | 'everyone' | `dm:${string}`;

export const dmKey = (peerId: string): ConversationKey => `dm:${peerId}`;

export type HistoryStatus = 'loading' | 'loaded' | 'failed';

export interface PendingSend {
  key: ConversationKey;
  body: string;
  /** Pending chips sent with the message; its delivery removes them (Req 54.1). */
  attachmentLocalIds?: readonly string[];
}

export interface ChatState {
  localUserId: string;
  open: boolean;
  tab: ChatTab;
  /** The selected Direct_Message conversation, or null when none is chosen. */
  dmPeer: string | null;
  messages: Readonly<Record<ConversationKey, readonly ChatDelivery[]>>;
  unread: Readonly<Record<ChatTab, number>>;
  /** Unread DMs per peer, for the recipient picker. */
  peerUnread: Readonly<Record<string, number>>;
  drafts: Readonly<Record<ConversationKey, string>>;
  /** The rule or error shown under a conversation's input. */
  errors: Readonly<Record<ConversationKey, string>>;
  pending: Readonly<Record<string, PendingSend>>;
  history: Readonly<Record<ConversationKey, HistoryStatus>>;
  /** Files waiting on each conversation's next message (never on Nearby). */
  attachments: Readonly<Record<ConversationKey, readonly PendingAttachment[]>>;
}

export type ChatAction =
  | { type: 'open' }
  | { type: 'close' }
  | { type: 'select-tab'; tab: ChatTab }
  | { type: 'select-peer'; peerId: string }
  /** Opens the panel on the Direct messages tab with `peerId` selected (Req 20.7). */
  | { type: 'open-dm'; peerId: string }
  | { type: 'draft'; key: ConversationKey; text: string }
  | { type: 'send'; clientId: string }
  | { type: 'received'; message: ChatDelivery }
  | { type: 'rejected'; rejection: ChatRejection }
  | { type: 'send-timeout'; clientId: string }
  | { type: 'history-loading'; key: ConversationKey }
  | { type: 'history-loaded'; key: ConversationKey; messages: readonly ChatDelivery[] }
  | { type: 'history-failed'; key: ConversationKey }
  | { type: 'attachment-added'; key: ConversationKey; item: PendingAttachment }
  | { type: 'attachment-progress'; key: ConversationKey; localId: string; progress: number }
  | { type: 'attachment-uploaded'; key: ConversationKey; localId: string; info: AttachmentInfo }
  | { type: 'attachment-failed'; key: ConversationKey; localId: string; error: string }
  | { type: 'attachment-removed'; key: ConversationKey; localId: string }
  /** More files were picked than fit on one message. */
  | { type: 'attachment-limit'; key: ConversationKey };

export function initialChatState(localUserId: string): ChatState {
  return {
    localUserId,
    open: false,
    tab: 'nearby',
    dmPeer: null,
    messages: {},
    unread: { nearby: 0, everyone: 0, dm: 0 },
    peerUnread: {},
    drafts: {},
    errors: {},
    pending: {},
    history: {},
    attachments: {},
  } as ChatState;
}

/** The conversation on screen, or null on the Direct messages tab with no peer chosen. */
export function currentKey(s: ChatState): ConversationKey | null {
  if (s.tab === 'dm') return s.dmPeer === null ? null : dmKey(s.dmPeer);
  return s.tab;
}

/** The conversation a delivery belongs to, seen from the local User. */
export function keyOf(m: ChatDelivery, localUserId: string): ConversationKey {
  // Topic_Channel messages share the Everyone conversation until the channel work lands.
  if (m.channel !== 'dm') return m.channel === 'channel' ? 'everyone' : m.channel;
  return dmKey(m.senderId === localUserId ? m.recipientId : m.senderId);
}

/** The text shown for a rejected send (Req 19.6, 19.10, 19.11). */
export function rejectionMessage(r: ChatRejection): string {
  switch (r.field) {
    case 'body':
      return CHAT_BODY_RULE_MESSAGE;
    case 'recipientId':
      return CHAT_RECIPIENT_REJECTED_MESSAGE;
    case 'storage':
      return CHAT_NOT_SENT_MESSAGE;
    default:
      return r.message !== '' ? r.message : CHAT_NOT_SENT_MESSAGE;
  }
}

/** Whether a send is waiting for its answer in `key`. */
export function isSending(s: ChatState, key: ConversationKey): boolean {
  return Object.values(s.pending).some((p) => p.key === key);
}

/**
 * Starts sending the current conversation's draft. Returns the request to send, or null
 * when nothing is sent: no conversation chosen, a send already waiting there, or a body
 * that breaks the 1–2000 character rule (which is then shown, with the text kept).
 */
export function beginSend(
  s: ChatState,
  clientId: string,
): { state: ChatState; request: ChatSendRequest | null } {
  const key = currentKey(s);
  if (key === null || isSending(s, key)) return { state: s, request: null };
  const showError = (message: string) => ({
    state: { ...s, errors: { ...s.errors, [key]: message } },
    request: null,
  });
  const files = conversationTakesAttachments(key) ? (s.attachments[key] ?? []) : [];
  if (files.some((a) => a.status === 'uploading')) return showError(ATTACHMENT_UPLOADING_MESSAGE);
  const ready = files.filter((a) => a.status === 'done' && a.info !== undefined);
  const body = s.drafts[key] ?? '';
  if (!sendBodyAllowed(body, ready.length)) return showError(CHAT_BODY_RULE_MESSAGE);
  const request: ChatSendRequest =
    s.tab === 'dm' && s.dmPeer !== null
      ? { channel: 'dm', body, recipientId: s.dmPeer, clientId }
      : { channel: s.tab, body, clientId };
  if (ready.length > 0) request.attachmentIds = ready.map((a) => a.info!.id);
  const pendingSend: PendingSend =
    ready.length > 0
      ? { key, body, attachmentLocalIds: ready.map((a) => a.localId) }
      : { key, body };
  const errors = { ...s.errors };
  delete errors[key];
  return {
    state: { ...s, errors, pending: { ...s.pending, [clientId]: pendingSend } },
    request,
  };
}

/**
 * The body rule of a send (Req 19.6, 54.7): 1 to 2000 characters and not only whitespace,
 * except that a message with at least one Attachment may have an empty body.
 */
export function sendBodyAllowed(body: string, attachmentCount: number): boolean {
  if (attachmentCount > 0 && body.trim() === '') {
    return Array.from(body).length <= CHAT_BODY_MAX_LENGTH;
  }
  return validateChatBody(body).ok;
}

function updateAttachments(
  s: ChatState,
  key: ConversationKey,
  update: (list: readonly PendingAttachment[]) => readonly PendingAttachment[],
): ChatState {
  const list = s.attachments[key] ?? [];
  const next = update(list);
  if (next === list) return s;
  return { ...s, attachments: { ...s.attachments, [key]: next } };
}

/** Changes one chip; an update for a removed chip (a late upload answer) is dropped. */
function patchAttachment(
  s: ChatState,
  key: ConversationKey,
  localId: string,
  patch: (a: PendingAttachment) => PendingAttachment,
): ChatState {
  return updateAttachments(s, key, (list) =>
    list.some((a) => a.localId === localId)
      ? list.map((a) => (a.localId === localId ? patch(a) : a))
      : list,
  );
}

function withoutPending(s: ChatState, clientId: string): ChatState['pending'] {
  const pending = { ...s.pending };
  delete pending[clientId];
  return pending;
}

/** Marks the visible conversation read when the panel is open. */
function markSeen(s: ChatState): ChatState {
  if (!s.open) return s;
  const unread = s.unread[s.tab] === 0 ? s.unread : { ...s.unread, [s.tab]: 0 };
  // Selecting the Direct messages tab marks every message in it read (Req 20.5).
  const peerUnread = s.tab === 'dm' ? {} : s.peerUnread;
  return { ...s, unread, peerUnread };
}

function merge(
  list: readonly ChatDelivery[] | undefined,
  incoming: readonly ChatDelivery[],
): { list: ChatDelivery[]; added: ChatDelivery[] } {
  const known = new Set((list ?? []).map((m) => m.id));
  const added: ChatDelivery[] = [];
  for (const m of incoming) {
    if (known.has(m.id)) continue;
    known.add(m.id);
    added.push(m);
  }
  return { list: sortByCreatedAt([...(list ?? []), ...added]), added };
}

function received(s: ChatState, m: ChatDelivery): ChatState {
  const key = keyOf(m, s.localUserId);
  const { list, added } = merge(s.messages[key], [m]);
  let next: ChatState = s;
  if (added.length > 0) next = { ...next, messages: { ...next.messages, [key]: list } };
  // The sender's own copy settles its pending send and clears the draft it carried.
  if (m.senderId === s.localUserId) {
    const pendingSend = m.clientId === undefined ? undefined : s.pending[m.clientId];
    if (pendingSend !== undefined && m.clientId !== undefined) {
      const drafts =
        (next.drafts[pendingSend.key] ?? '') === pendingSend.body
          ? { ...next.drafts, [pendingSend.key]: '' }
          : next.drafts;
      next = { ...next, drafts, pending: withoutPending(next, m.clientId) };
      const sentIds = pendingSend.attachmentLocalIds ?? [];
      if (sentIds.length > 0) {
        next = updateAttachments(next, pendingSend.key, (list) =>
          list.filter((a) => !sentIds.includes(a.localId)),
        );
      }
    }
    return next;
  }
  if (added.length === 0) return next;
  const tab: ChatTab = m.channel === 'channel' ? 'everyone' : m.channel;
  const seen = next.open && next.tab === tab;
  if (!seen) next = { ...next, unread: { ...next.unread, [tab]: next.unread[tab] + 1 } };
  if (tab === 'dm') {
    const peer = m.senderId;
    if (!seen || next.dmPeer !== peer) {
      next = {
        ...next,
        peerUnread: { ...next.peerUnread, [peer]: (next.peerUnread[peer] ?? 0) + 1 },
      };
    }
  }
  return next;
}

export function reduceChat(s: ChatState, a: ChatAction): ChatState {
  switch (a.type) {
    case 'open':
      return s.open ? s : markSeen({ ...s, open: true });
    case 'close':
      return s.open ? { ...s, open: false } : s;
    case 'select-tab':
      return markSeen({ ...s, tab: a.tab });
    case 'select-peer': {
      const peerUnread = { ...s.peerUnread };
      delete peerUnread[a.peerId];
      return { ...s, tab: 'dm', dmPeer: a.peerId, peerUnread };
    }
    case 'open-dm':
      return markSeen({ ...s, open: true, tab: 'dm', dmPeer: a.peerId });
    case 'draft': {
      const errors = { ...s.errors };
      delete errors[a.key];
      return { ...s, drafts: { ...s.drafts, [a.key]: a.text }, errors };
    }
    case 'send':
      return beginSend(s, a.clientId).state;
    case 'received':
      return received(s, a.message);
    case 'rejected': {
      const pendingSend = s.pending[a.rejection.clientId];
      const key = pendingSend?.key ?? currentKey(s);
      if (key === null) return s;
      return {
        ...s,
        pending: withoutPending(s, a.rejection.clientId),
        errors: { ...s.errors, [key]: rejectionMessage(a.rejection) },
      };
    }
    case 'send-timeout': {
      const pendingSend = s.pending[a.clientId];
      if (pendingSend === undefined) return s;
      return {
        ...s,
        pending: withoutPending(s, a.clientId),
        errors: { ...s.errors, [pendingSend.key]: CHAT_NOT_SENT_MESSAGE },
      };
    }
    case 'history-loading':
      return { ...s, history: { ...s.history, [a.key]: 'loading' } };
    case 'history-loaded': {
      const { list } = merge(s.messages[a.key], a.messages);
      return {
        ...s,
        messages: { ...s.messages, [a.key]: list },
        history: { ...s.history, [a.key]: 'loaded' },
      };
    }
    case 'history-failed':
      return { ...s, history: { ...s.history, [a.key]: 'failed' } };
    case 'attachment-added':
      if (!conversationTakesAttachments(a.key)) return s;
      return updateAttachments(s, a.key, (list) => [...list, a.item]);
    case 'attachment-progress':
      return patchAttachment(s, a.key, a.localId, (item) =>
        item.status === 'uploading' ? { ...item, progress: a.progress } : item,
      );
    case 'attachment-uploaded':
      return patchAttachment(s, a.key, a.localId, (item) => ({
        ...item,
        status: 'done',
        progress: 1,
        info: a.info,
      }));
    case 'attachment-failed':
      return patchAttachment(s, a.key, a.localId, (item) => ({
        ...item,
        status: 'failed',
        error: a.error,
      }));
    case 'attachment-removed':
      return updateAttachments(s, a.key, (list) =>
        list.some((item) => item.localId === a.localId)
          ? list.filter((item) => item.localId !== a.localId)
          : list,
      );
    case 'attachment-limit':
      return { ...s, errors: { ...s.errors, [a.key]: ATTACHMENT_LIMIT_MESSAGE } };
  }
}

/** Total unread across tabs, for the chat button's badge while the panel is closed. */
export function totalUnread(s: ChatState): number {
  return s.unread.nearby + s.unread.everyone + s.unread.dm;
}
