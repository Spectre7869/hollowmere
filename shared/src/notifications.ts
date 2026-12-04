/**
 * The notification queue shared by every wax-sealed letter (Req 20.6–20.8, 31.8–31.12).
 *
 * A pure reducer with explicit timestamps: the client keeps the state in React and
 * dispatches `tick` from a timer at `nextNotificationDeadline(state)`.
 *
 * - At most `NOTIFICATION_MAX_VISIBLE` items are visible. A new item becomes visible
 *   when a slot is free; otherwise it joins the end of a FIFO queue, and no visible item
 *   is removed to make room (Req 31.10, 31.11).
 * - A visible item records `shownAt`, when it appeared or its timer last restarted. Only
 *   a `tick` at or after `shownAt + NOTIFICATION_LIFETIME_MS`, or a `dismiss` for its id,
 *   removes it (Req 31.9).
 * - Every removal promotes the queue front in the same reduction, with `shownAt` set to
 *   the event time (Req 31.12).
 * - A `dm` event (dispatched only while the Chat_Panel is closed) for a sender whose
 *   letter is visible or queued increments that letter's `unread` in place; a visible
 *   letter also gets `shownAt = now`, restarting its timer. Otherwise one letter with
 *   `unread = 1` is created and placed like any other notification (Req 20.6, 20.8).
 * - Each item may carry its own `lifetimeMs` (default `NOTIFICATION_LIFETIME_MS`); `tick`
 *   and `nextNotificationDeadline` use it (Req 46.4).
 * - A `ring` event for a ringer whose Ring_Letter is visible or queued updates that
 *   letter's text in place and, when visible, sets `shownAt = now`, restarting its 30 s
 *   timer. Otherwise one letter with `lifetimeMs = RING_LETTER_LIFETIME_MS` and a `go`
 *   action is created and placed like any other notification (Req 46.2, 46.5).
 */

export const NOTIFICATION_MAX_VISIBLE = 3;
export const NOTIFICATION_LIFETIME_MS = 5000;
export const RING_LETTER_LIFETIME_MS = 30000;

export interface AppNotification {
  id: string;
  kind: 'generic' | 'dm' | 'ring' | 'knock' | 'trickortreat';
  text: string;
  /** DM letters only. */
  senderId?: string;
  senderName?: string;
  unread?: number;
  /**
   * Ring letters: the "Go" button walks to `userId`. Knock letters (Req 58.10): the
   * "Knock" button knocks on the Private_Area `areaId`. Trick or Treat letters (Req 59.6):
   * "Treat" and "Trick" answer the knocker `to`.
   */
  action?:
    | { type: 'go'; userId: string }
    | { type: 'knock'; areaId: string }
    /** Trick or Treat letters (Req 59.6): the buttons answer the knocker `to`. */
    | { type: 'trickortreat'; to: string };
  /** How long it stays visible; defaults to `NOTIFICATION_LIFETIME_MS`. */
  lifetimeMs?: number;
  createdAt: number;
  /** Set when it becomes visible, and reset when its timer restarts. */
  shownAt?: number;
}

export interface NotificationQueueState {
  /** At most `NOTIFICATION_MAX_VISIBLE` items, in the order they became visible. */
  visible: AppNotification[];
  /** Waiting items, oldest first. */
  queued: AppNotification[];
}

export type NotificationEvent =
  | { type: 'push'; n: AppNotification; now: number }
  | { type: 'dm'; senderId: string; senderName: string; now: number }
  | { type: 'dismiss'; id: string; now: number }
  | { type: 'tick'; now: number }
  | { type: 'ring'; fromId: string; fromName: string; areaName: string; now: number };

export const INITIAL_NOTIFICATIONS: NotificationQueueState = Object.freeze({
  visible: [],
  queued: [],
}) as NotificationQueueState;

/** The id of the DM letter created for `senderId` at `now`. */
export function dmLetterId(senderId: string, now: number): string {
  return `dm:${senderId}:${now}`;
}

/** The text of a DM letter: the sender's name and the unread count (Req 20.6). */
export function dmLetterText(senderName: string, unread: number): string {
  return `${senderName}: ${unread} unread direct ${unread === 1 ? 'message' : 'messages'}`;
}

/** The text of the letter shown when Follow stops at a Private_Area's door (Req 58.10). */
export function knockOfferText(name: string, areaName: string): string {
  return `${name} is in ${areaName}. Knock?`;
}

