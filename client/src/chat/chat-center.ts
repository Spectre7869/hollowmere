/**
 * The Chat_Panel's store and the notification center (Req 19, 20, 31.8–31.12): a React
 * external store (`subscribe`/`getSnapshot`) fed by the bus, holding the pure chat state
 * (`reduceChat`) and the shared notification queue (`reduceNotifications`).
 *
 * - `chat:message` and `chat:rejected` from the SpaceConnection go to the chat reducer.
 *   A Direct_Message from another User while the panel is closed also goes to the
 *   notification queue as a `dm` event, which groups letters by sender (Req 20.6, 20.8).
 * - avatar:rejected, media:notice, and world:notice become generic letters in the same
 *   queue, so every notification follows the same rules (at most 3 visible, 5 s, FIFO).
 * - Quick interactions: `wave:received` and `knock:heard` become generic letters, and
 *   `knock:result` a short message for the knocker. `ring:received` is the `ring` event,
 *   one 30 s Ring_Letter per ringer, whose "Go" emits `ring:go` (Req 44 to 46).
 * - Sends go out as `chat:send` with a fresh clientId. A send with no answer within
 *   `CHAT_SEND_TIMEOUT_MS` is reported as not sent, keeping the typed text (Req 19.11).
 * - Everyone history loads when that tab is shown, and a DM conversation's history when it
 *   is selected, each once per session unless a failed load is retried (Req 19.8).
 * - A single timer dispatches `tick` at the earliest visible notification's deadline.
 */
import {
  INITIAL_NOTIFICATIONS,
  knockOfferText,
  nextNotificationDeadline,
  reduceNotifications,
  type AppNotification,
  type NotificationEvent,
  type NotificationQueueState,
  type TrickOrTreatChoice,
} from '@hollowmere/shared';
import type { ClientEvents, EventBus, Unsubscribe } from '../bus';
import {
  conversationTakesAttachments,
  takeAttachmentFiles,
  uploadAttachmentFile,
  xhrUploadTransport,
  type AttachmentFile,
  type UploadTransport,
} from './attachments-upload';
import type { FetchChatHistory, HistoryTarget } from './chat-api';
import {
  beginSend,
  currentKey,
  initialChatState,
  reduceChat,
  type ChatAction,
  type ChatState,
  type ChatTab,
  type ConversationKey,
} from './chat-state';

/** How long a send may wait for its delivery or rejection before it counts as not sent. */
export const CHAT_SEND_TIMEOUT_MS = 10_000;

/** Shown as a DM letter's sender when the delivery carries no name. */
export const UNKNOWN_SENDER = 'Visitor';

/** The Wave letter (Req 44.1). */
export function waveLetterText(fromName: string): string {
  return `${fromName || UNKNOWN_SENDER} waved at you`;
}

/** A Knock letter with Treat and Trick stays this long (Req 59.6). */
export const TRICK_OR_TREAT_LETTER_MS = 15_000;

/** The Knock letter for the Users inside the knocked Private_Area (Req 45.3). */
export function knockLetterText(name: string, areaName: string): string {
  return `${name || UNKNOWN_SENDER} is knocking on ${areaName}`;
}

/** Shown to the knocker on `knock:result` (Req 45.4). */
export const KNOCK_UNHEARD_MESSAGE = 'Nobody inside can hear the knock.';

/** The knocker's message: who heard the knock (Req 45.4). */
export function knockResultText(areaName: string, delivered: number): string {
  return delivered === 0 ? KNOCK_UNHEARD_MESSAGE : `You knocked on ${areaName}.`;
}

export interface ChatCenterSnapshot {
  chat: ChatState;
  notifications: NotificationQueueState;
}

export interface ChatTimers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

