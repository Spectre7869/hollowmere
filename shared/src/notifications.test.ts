import { describe, expect, it } from 'vitest';
import {
  INITIAL_NOTIFICATIONS,
  NOTIFICATION_LIFETIME_MS,
  NOTIFICATION_MAX_VISIBLE,
  dmLetterText,
  nextNotificationDeadline,
  reduceNotifications,
  type AppNotification,
  type NotificationEvent,
  type NotificationQueueState,
} from './notifications';

const note = (id: string, createdAt = 0): AppNotification => ({
  id,
  kind: 'generic',
  text: `note ${id}`,
  createdAt,
});

const run = (events: NotificationEvent[], s: NotificationQueueState = INITIAL_NOTIFICATIONS) =>
  events.reduce(reduceNotifications, s);

const ids = (list: AppNotification[]) => list.map((n) => n.id);

describe('reduceNotifications', () => {
  it('shows a pushed notification at once, stamped with shownAt', () => {
    const s = run([{ type: 'push', n: note('a'), now: 10 }]);
    expect(s.visible).toEqual([{ ...note('a'), shownAt: 10 }]);
    expect(s.queued).toEqual([]);
  });

  it('shows at most 3 and queues the rest FIFO without evicting (Req 31.10, 31.11)', () => {
    const s = run(
      ['a', 'b', 'c', 'd', 'e'].map((id, i) => ({ type: 'push', n: note(id), now: i })),
    );
    expect(NOTIFICATION_MAX_VISIBLE).toBe(3);
    expect(ids(s.visible)).toEqual(['a', 'b', 'c']);
    expect(ids(s.queued)).toEqual(['d', 'e']);
    expect(s.queued.every((n) => n.shownAt === undefined)).toBe(true);
  });

  it('promotes the queue front in the same reduction on dismiss (Req 31.12)', () => {
    const full = run(['a', 'b', 'c', 'd'].map((id) => ({ type: 'push', n: note(id), now: 0 })));
    const s = reduceNotifications(full, { type: 'dismiss', id: 'b', now: 700 });
    expect(ids(s.visible)).toEqual(['a', 'c', 'd']);
    expect(s.visible[2]!.shownAt).toBe(700);
    expect(s.queued).toEqual([]);
  });

  it('dismisses a queued notification without touching the visible ones', () => {
    const full = run(['a', 'b', 'c', 'd'].map((id) => ({ type: 'push', n: note(id), now: 0 })));
    const s = reduceNotifications(full, { type: 'dismiss', id: 'd', now: 1 });
    expect(ids(s.visible)).toEqual(['a', 'b', 'c']);
    expect(s.queued).toEqual([]);
    expect(reduceNotifications(s, { type: 'dismiss', id: 'zz', now: 2 })).toBe(s);
  });

  it('removes an item only on a tick at or after shownAt + 5 s (Req 31.9)', () => {
    const s = run([
      { type: 'push', n: note('a'), now: 0 },
      { type: 'push', n: note('b'), now: 1000 },
    ]);
    expect(reduceNotifications(s, { type: 'tick', now: NOTIFICATION_LIFETIME_MS - 1 })).toBe(s);
    const after = reduceNotifications(s, { type: 'tick', now: NOTIFICATION_LIFETIME_MS });
    expect(ids(after.visible)).toEqual(['b']);
    expect(nextNotificationDeadline(after)).toBe(1000 + NOTIFICATION_LIFETIME_MS);
    expect(nextNotificationDeadline(INITIAL_NOTIFICATIONS)).toBeNull();
  });

  it('promotes queued items on tick, with shownAt at the tick time', () => {
    const full = run(
      ['a', 'b', 'c', 'd', 'e'].map((id) => ({ type: 'push', n: note(id), now: 0 })),
    );
    const s = reduceNotifications(full, { type: 'tick', now: 5000 });
    expect(ids(s.visible)).toEqual(['d', 'e']);
    expect(s.visible.map((n) => n.shownAt)).toEqual([5000, 5000]);
  });
});

describe('DM letters in reduceNotifications (Req 20.6, 20.8)', () => {
  const dm = (senderId: string, now: number): NotificationEvent => ({
    type: 'dm',
    senderId,
    senderName: senderId.toUpperCase(),
    now,
  });

  it('creates one letter with unread 1 for a new sender', () => {
    const s = run([dm('ada', 5)]);
    expect(s.visible).toHaveLength(1);
    expect(s.visible[0]).toMatchObject({
      kind: 'dm',
      senderId: 'ada',
      senderName: 'ADA',
      unread: 1,
      shownAt: 5,
      text: dmLetterText('ADA', 1),
    });
  });

  it('increments a visible letter in place and restarts its timer', () => {
    const s = run([dm('ada', 0), { type: 'push', n: note('x'), now: 1 }, dm('ada', 4000)]);
    expect(s.visible.map((n) => n.senderId ?? n.id)).toEqual(['ada', 'x']);
    expect(s.visible[0]).toMatchObject({ unread: 2, shownAt: 4000 });
    // The restarted timer keeps it past its first 5 s.
    const later = reduceNotifications(s, { type: 'tick', now: 5000 });
    expect(later.visible[0]!.senderId).toBe('ada');
    expect(reduceNotifications(later, { type: 'tick', now: 9000 }).visible).toHaveLength(0);
  });

  it('increments a queued letter in place, leaving it unstamped', () => {
    const s = run([
      ...['a', 'b', 'c'].map((id): NotificationEvent => ({ type: 'push', n: note(id), now: 0 })),
      dm('bo', 1),
      { type: 'push', n: note('d'), now: 2 },
      dm('bo', 3),
      dm('bo', 4),
    ]);
    expect(ids(s.visible)).toEqual(['a', 'b', 'c']);
    expect(s.queued.map((n) => n.senderId ?? n.id)).toEqual(['bo', 'd']);
    expect(s.queued[0]).toMatchObject({ unread: 3, text: dmLetterText('BO', 3) });
    expect(s.queued[0]!.shownAt).toBeUndefined();
  });

  it('creates a fresh letter after the previous one for that sender was dismissed', () => {
    const first = run([dm('ada', 0)]);
    const s = run([{ type: 'dismiss', id: first.visible[0]!.id, now: 10 }, dm('ada', 20)], first);
    expect(s.visible).toHaveLength(1);
    expect(s.visible[0]).toMatchObject({ unread: 1, shownAt: 20 });
    expect(s.visible[0]!.id).not.toBe(first.visible[0]!.id);
  });
});