/** The id of the Ring_Letter created for `fromId` at `now`. */
export function ringLetterId(fromId: string, now: number): string {
  return `ring:${fromId}:${now}`;
}

/** The text of a Ring_Letter: who invites the User, and to which Area (Req 46.2). */
export function ringLetterText(fromName: string, areaName: string): string {
  const where = areaName === '' ? 'their spot' : areaName;
  return `${fromName} invites you to ${where}`;
}

/** The time at which a visible item expires. */
function expiresAt(n: AppNotification): number {
  return (n.shownAt ?? 0) + (n.lifetimeMs ?? NOTIFICATION_LIFETIME_MS);
}

function promote(
  visible: AppNotification[],
  queued: AppNotification[],
  now: number,
): NotificationQueueState {
  const v = [...visible];
  const q = [...queued];
  while (v.length < NOTIFICATION_MAX_VISIBLE && q.length > 0) {
    v.push({ ...q.shift()!, shownAt: now });
  }
  return { visible: v, queued: q };
}

function place(s: NotificationQueueState, n: AppNotification, now: number): NotificationQueueState {
  // A queued item has no running timer; `shownAt` is set when it becomes visible.
  const item: AppNotification = { ...n };
  delete item.shownAt;
  return promote(s.visible, [...s.queued, item], now);
}

const isLetterFrom = (senderId: string) => (n: AppNotification) =>
  n.kind === 'dm' && n.senderId === senderId;

const isRingFrom = (fromId: string) => (n: AppNotification) =>
  n.kind === 'ring' && n.action?.type === 'go' && n.action.userId === fromId;

export function reduceNotifications(
  s: NotificationQueueState,
  e: NotificationEvent,
): NotificationQueueState {
  switch (e.type) {
    case 'push':
      return place(s, e.n, e.now);
    case 'dm': {
      const bump = (n: AppNotification): AppNotification => {
        const unread = (n.unread ?? 0) + 1;
        return { ...n, unread, text: dmLetterText(n.senderName ?? e.senderName, unread) };
      };
      const match = isLetterFrom(e.senderId);
      const vi = s.visible.findIndex(match);
      if (vi >= 0) {
        const visible = s.visible.map((n, i) => (i === vi ? { ...bump(n), shownAt: e.now } : n));
        return { visible, queued: s.queued };
      }
      const qi = s.queued.findIndex(match);
      if (qi >= 0) {
        return { visible: s.visible, queued: s.queued.map((n, i) => (i === qi ? bump(n) : n)) };
      }
      return place(
        s,
        {
          id: dmLetterId(e.senderId, e.now),
          kind: 'dm',
          text: dmLetterText(e.senderName, 1),
          senderId: e.senderId,
          senderName: e.senderName,
          unread: 1,
          createdAt: e.now,
        },
        e.now,
      );
    }
    case 'dismiss': {
      const visible = s.visible.filter((n) => n.id !== e.id);
      const queued = s.queued.filter((n) => n.id !== e.id);
      if (visible.length === s.visible.length && queued.length === s.queued.length) return s;
      return promote(visible, queued, e.now);
    }
    case 'ring': {
      const text = ringLetterText(e.fromName, e.areaName);
      const match = isRingFrom(e.fromId);
      const vi = s.visible.findIndex(match);
      if (vi >= 0) {
        const visible = s.visible.map((n, i) => (i === vi ? { ...n, text, shownAt: e.now } : n));
        return { visible, queued: s.queued };
      }
      const qi = s.queued.findIndex(match);
      if (qi >= 0) {
        return {
          visible: s.visible,
          queued: s.queued.map((n, i) => (i === qi ? { ...n, text } : n)),
        };
      }
      return place(
        s,
        {
          id: ringLetterId(e.fromId, e.now),
          kind: 'ring',
          text,
          action: { type: 'go', userId: e.fromId },
          lifetimeMs: RING_LETTER_LIFETIME_MS,
          createdAt: e.now,
        },
        e.now,
      );
    }
    case 'tick': {
      const visible = s.visible.filter((n) => n.shownAt === undefined || e.now < expiresAt(n));
      if (visible.length === s.visible.length) return s;
      return promote(visible, s.queued, e.now);
    }
  }
}

/** When the next visible item expires (ms), or null when nothing is visible. */
export function nextNotificationDeadline(s: NotificationQueueState): number | null {
  let next: number | null = null;
  for (const n of s.visible) {
    const at = expiresAt(n);
    if (next === null || at < next) next = at;
  }
  return next;
}
