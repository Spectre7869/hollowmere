import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useSyncExternalStore,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { ATTACHMENT_LIMITS, type AttachmentInfo, type ChatDelivery } from '@hollowmere/shared';
import type { AvatarAssets } from '../avatar/avatar-assets';
import { AvatarThumb } from '../avatar/AvatarCanvas';
import { lookFromPresence } from '../game/avatar-sprites';
import type { RemotePeopleSnapshot } from '../net/remote-people';
import { HauntedPanel } from '../ui/HauntedPanel';
import { useDismiss } from '../ui/use-dismiss';
import { WaxSealButton } from '../ui/WaxSealButton';
import { useImageUrl } from '../ui/assets-context';
import { useHasPermission } from '../net/role-store';
import {
  ATTACHMENT_ACCEPT,
  attachmentDownloadUrl,
  conversationTakesAttachments,
  formatAttachmentSize,
  type AttachmentFile,
  type PendingAttachment,
} from './attachments-upload';
import { HISTORY_FAILED_MESSAGE } from './chat-api';
import type { ChatCenterSnapshot } from './chat-center';
import { formatChatTime, formatUnread } from './chat-format';
import {
  CHAT_TAB_LABELS,
  CHAT_TABS,
  currentKey,
  isSending,
  totalUnread,
  type ChatState,
  type ChatTab,
  type ConversationKey,
} from './chat-state';

/** Shown for a sender with no name. */
export const UNKNOWN_CHAT_NAME = 'Visitor';
export const NO_MESSAGES_TEXT = 'No messages yet.';
export const LOADING_MESSAGES_TEXT = 'Loading messages…';
export const CHOOSE_PEER_TEXT = 'Choose someone to message.';
export const NO_PEERS_TEXT = 'Nobody else is here yet.';

const ICON_LAYERS = ['body', 'outfit', 'head', 'accessory'] as const;

/** The sender's Avatar icon from the delivery's Avatar_Config (Req 20.2). */
export function SenderIcon({
  config,
  name,
  avatar,
}: {
  config: string;
  name: string;
  avatar: AvatarAssets | null;
}) {
  const look = useMemo(
    () => (avatar === null ? null : lookFromPresence(config, avatar.catalog)),
    [avatar, config],
  );
  return (
    <span className="chat-message__icon" aria-hidden="true">
      {avatar !== null && look !== null ? (
        <AvatarThumb config={look} layers={ICON_LAYERS} assets={avatar} scale={1} />
      ) : (
        <span className="chat-message__initial">{name.charAt(0).toUpperCase()}</span>
      )}
    </span>
  );
}

/**
 * A stored message's Attachments as text chips: name, size, and a download link (Req 54.10).
 * Nothing is rendered inline: no image preview, only the link, which the server answers
 * with `Content-Disposition: attachment`.
 */
