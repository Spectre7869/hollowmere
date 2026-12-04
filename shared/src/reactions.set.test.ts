import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { ReactionIcon } from './protocol';
import {
  REACTION_ICONS,
  setReaction,
  summarizeReactions,
  type ReactionRecord,
  type ReactionSet,
} from './reactions';

const userId = fc.constantFrom('u1', 'u2', 'u3', 'u4', 'u5');
const icon = fc.constantFrom<ReactionIcon>(...REACTION_ICONS);
const request = fc.record({ userId, icon, on: fc.boolean() });

/** A reaction set built through `setReaction` from a random request sequence. */
const reactionSet = fc
  .array(request, { maxLength: 40 })
  .map((reqs) => reqs.reduce<ReactionSet>((s, r) => setReaction(s, r.userId, r.icon, r.on), []));

const keyOf = (r: ReactionRecord): string => `${r.userId}|${r.icon}`;

function recordsOtherThan(set: ReactionSet, u: string, i: ReactionIcon): string[] {
  return set
    .filter((r) => !(r.userId === u && r.icon === i))
    .map(keyOf)
    .sort();
}

describe('setReaction and summarizeReactions', () => {
  // Feature: hollowmere, Property 68: Reaction set idempotence and uniqueness
  // **Validates: Requirements 49.1, 49.2, 49.10**
  it('Property 68: Reaction set idempotence and uniqueness', () => {
    fc.assert(
      fc.property(reactionSet, request, fc.array(request, { maxLength: 20 }), (set, req, more) => {
        const snapshot = set.map(keyOf);

        // Idempotence: applying the request twice equals applying it once.
        const once = setReaction(set, req.userId, req.icon, req.on);
        expect(setReaction(once, req.userId, req.icon, req.on)).toEqual(once);

        // The request leaves exactly the requested state for its (user, icon).
        expect(once.some((r) => r.userId === req.userId && r.icon === req.icon)).toBe(req.on);

        // Other users' (and other icons') records never change.
        expect(recordsOtherThan(once, req.userId, req.icon)).toEqual(
          recordsOtherThan(set, req.userId, req.icon),
        );

        // Inverse: set then clear on a set that lacked the (user, icon) restores it.
        const lacked = !set.some((r) => r.userId === req.userId && r.icon === req.icon);
        if (lacked) {
          const restored = setReaction(
            setReaction(set, req.userId, req.icon, true),
            req.userId,
            req.icon,
            false,
          );
          expect(restored).toEqual(set);
        }

        // Uniqueness and summary counts over any further request sequence.
        const final = more.reduce<ReactionSet>(
          (s, r) => setReaction(s, r.userId, r.icon, r.on),
          once,
        );
        const keys = final.map(keyOf);
        expect(new Set(keys).size).toBe(keys.length);

        const summary = summarizeReactions(final);
        expect(summary.map((e) => e.icon)).toEqual(
          REACTION_ICONS.filter((i) => final.some((r) => r.icon === i)),
        );
        for (const entry of summary) {
          const holders = new Set(final.filter((r) => r.icon === entry.icon).map((r) => r.userId));
          expect(entry.userIds.length).toBe(holders.size);
          expect(new Set(entry.userIds)).toEqual(holders);
        }

        // Purity: the input set was not mutated.
        expect(set.map(keyOf)).toEqual(snapshot);
      }),
      { numRuns: 300 },
    );
  });
});
