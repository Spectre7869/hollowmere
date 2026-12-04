import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  INITIAL_NOTIFICATIONS,
  NOTIFICATION_LIFETIME_MS,
  NOTIFICATION_MAX_VISIBLE,
  RING_LETTER_LIFETIME_MS,
  nextNotificationDeadline,
  reduceNotifications,
  type AppNotification,
  type NotificationEvent,
  type NotificationQueueState,
} from './notifications';

// ---------------------------------------------------------------------------
// Frozen copy of the P0 reducer (before Ring letters), used as the oracle for
// sequences with no `ring` event. Do not update it along with notifications.ts.
// ---------------------------------------------------------------------------
const P0 = (() => {
  const MAX_VISIBLE = 3;
  const LIFETIME_MS = 5000;

  interface Note {
    id: string;
    kind: 'generic' | 'dm';
    text: string;
    senderId?: string;
    senderName?: string;
    unread?: number;
    createdAt: number;
    shownAt?: number;
  }

  interface State {
    visible: Note[];
    queued: Note[];
  }

  type Event =
    | { type: 'push'; n: Note; now: number }
    | { type: 'dm'; senderId: string; senderName: string; now: number }
    | { type: 'dismiss'; id: string; now: number }
    | { type: 'tick'; now: number };

  const INITIAL: State = Object.freeze({ visible: [], queued: [] }) as State;

  function dmLetterId(senderId: string, now: number): string {
    return `dm:${senderId}:${now}`;
  }

  function dmLetterText(senderName: string, unread: number): string {
    return `${senderName}: ${unread} unread direct ${unread === 1 ? 'message' : 'messages'}`;
  }

  function promote(visible: Note[], queued: Note[], now: number): State {
    const v = [...visible];
    const q = [...queued];
    while (v.length < MAX_VISIBLE && q.length > 0) {
      v.push({ ...q.shift()!, shownAt: now });
    }
    return { visible: v, queued: q };
  }

  function place(s: State, n: Note, now: number): State {
    const item: Note = { ...n };
    delete item.shownAt;
    return promote(s.visible, [...s.queued, item], now);
  }

  const isLetterFrom = (senderId: string) => (n: Note) =>
    n.kind === 'dm' && n.senderId === senderId;

  function reduce(s: State, e: Event): State {
    switch (e.type) {
      case 'push':
        return place(s, e.n, e.now);
      case 'dm': {
        const bump = (n: Note): Note => {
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
      case 'tick': {
        const visible = s.visible.filter(
          (n) => n.shownAt === undefined || e.now < n.shownAt + LIFETIME_MS,
        );
        if (visible.length === s.visible.length) return s;
        return promote(visible, s.queued, e.now);
      }
    }
  }

  function deadline(s: State): number | null {
    let next: number | null = null;
    for (const n of s.visible) {
      const at = (n.shownAt ?? 0) + LIFETIME_MS;
      if (next === null || at < next) next = at;
    }
    return next;
  }

  return { INITIAL, reduce, deadline };
})();
type P0Event = Parameters<typeof P0.reduce>[1];

// ---------------------------------------------------------------------------
// Generators: abstract steps, materialized against the running state so that
// dismiss targets existing letters most of the time.
// ---------------------------------------------------------------------------
type Step =
  | { kind: 'push'; dt: number }
  | { kind: 'dm'; dt: number; sender: number }
  | { kind: 'ring'; dt: number; ringer: number; area: number }
  | { kind: 'dismiss'; dt: number; pick: number }
  | { kind: 'tick'; dt: number };

const SENDERS = ['ada', 'bo', 'cy'];
const RINGERS = ['ada', 'bo', 'cy', 'dee'];
const AREAS = ['', 'Lobby', 'The Library'];

const dtArb = fc.oneof(
  fc.constant(0),
  fc.integer({ min: 1, max: 6000 }),
  fc.integer({ min: 20000, max: 35000 }),
);

const baseStepArb: fc.Arbitrary<Step> = fc.oneof(
  fc.record({ kind: fc.constant('push' as const), dt: dtArb }),
  fc.record({
    kind: fc.constant('dm' as const),
    dt: dtArb,
    sender: fc.nat(SENDERS.length - 1),
  }),
  fc.record({ kind: fc.constant('dismiss' as const), dt: dtArb, pick: fc.nat(8) }),
  fc.record({ kind: fc.constant('tick' as const), dt: dtArb }),
);

const ringStepArb: fc.Arbitrary<Step> = fc.record({
  kind: fc.constant('ring' as const),
  dt: dtArb,
  ringer: fc.nat(RINGERS.length - 1),
  area: fc.nat(AREAS.length - 1),
});

const withRingArb = fc.array(fc.oneof(baseStepArb, ringStepArb, ringStepArb), {
  minLength: 1,
  maxLength: 40,
});
const noRingArb = fc.array(baseStepArb, { minLength: 1, maxLength: 40 });

function materialize(
  step: Step,
  s: NotificationQueueState,
  now: number,
  index: number,
): NotificationEvent {
  switch (step.kind) {
    case 'push':
      return {
        type: 'push',
        n: { id: `n${index}`, kind: 'generic', text: `note ${index}`, createdAt: now },
        now,
      };
    case 'dm': {
      const id = SENDERS[step.sender]!;
      return { type: 'dm', senderId: id, senderName: id.toUpperCase(), now };
    }
    case 'ring': {
      const id = RINGERS[step.ringer]!;
      return {
        type: 'ring',
        fromId: id,
        fromName: id.toUpperCase(),
        areaName: AREAS[step.area]!,
        now,
      };
    }
    case 'dismiss': {
      const all = [...s.visible, ...s.queued];
      const target = step.pick < all.length ? all[step.pick]!.id : 'missing';
      return { type: 'dismiss', id: target, now };
    }
    case 'tick':
      return { type: 'tick', now };
  }
}

const expectedLifetime = (n: AppNotification) =>
  n.kind === 'ring' ? RING_LETTER_LIFETIME_MS : NOTIFICATION_LIFETIME_MS;

const ringerOf = (n: AppNotification) =>
  n.kind === 'ring' && n.action?.type === 'go' ? n.action.userId : undefined;

describe('Ring letters in the notification reducer', () => {
  // Feature: hollowmere, Property 66: Ring letters in the notification reducer
  // **Validates: Requirements 46.4, 46.5, 31.9, 31.10, 31.11, 31.12**
  it('keeps the 3-visible limit, per-letter lifetimes, and one ring letter per ringer', () => {
    fc.assert(
      fc.property(withRingArb, (steps) => {
        let s = INITIAL_NOTIFICATIONS;
        let now = 0;
        steps.forEach((step, i) => {
          now += step.dt;
          const e = materialize(step, s, now, i);
          const next = reduceNotifications(s, e);

          // At most 3 visible; every visible letter is stamped, every queued one is not.
          expect(next.visible.length).toBeLessThanOrEqual(NOTIFICATION_MAX_VISIBLE);
          expect(next.visible.every((n) => n.shownAt !== undefined)).toBe(true);
          expect(next.queued.every((n) => n.shownAt === undefined)).toBe(true);
          // The queue only waits while every slot is taken.
          if (next.queued.length > 0) expect(next.visible).toHaveLength(NOTIFICATION_MAX_VISIBLE);

          // Per-letter lifetime: 30 s for ring letters, 5 s for every other letter.
          for (const n of [...next.visible, ...next.queued]) {
            expect(n.lifetimeMs ?? NOTIFICATION_LIFETIME_MS).toBe(expectedLifetime(n));
          }

          // One ring letter per ringer across visible and queued.
          const ringers = [...next.visible, ...next.queued]
            .map(ringerOf)
            .filter((r): r is string => r !== undefined);
          expect(new Set(ringers).size).toBe(ringers.length);

          const prevVisibleIds = s.visible.map((n) => n.id);
          const nextVisibleIds = next.visible.map((n) => n.id);

          if (e.type === 'tick') {
            // A tick removes exactly the visible letters whose own lifetime has run out.
            const kept = s.visible
              .filter((n) => e.now < n.shownAt! + expectedLifetime(n))
              .map((n) => n.id);
            expect(nextVisibleIds.slice(0, kept.length)).toEqual(kept);
            // Freed slots are filled from the queue front, stamped with the tick time.
            const promoted = next.visible.slice(kept.length);
            expect(promoted.map((n) => n.id)).toEqual(
              s.queued.slice(0, promoted.length).map((n) => n.id),
            );
            expect(promoted.every((n) => n.shownAt === e.now)).toBe(true);
          } else if (e.type !== 'dismiss') {
            // push, dm, and ring never remove a visible letter (no eviction).
            expect(nextVisibleIds.slice(0, prevVisibleIds.length)).toEqual(prevVisibleIds);
          }

          if (e.type === 'ring') {
            const vi = s.visible.findIndex((n) => ringerOf(n) === e.fromId);
            const qi = s.queued.findIndex((n) => ringerOf(n) === e.fromId);
            if (vi >= 0) {
              // Same position, same id, timer restarted.
              expect(next.visible[vi]!.id).toBe(s.visible[vi]!.id);
              expect(next.visible[vi]!.shownAt).toBe(e.now);
              expect(next.queued).toEqual(s.queued);
            } else if (qi >= 0) {
              // Same place in the queue, still waiting.
              expect(next.queued[qi]!.id).toBe(s.queued[qi]!.id);
              expect(next.queued.map((n) => n.id)).toEqual(s.queued.map((n) => n.id));
              expect(next.visible).toEqual(s.visible);
            } else {
              // A new letter at the end of the line: visible if a slot was free, else queued.
              const created = [...next.visible, ...next.queued].filter(
                (n) => ringerOf(n) === e.fromId,
              );
              expect(created).toHaveLength(1);
              const where =
                s.visible.length < NOTIFICATION_MAX_VISIBLE ? next.visible : next.queued;
              expect(where.at(-1)!.id).toBe(created[0]!.id);
            }
          }

          // The deadline is the earliest per-letter expiry.
          const expected = next.visible.length
            ? Math.min(...next.visible.map((n) => n.shownAt! + expectedLifetime(n)))
            : null;
          expect(nextNotificationDeadline(next)).toBe(expected);

          s = next;
        });
      }),
      { numRuns: 200 },
    );
  });

  // Feature: hollowmere, Property 66: Ring letters in the notification reducer
  // **Validates: Requirements 46.4, 46.5, 31.9, 31.10, 31.11, 31.12**
  it('matches the P0 reducer exactly when no ring event occurs', () => {
    fc.assert(
      fc.property(noRingArb, (steps) => {
        let s = INITIAL_NOTIFICATIONS;
        let oracle = P0.INITIAL;
        let now = 0;
        steps.forEach((step, i) => {
          now += step.dt;
          const e = materialize(step, s, now, i);
          const next = reduceNotifications(s, e);
          const nextOracle = P0.reduce(oracle, e as P0Event);
          expect(next).toEqual(nextOracle);
          // Unchanged-state identity is preserved too (the client relies on it).
          expect(next === s).toBe(nextOracle === oracle);
          expect(nextNotificationDeadline(next)).toBe(P0.deadline(nextOracle));
          s = next;
          oracle = nextOracle;
        });
      }),
      { numRuns: 200 },
    );
  });
});