export function AttachmentChips({
  attachments,
  spaceId,
}: {
  attachments: readonly AttachmentInfo[];
  spaceId: string | undefined;
}) {
  if (attachments.length === 0) return null;
  return (
    <ul className="attachment-chips" aria-label="Attachments">
      {attachments.map((a) => {
        const size = formatAttachmentSize(a.size);
        const content = (
          <>
            <span className="attachment-chip__name">{a.name}</span>
            <span className="attachment-chip__size">{size}</span>
          </>
        );
        return (
          <li key={a.id} className="attachment-chip" data-attachment-id={a.id}>
            {spaceId === undefined ? (
              content
            ) : (
              <a
                className="attachment-chip__link"
                href={attachmentDownloadUrl(spaceId, a.id)}
                download={a.name}
                rel="noopener"
                aria-label={`Download ${a.name}, ${size}`}
              >
                {content}
              </a>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** The files waiting on the message being written, each removable before sending. */
export function PendingAttachmentChips({
  attachments,
  disabled,
  onRemove,
}: {
  attachments: readonly PendingAttachment[];
  disabled: boolean;
  onRemove(localId: string): void;
}) {
  if (attachments.length === 0) return null;
  return (
    <ul className="attachment-chips attachment-chips--pending" aria-label="Files to send">
      {attachments.map((a) => (
        <li
          key={a.localId}
          className="attachment-chip attachment-chip--pending"
          data-status={a.status}
        >
          <span className="attachment-chip__name">{a.name}</span>
          <span className="attachment-chip__size">{formatAttachmentSize(a.size)}</span>
          {a.status === 'uploading' && (
            <span className="attachment-chip__progress">
              <progress
                className="attachment-chip__bar"
                max={100}
                value={Math.round(a.progress * 100)}
                aria-label={`Uploading ${a.name}`}
              />
              <span>{Math.round(a.progress * 100)}%</span>
            </span>
          )}
          {a.status === 'done' && <span className="attachment-chip__state">Ready</span>}
          {a.status === 'failed' && (
            <span className="attachment-chip__error" role="alert">
              {a.error}
            </span>
          )}
          <button
            type="button"
            className="haunted-button attachment-chip__remove"
            disabled={disabled}
            aria-label={`Remove ${a.name}`}
            onClick={() => onRemove(a.localId)}
          >
            Remove
          </button>
        </li>
      ))}
    </ul>
  );
}

/** The paperclip control: a button that opens the file picker (Req 54.1). */
function AttachButton({ disabled, onFiles }: { disabled: boolean; onFiles(files: File[]): void }) {
  const icon = useImageUrl('icons/paperclip.png');
  const fileRef = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={fileRef}
        type="file"
        multiple
        accept={ATTACHMENT_ACCEPT}
        className="visually-hidden"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          // Cleared so picking the same file again fires another change.
          e.target.value = '';
          if (files.length > 0) onFiles(files);
        }}
      />
      <button
        type="button"
        className="haunted-button chat-form__attach"
        disabled={disabled}
        aria-label={`Attach files (up to ${ATTACHMENT_LIMITS.maxPerMessage})`}
        title="Attach files"
        onClick={() => fileRef.current?.click()}
      >
        <span
          aria-hidden="true"
          className="chat-form__attach-icon"
          style={icon === undefined ? undefined : { backgroundImage: icon }}
        />
      </button>
    </>
  );
}

/** One Chat_Message: Avatar icon, name, local HH:MM time, and the body as plain text. */
export function ChatMessageView({
  message,
  avatar,
  timeZone,
  spaceId,
}: {
  message: ChatDelivery;
  avatar: AvatarAssets | null;
  timeZone?: string | undefined;
  spaceId?: string | undefined;
}) {
  const name = message.senderName || UNKNOWN_CHAT_NAME;
  const attachments = message.attachments ?? [];
  return (
    <li className="chat-message" data-message-id={message.id}>
      <SenderIcon config={message.senderAvatarConfig} name={name} avatar={avatar} />
      <div className="chat-message__content">
        <div className="chat-message__meta">
          <span className="chat-message__name">{name}</span>
          <time className="chat-message__time" dateTime={new Date(message.createdAt).toISOString()}>
            {formatChatTime(message.createdAt, timeZone)}
          </time>
        </div>
        {/* A React text node: markup in the body shows literally (Req 19.7). */}
        {(message.body !== '' || attachments.length === 0) && (
          <p className="chat-message__body">{message.body}</p>
        )}
        <AttachmentChips attachments={attachments} spaceId={spaceId} />
      </div>
    </li>
  );
}

function Badge({ count, label }: { count: number; label: string }) {
  const text = formatUnread(count);
  if (text === '') return null;
  return (
    <span className="chat-badge" aria-label={`${text} unread ${label}`}>
      {text}
    </span>
  );
}

interface Peer {
  userId: string;
  name: string;
}

/** Space members in the room, plus anyone with a loaded conversation, sorted by name. */
export function dmPeers(chat: ChatState, people: RemotePeopleSnapshot): Peer[] {
  const peers = new Map<string, Peer>();
  for (const [userId, person] of people) {
    if (userId !== chat.localUserId)
      peers.set(userId, { userId, name: person.name || UNKNOWN_CHAT_NAME });
  }
  for (const [key, list] of Object.entries(chat.messages)) {
    if (!key.startsWith('dm:')) continue;
    const userId = key.slice(3);
    if (peers.has(userId) || userId === chat.localUserId) continue;
    const theirs = list.find((m) => m.senderId === userId);
    peers.set(userId, { userId, name: theirs?.senderName || UNKNOWN_CHAT_NAME });
  }
  if (chat.dmPeer !== null && !peers.has(chat.dmPeer)) {
    peers.set(chat.dmPeer, { userId: chat.dmPeer, name: UNKNOWN_CHAT_NAME });
  }
  return [...peers.values()].sort(
    (a, b) => a.name.localeCompare(b.name) || (a.userId < b.userId ? -1 : 1),
  );
}

export interface ChatPanelViewProps {
  chat: ChatState;
  people: RemotePeopleSnapshot;
  avatar: AvatarAssets | null;
  /** Time zone for message times; the User's local zone when omitted. */
  timeZone?: string;
  onSelectTab(tab: ChatTab): void;
  onSelectPeer(peerId: string): void;
  onDraft(key: ConversationKey, text: string): void;
  onSend(): void;
  onRetryHistory(): void;
  onClose(): void;
  /** The Space, for Attachment download links. */
  spaceId?: string;
  /** Whether the local Role holds `attachment.upload` (shows the paperclip, Req 54.1). */
  canAttach?: boolean;
  onAttachFiles?(files: readonly AttachmentFile[]): void;
  onRemoveAttachment?(key: ConversationKey, localId: string): void;
}

/**
 * The Chat_Panel (Req 19, 20): Nearby, Everyone, and Direct messages tabs with exactly one
 * selected, unread badges, the conversation's messages oldest first, and one input with the
 * wax-seal Send button. Escape closes it.
 */
export function ChatPanelView({
  chat,
  people,
  avatar,
  timeZone,
  onSelectTab,
  onSelectPeer,
  onDraft,
  onSend,
  onRetryHistory,
  onClose,
  spaceId,
  canAttach = false,
  onAttachFiles,
  onRemoveAttachment,
}: ChatPanelViewProps) {
  const id = useId();
  const titleId = `${id}-title`;
  const panelId = `${id}-tabpanel`;
  const errorId = `${id}-error`;
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  // A finger tap outside closes it; a mouse click on the World to walk does not (Req 60.4).
  useDismiss(rootRef, onClose, { touchOnly: true });
  const key = currentKey(chat);
  const messages = key === null ? [] : (chat.messages[key] ?? []);
  const history = key === null ? undefined : chat.history[key];
  const error = key === null ? undefined : chat.errors[key];
  const sending = key !== null && isSending(chat, key);
  const peers = chat.tab === 'dm' ? dmPeers(chat, people) : [];
  // Nearby is never stored, so it takes no Attachments (Req 54.1).
  const showAttach = canAttach && conversationTakesAttachments(key);
  const pendingFiles = showAttach && key !== null ? (chat.attachments[key] ?? []) : [];

  // The newest message is at the bottom (Req 20.3); keep it in view.
  useEffect(() => {
    const list = listRef.current;
    if (list !== null) list.scrollTop = list.scrollHeight;
  }, [messages.length, key]);

  useEffect(() => {
    inputRef.current?.focus();
  }, [key]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Escape') return;
    // Handled here, so the World's Escape (object panels) does not also fire.
    e.preventDefault();
    e.stopPropagation();
    onClose();
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSend();
  };

  return (
    <div ref={rootRef} className="chat-panel" onKeyDown={onKeyDown}>
      <HauntedPanel title="Chat" titleId={titleId} onClose={onClose}>
        <div className="chat-tabs" role="tablist" aria-labelledby={titleId}>
          {CHAT_TABS.map((tab) => (
            <button
              key={tab}
              type="button"
              role="tab"
              className="chat-tab"
              data-tab={tab}
              aria-selected={chat.tab === tab}
              aria-controls={panelId}
              tabIndex={chat.tab === tab ? 0 : -1}
              onClick={() => onSelectTab(tab)}
            >
              <span>{CHAT_TAB_LABELS[tab]}</span>
              <Badge count={chat.unread[tab]} label="messages" />
            </button>
          ))}
        </div>
        <div
          id={panelId}
          role="tabpanel"
          className="chat-panel__body"
          aria-label={CHAT_TAB_LABELS[chat.tab]}
        >
          {chat.tab === 'dm' && (
            <div className="chat-peers" role="group" aria-label="Send to">
              {peers.length === 0 && <p className="chat-panel__info">{NO_PEERS_TEXT}</p>}
              {peers.map((p) => (
                <button
                  key={p.userId}
                  type="button"
                  className="haunted-button chat-peer"
                  data-user-id={p.userId}
                  aria-pressed={chat.dmPeer === p.userId}
                  onClick={() => onSelectPeer(p.userId)}
                >
                  <span>{p.name}</span>
                  <Badge count={chat.peerUnread[p.userId] ?? 0} label="messages" />
                </button>
              ))}
            </div>
          )}
          {key === null ? (
            <p className="chat-panel__info">{CHOOSE_PEER_TEXT}</p>
          ) : (
            <>
              {history === 'loading' && messages.length === 0 && (
                <p className="chat-panel__info">{LOADING_MESSAGES_TEXT}</p>
              )}
              {history === 'failed' && (
                <p className="haunted-form__error chat-panel__history-error">
                  {HISTORY_FAILED_MESSAGE}{' '}
                  <button type="button" className="haunted-button" onClick={onRetryHistory}>
                    Try again
                  </button>
                </p>
              )}
              {messages.length === 0 && history !== 'loading' ? (
                <p className="chat-panel__info">{NO_MESSAGES_TEXT}</p>
              ) : (
                <ol ref={listRef} className="chat-messages" aria-live="polite">
                  {messages.map((m) => (
                    <ChatMessageView
                      key={m.id}
                      message={m}
                      avatar={avatar}
                      timeZone={timeZone}
                      spaceId={spaceId}
                    />
                  ))}
                </ol>
              )}
              <form className="haunted-form chat-form" onSubmit={submit}>
                <label className="visually-hidden" htmlFor={`${id}-input`}>
                  Message
                </label>
                <textarea
                  ref={inputRef}
                  id={`${id}-input`}
                  className="haunted-form__input chat-form__input"
                  rows={2}
                  value={chat.drafts[key] ?? ''}
                  aria-invalid={error !== undefined}
                  aria-describedby={error === undefined ? undefined : errorId}
                  onChange={(e) => onDraft(key, e.target.value)}
                  onKeyDown={(e) => {
                    // Enter sends; Shift+Enter adds a line.
                    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      onSend();
                    }
                  }}
                />
                {showAttach && (
                  <PendingAttachmentChips
                    attachments={pendingFiles}
                    disabled={sending}
                    onRemove={(localId) => onRemoveAttachment?.(key, localId)}
                  />
                )}
                {error !== undefined && (
                  <p id={errorId} className="haunted-form__error" role="alert">
                    {error}
                  </p>
                )}
                <div className="chat-form__actions">
                  {showAttach && (
                    <AttachButton
                      disabled={
                        sending ||
                        pendingFiles.filter((a) => a.status !== 'failed').length >=
                          ATTACHMENT_LIMITS.maxPerMessage
                      }
                      onFiles={(files) => onAttachFiles?.(files)}
                    />
                  )}
                  <WaxSealButton type="submit" disabled={sending} aria-disabled={sending}>
                    Send
                  </WaxSealButton>
                </div>
              </form>
            </>
          )}
        </div>
      </HauntedPanel>
    </div>
  );
}

/** The parts of the ChatCenter the chat chrome uses. */
export interface ChatSource {
  subscribe(listener: () => void): () => void;
  getSnapshot(): ChatCenterSnapshot;
  toggle(): void;
  close(): void;
  selectTab(tab: ChatTab): void;
  selectPeer(peerId: string): void;
  setDraft(key: ConversationKey, text: string): void;
  send(): void;
  retryHistory(): void;
  readonly spaceId?: string;
  addAttachments?(files: readonly AttachmentFile[]): void;
  removeAttachment?(key: ConversationKey, localId: string): void;
}

/** Gives keyboard focus back to the World, so keys move the Avatar again. */
function returnFocusToWorld(): void {
  if (typeof document === 'undefined') return;
  const active = document.activeElement;
  if (active instanceof HTMLElement && active !== document.body) active.blur();
}

/** The Chat_Panel over the World, shown while the chat store says it is open. */
export function ChatPanel({
  chat,
  people,
  avatar,
}: {
  chat: ChatSource;
  people: { subscribe(listener: () => void): () => void; getSnapshot(): RemotePeopleSnapshot };
  avatar: AvatarAssets | null;
}) {
  const snapshot = useSyncExternalStore(chat.subscribe, chat.getSnapshot, chat.getSnapshot);
  const known = useSyncExternalStore(people.subscribe, people.getSnapshot, people.getSnapshot);
  const canUpload = useHasPermission('attachment.upload');
  if (!snapshot.chat.open) return null;
  return (
    <ChatPanelView
      chat={snapshot.chat}
      people={known}
      avatar={avatar}
      {...(chat.spaceId === undefined ? {} : { spaceId: chat.spaceId })}
      canAttach={canUpload && chat.addAttachments !== undefined}
      onAttachFiles={(files) => chat.addAttachments?.(files)}
      onRemoveAttachment={(key, localId) => chat.removeAttachment?.(key, localId)}
      onSelectTab={(tab) => chat.selectTab(tab)}
      onSelectPeer={(peerId) => chat.selectPeer(peerId)}
      onDraft={(key, text) => chat.setDraft(key, text)}
      onSend={() => chat.send()}
      onRetryHistory={() => chat.retryHistory()}
      onClose={() => {
        chat.close();
        returnFocusToWorld();
      }}
    />
  );
}

/** The chat button in the World chrome, with the total unread count while closed. */
export function ChatButtonView({
  open,
  unread,
  onToggle,
}: {
  open: boolean;
  unread: number;
  onToggle(): void;
}) {
  const icon = useImageUrl('icons/chat.png');
  const badge = open ? '' : formatUnread(unread);
  return (
    <button
      type="button"
      className="haunted-button media-controls__toggle chat-button"
      aria-expanded={open}
      aria-label={badge === '' ? 'Chat' : `Chat, ${badge} unread messages`}
      title="Chat"
      onClick={onToggle}
    >
      <span
        aria-hidden="true"
        className="device-toggle__icon"
        style={icon === undefined ? undefined : { backgroundImage: icon }}
      />
      {badge !== '' && (
        <span className="chat-badge chat-button__badge" aria-hidden="true">
          {badge}
        </span>
      )}
    </button>
  );
}

export function ChatButton({ chat }: { chat: ChatSource }) {
  const snapshot = useSyncExternalStore(chat.subscribe, chat.getSnapshot, chat.getSnapshot);
  return (
    <ChatButtonView
      open={snapshot.chat.open}
      unread={totalUnread(snapshot.chat)}
      onToggle={() => {
        const wasOpen = snapshot.chat.open;
        chat.toggle();
        if (wasOpen) returnFocusToWorld();
      }}
    />
  );
}