const DEFAULT_TIMERS: ChatTimers = {
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export interface ChatCenterOptions {
  bus: EventBus<ClientEvents>;
  spaceId: string;
  localUserId: string;
  fetchHistory: FetchChatHistory;
  /** Wall clock (epoch ms) for notification timers; defaults to `Date.now`. */
  now?: () => number;
  timers?: ChatTimers;
  /** Sends Attachment uploads; defaults to XMLHttpRequest with upload progress. */
  uploadTransport?: UploadTransport;
}

function historyTarget(key: ConversationKey): HistoryTarget | null {
  if (key === 'everyone') return { channel: 'everyone' };
  if (key.startsWith('dm:')) return { dm: key.slice(3) };
  return null;
}

export class ChatCenter {
  private snapshot: ChatCenterSnapshot;
  private readonly listeners = new Set<() => void>();
  private readonly unsubscribers: Unsubscribe[] = [];
  private readonly sendTimers = new Map<string, unknown>();
  private noteTimer: unknown = null;
  private noteDeadline: number | null = null;
  private nextClientId = 0;
  private nextNoticeId = 0;
  private nextAttachmentId = 0;
  private readonly uploads = new Map<string, AbortController>();
  private stopped = false;
  private readonly now: () => number;
  private readonly timers: ChatTimers;

  constructor(private readonly options: ChatCenterOptions) {
    this.now = options.now ?? (() => Date.now());
    this.timers = options.timers ?? DEFAULT_TIMERS;
    this.snapshot = {
      chat: initialChatState(options.localUserId),
      notifications: INITIAL_NOTIFICATIONS,
    };
  }

  start(): void {
    if (this.unsubscribers.length > 0) return;
    const { bus } = this.options;
    this.unsubscribers.push(
      bus.on('chat:message', (message) => {
        this.settle(message.clientId);
        const panelClosed = !this.snapshot.chat.open;
        this.dispatch({ type: 'received', message });
        if (
          message.channel === 'dm' &&
          message.senderId !== this.options.localUserId &&
          panelClosed
        ) {
          this.notify({
            type: 'dm',
            senderId: message.senderId,
            senderName: message.senderName || UNKNOWN_SENDER,
            now: this.now(),
          });
        }
      }),
      bus.on('chat:rejected', (rejection) => {
        this.settle(rejection.clientId);
        this.dispatch({ type: 'rejected', rejection });
      }),
      // World, media, and look-rejection notices are letters in the same queue (Req 31.8).
      bus.on('avatar:rejected', (e) => this.pushNotice(e.message)),
      bus.on('media:notice', (e) => this.pushNotice(e.message)),
      bus.on('world:notice', (e) => this.pushNotice(e.message)),
      // A denied request shows the server's own message as a letter (Req 35.4); a `dnd`
      // denial of a Wave or Ring says the target cannot be disturbed (Req 44.3, 46.3).
      bus.on('action:denied', (e) => this.pushNotice(e.message)),
      // Quick interactions (Req 44.1, 45.3, 45.4, 46.2).
      bus.on('wave:received', (e) => this.pushNotice(waveLetterText(e.fromName))),
      // Follow stopped at a private room's door: offer a Knock (Req 58.10).
      bus.on('follow:door', (e) =>
        this.pushNotification({
          id: `knock-offer:${++this.nextNoticeId}`,
          kind: 'knock',
          text: knockOfferText(e.name, e.areaId),
          action: { type: 'knock', areaId: e.areaId },
        }),
      ),
      // The Knock letter inside the room answers with Treat or Trick (Req 45.3, 59.6).
      bus.on('knock:heard', (e) =>
        this.pushNotification({
          id: `knock-heard:${++this.nextNoticeId}`,
          kind: 'trickortreat',
          text: knockLetterText(e.name, e.areaId),
          action: { type: 'trickortreat', to: e.userId },
          lifetimeMs: TRICK_OR_TREAT_LETTER_MS,
        }),
      ),
      bus.on('knock:result', (e) => this.pushNotice(knockResultText(e.areaId, e.delivered))),
      bus.on('ring:received', (e) =>
        this.notify({
          type: 'ring',
          fromId: e.fromId,
          fromName: e.fromName || UNKNOWN_SENDER,
          areaName: e.areaName,
          now: this.now(),
        }),
      ),
    );
  }

  stop(): void {
    this.stopped = true;
    for (const unsubscribe of this.unsubscribers.splice(0)) unsubscribe();
    for (const handle of this.sendTimers.values()) this.timers.clearTimeout(handle);
    this.sendTimers.clear();
    for (const upload of this.uploads.values()) upload.abort();
    this.uploads.clear();
    if (this.noteTimer !== null) this.timers.clearTimeout(this.noteTimer);
    this.noteTimer = null;
    this.listeners.clear();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): ChatCenterSnapshot => this.snapshot;

  open(): void {
    this.dispatch({ type: 'open' });
    this.ensureHistory();
  }

  close(): void {
    this.dispatch({ type: 'close' });
  }

  toggle(): void {
    if (this.snapshot.chat.open) this.close();
    else this.open();
  }

  selectTab(tab: ChatTab): void {
    this.dispatch({ type: 'select-tab', tab });
    this.ensureHistory();
  }

  selectPeer(peerId: string): void {
    this.dispatch({ type: 'select-peer', peerId });
    this.ensureHistory();
  }

  setDraft(key: ConversationKey, text: string): void {
    this.dispatch({ type: 'draft', key, text });
  }

  /** Sends the current draft, or shows why it cannot be sent (Req 19.6). */
  send(): void {
    const clientId = `c${++this.nextClientId}-${this.now()}`;
    const { state, request } = beginSend(this.snapshot.chat, clientId);
    this.set({ ...this.snapshot, chat: state });
    if (request === null) return;
    this.sendTimers.set(
      clientId,
      this.timers.setTimeout(() => {
        this.sendTimers.delete(clientId);
        this.dispatch({ type: 'send-timeout', clientId });
      }, CHAT_SEND_TIMEOUT_MS),
    );
    this.options.bus.emit('chat:send', request);
  }

  /** The Space whose Attachments this chat uploads and links to. */
  get spaceId(): string {
    return this.options.spaceId;
  }

  /**
   * Uploads picked files to the current conversation's next message (Req 54.1). Files past
   * the 3-per-message limit are dropped with the limit text; Nearby takes none. Each file
   * becomes a pending chip that shows its progress, then is done or shows its error.
   */
  addAttachments(files: readonly AttachmentFile[]): void {
    const key = currentKey(this.snapshot.chat);
    if (key === null || !conversationTakesAttachments(key) || files.length === 0) return;
    const { accepted, overLimit } = takeAttachmentFiles(
      this.snapshot.chat.attachments[key] ?? [],
      files,
    );
    if (overLimit) this.dispatch({ type: 'attachment-limit', key });
    for (const file of accepted) {
      const localId = `a${++this.nextAttachmentId}`;
      this.dispatch({
        type: 'attachment-added',
        key,
        item: { localId, name: file.name, size: file.size, status: 'uploading', progress: 0 },
      });
      const controller = new AbortController();
      this.uploads.set(localId, controller);
      void uploadAttachmentFile(file, {
        spaceId: this.options.spaceId,
        transport: this.options.uploadTransport ?? xhrUploadTransport,
        signal: controller.signal,
        onProgress: (progress) => {
          if (!controller.signal.aborted)
            this.dispatch({ type: 'attachment-progress', key, localId, progress });
        },
      }).then((result) => {
        this.uploads.delete(localId);
        if (controller.signal.aborted) return;
        this.dispatch(
          result.ok
            ? { type: 'attachment-uploaded', key, localId, info: result.value }
            : { type: 'attachment-failed', key, localId, error: result.error.message },
        );
      });
    }
  }

  /** Removes a pending chip before sending, stopping its upload if it is still running. */
  removeAttachment(key: ConversationKey, localId: string): void {
    this.uploads.get(localId)?.abort();
    this.uploads.delete(localId);
    this.dispatch({ type: 'attachment-removed', key, localId });
  }

  /** Loads the current conversation's history again after a failure. */
  retryHistory(): void {
    const key = currentKey(this.snapshot.chat);
    if (key !== null) this.loadHistory(key);
  }

  /** Shows a plain-text notice as a letter. */
  private pushNotice(text: string): void {
    this.pushNotification({ id: `notice:${++this.nextNoticeId}`, kind: 'generic', text });
  }

  /** Shows a generic notification letter (Req 31.8); reused by later chrome. */
  pushNotification(n: Omit<AppNotification, 'createdAt' | 'shownAt'>): void {
    const now = this.now();
    this.notify({ type: 'push', n: { ...n, createdAt: now }, now });
  }

  /**
   * Activates a letter: a DM letter opens the Chat_Panel on the Direct messages tab with
   * its sender selected (Req 20.7). Every letter is dismissed.
   */
  activateNotification(id: string): void {
    const n = this.snapshot.notifications.visible.find((v) => v.id === id);
    this.dismissNotification(id);
    if (n?.kind === 'dm' && n.senderId !== undefined) {
      this.openDirect(n.senderId);
    }
  }

  /**
   * Opens the Chat_Panel on the Direct messages tab with peerId selected and loads the
   * conversation's history (Req 22.12), as the People_Panel's Message action does.
   */
  openDirect(peerId: string): void {
    this.dispatch({ type: 'open-dm', peerId });
    this.ensureHistory();
  }

  /**
   * "Treat" or "Trick" on a Knock letter (Req 59.6): dismisses the letter and answers the
   * knocker. Any other letter is left alone.
   */
  trickOrTreatNotification(id: string, choice: TrickOrTreatChoice): void {
    const { visible, queued } = this.snapshot.notifications;
    const n = [...visible, ...queued].find((v) => v.id === id);
    if (n?.kind !== 'trickortreat' || n.action?.type !== 'trickortreat') return;
    const to = n.action.to;
    this.dismissNotification(id);
    this.options.bus.emit('trickortreat:send', { to, choice });
  }

  /**
   * "Go" on a Ring_Letter (Req 46.6): dismisses the letter, then emits `ring:go` for the
   * ringer so the Movement_Controller walks there. "Knock" on a Knock letter dismisses it
   * and emits `knock:send` (Req 58.10). Any other letter is left alone.
   */
  goNotification(id: string): void {
    const { visible, queued } = this.snapshot.notifications;
    const n = [...visible, ...queued].find((v) => v.id === id);
    // A Knock letter's button sends the existing Knock (Req 45.2, 58.10).
    if (n?.kind === 'knock' && n.action?.type === 'knock') {
      const areaId = n.action.areaId;
      this.dismissNotification(id);
      this.options.bus.emit('knock:send', { areaId });
      return;
    }
    if (n?.kind !== 'ring' || n.action?.type !== 'go') return;
    const userId = n.action.userId;
    this.dismissNotification(id);
    this.options.bus.emit('ring:go', { userId });
  }

  /** Dismisses a letter by click or Escape (Req 31.9). */
  dismissNotification(id: string): void {
    this.notify({ type: 'dismiss', id, now: this.now() });
  }

  private ensureHistory(): void {
    const s = this.snapshot.chat;
    const key = currentKey(s);
    if (!s.open || key === null || s.history[key] !== undefined) return;
    this.loadHistory(key);
  }

  private loadHistory(key: ConversationKey): void {
    const target = historyTarget(key);
    if (target === null || this.snapshot.chat.history[key] === 'loading') return;
    this.dispatch({ type: 'history-loading', key });
    void this.options.fetchHistory(this.options.spaceId, target).then(
      (result) => {
        if (this.stopped) return;
        this.dispatch(
          result.ok
            ? { type: 'history-loaded', key, messages: result.value }
            : { type: 'history-failed', key },
        );
      },
      () => {
        if (!this.stopped) this.dispatch({ type: 'history-failed', key });
      },
    );
  }

  private settle(clientId: string | undefined): void {
    if (clientId === undefined) return;
    const handle = this.sendTimers.get(clientId);
    if (handle === undefined) return;
    this.timers.clearTimeout(handle);
    this.sendTimers.delete(clientId);
  }

  private dispatch(action: ChatAction): void {
    const chat = reduceChat(this.snapshot.chat, action);
    if (chat !== this.snapshot.chat) this.set({ ...this.snapshot, chat });
  }

  private notify(event: NotificationEvent): void {
    const notifications = reduceNotifications(this.snapshot.notifications, event);
    if (notifications !== this.snapshot.notifications)
      this.set({ ...this.snapshot, notifications });
    this.schedule();
  }

  /** Keeps one timer at the earliest visible deadline (rescheduled when it changes). */
  private schedule(): void {
    if (this.stopped) return;
    const deadline = nextNotificationDeadline(this.snapshot.notifications);
    if (deadline === this.noteDeadline) return;
    if (this.noteTimer !== null) this.timers.clearTimeout(this.noteTimer);
    this.noteTimer = null;
    this.noteDeadline = deadline;
    if (deadline === null) return;
    this.noteTimer = this.timers.setTimeout(
      () => {
        this.noteTimer = null;
        this.noteDeadline = null;
        this.notify({ type: 'tick', now: Math.max(this.now(), deadline) });
      },
      Math.max(0, deadline - this.now()),
    );
  }

  private set(next: ChatCenterSnapshot): void {
    if (this.stopped) return;
    this.snapshot = next;
    for (const listener of [...this.listeners]) listener();
  }
}
