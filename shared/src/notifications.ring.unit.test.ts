import { describe, expect, it } from 'vitest';
import {
  INITIAL_NOTIFICATIONS,
  NOTIFICATION_LIFETIME_MS,
  RING_LETTER_LIFETIME_MS,
  nextNotificationDeadline,
  reduceNotifications,
  ringLetterText,
  type AppNotification,
  type NotificationEvent,
  type NotificationQueueState,
} from './notifications';

const note = (id: string): AppNotification => ({
  id,
  kind: 'generic',
  text: `note ${id}`,
  createdAt: 0,
});
const push = (id: string, now = 0): NotificationEvent => ({ type: 'push', n: note(id), now });
const ring = (fromId: string, now: number, areaName = 'Lobby'): NotificationEvent => ({
  type: 'ring',
  fromId,
  fromName: fromId.toUpperCase(),
  areaName,
  now,
});

const run = (events: NotificationEvent[], s: NotificationQueueState = INITIAL_NOTIFICATIONS) =>
  events.reduce(reduceNotifications, s);
const ids = (list: AppNotification[]) =>
  list.map((n) => (n.kind === 'ring' && n.action?.type === 'go' ? n.action.userId : n.id));

describe('Ring letters in reduceNotifications (Req 46.2, 46.4, 46.5)', () => {
  it('creates a ring letter with a Go action and a 30-second lifetime', () => {
    const s = run([ring('ada', 100)]);
    expect(RING_LETTER_LIFETIME_MS).toBe(30000);
    expect(s.visible).toEqual([
      {
        id: 'ring:ada:100',
        kind: 'ring',
        text: 'ADA invites you to Lobby',
        action: { type: 'go', userId: 'ada' },
        lifetimeMs: RING_LETTER_LIFETIME_MS,
        createdAt: 100,
        shownAt: 100,
      },
    ]);
    expect(nextNotificationDeadline(s)).toBe(100 + RING_LETTER_LIFETIME_MS);
    expect(reduceNotifications(s, { type: 'tick', now: 100 + NOTIFICATION_LIFETIME_MS })).toBe(s);
    expect(reduceNotifications(s, { type: 'tick', now: 100 + 29999 })).toBe(s);
    expect(reduceNotifications(s, { type: 'tick', now: 100 + 30000 }).visible).toEqual([]);
  });

  it('says "their spot" when the Area name is empty', () => {
    expect(ringLetterText('Ada', '')).toBe('Ada invites you to their spot');
    expect(run([ring('ada', 0, '')]).visible[0]!.text).toBe('ADA invites you to their spot');
  });

  it('keeps one letter per ringer, updating its text in place', () => {
    const s = run([ring('ada', 0), push('x', 1), ring('bo', 2), ring('ada', 3, 'Lounge')]);
    expect(ids(s.visible)).toEqual(['ada', 'x', 'bo']);
    expect(s.visible[0]).toMatchObject({ id: 'ring:ada:0', text: 'ADA invites you to Lounge' });
    expect(s.queued).toEqual([]);
  });

  it('restarts a visible letter timer on a repeat ring', () => {
    const s = run([ring('ada', 0), ring('ada', 20000)]);
    expect(s.visible[0]!.shownAt).toBe(20000);
    expect(nextNotificationDeadline(s)).toBe(50000);
    expect(reduceNotifications(s, { type: 'tick', now: 30000 })).toBe(s);
    expect(reduceNotifications(s, { type: 'tick', now: 50000 }).visible).toEqual([]);
  });

  it('keeps ordinary letters at 5 seconds beside a ring letter', () => {
    const s = run([ring('ada', 0), push('x', 0)]);
    expect(nextNotificationDeadline(s)).toBe(NOTIFICATION_LIFETIME_MS);
    const after = reduceNotifications(s, { type: 'tick', now: NOTIFICATION_LIFETIME_MS });
    expect(ids(after.visible)).toEqual(['ada']);
    expect(nextNotificationDeadline(after)).toBe(RING_LETTER_LIFETIME_MS);
  });

  it('queues a ring letter FIFO behind 3 visible ones and promotes it with a fresh timer', () => {
    let s = run([push('a'), push('b'), push('c'), ring('ada', 1), push('d', 2)]);
    expect(ids(s.visible)).toEqual(['a', 'b', 'c']);
    expect(ids(s.queued)).toEqual(['ada', 'd']);
    expect(s.queued[0]!.shownAt).toBeUndefined();

    // A repeat ring while queued updates the text and keeps its place, unstamped.
    s = reduceNotifications(s, ring('ada', 3, 'Lounge'));
    expect(ids(s.queued)).toEqual(['ada', 'd']);
    expect(s.queued[0]).toMatchObject({ text: 'ADA invites you to Lounge' });
    expect(s.queued[0]!.shownAt).toBeUndefined();

    s = reduceNotifications(s, { type: 'dismiss', id: 'b', now: 1000 });
    expect(ids(s.visible)).toEqual(['a', 'c', 'ada']);
    expect(s.visible[2]!.shownAt).toBe(1000);
    expect(ids(s.queued)).toEqual(['d']);

    s = reduceNotifications(s, { type: 'tick', now: NOTIFICATION_LIFETIME_MS });
    expect(ids(s.visible)).toEqual(['ada', 'd']);
    expect(nextNotificationDeadline(s)).toBe(2 * NOTIFICATION_LIFETIME_MS);
    s = reduceNotifications(s, { type: 'tick', now: 2 * NOTIFICATION_LIFETIME_MS });
    expect(ids(s.visible)).toEqual(['ada']);
    expect(nextNotificationDeadline(s)).toBe(1000 + RING_LETTER_LIFETIME_MS);
  });

  it('creates a fresh ring letter after the previous one was dismissed', () => {
    const first = run([ring('ada', 0)]);
    const s = run([{ type: 'dismiss', id: 'ring:ada:0', now: 5 }, ring('ada', 9)], first);
    expect(s.visible.map((n) => n.id)).toEqual(['ring:ada:9']);
  });
});
