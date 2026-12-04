import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  ROLE_RANK,
  authorizeTargeted,
  canBan,
  canKick,
  canUnban,
  hasPermission,
  type SpaceRole,
  type TargetedAction,
} from './permissions';

const roles = Object.keys(ROLE_RANK) as SpaceRole[];
const roleArb = fc.constantFrom(...roles);
const kinds: Exclude<TargetedAction, 'role'>[] = ['kick', 'ban', 'unban'];
const kindArb = fc.constantFrom(...kinds);

const predicates = { kick: canKick, ban: canBan, unban: canUnban };

/** The rank rule of Property 57, written independently of the implementation. */
function expectedAccept(actor: SpaceRole, target: SpaceRole, isSelf: boolean): boolean {
  return (
    hasPermission(actor, 'members.moderate') && ROLE_RANK[target] < ROLE_RANK[actor] && !isSelf
  );
}

describe('kick, ban, and unban targeting', () => {
  // Feature: hollowmere, Property 57: Kick, ban, and unban targeting
  // **Validates: Requirements 38.4, 38.8, 39.6**
  it('canKick, canBan, and canUnban accept exactly when the actor outranks the target', () => {
    fc.assert(
      fc.property(roleArb, roleArb, kindArb, (actor, target, kind) => {
        const accepted = predicates[kind](actor, target);
        expect(accepted).toBe(expectedAccept(actor, target, false));
        // Never the Owner as a target.
        if (target === 'OWNER') expect(accepted).toBe(false);
      }),
      { numRuns: 100 },
    );
  });

  // Feature: hollowmere, Property 57: Kick, ban, and unban targeting
  // **Validates: Requirements 38.4, 38.8, 39.6**
  it('authorizeTargeted accepts exactly when the rank rule holds and the target is not the actor', () => {
    fc.assert(
      fc.property(
        roleArb,
        roleArb,
        fc.boolean(),
        kindArb,
        (actorRole, targetRole, isSelf, kind) => {
          const actor = { userId: 'actor-1', role: actorRole };
          const target = { userId: isSelf ? 'actor-1' : 'target-2', role: targetRole };
          const result = authorizeTargeted(kind, actor, target);
          const expected = expectedAccept(actorRole, targetRole, isSelf);
          expect(result.ok).toBe(expected);
          if (isSelf) expect(result.ok).toBe(false);
          if (targetRole === 'OWNER') expect(result.ok).toBe(false);
        },
      ),
      { numRuns: 100 },
    );
  });

  // Feature: hollowmere, Property 57: Kick, ban, and unban targeting
  // **Validates: Requirements 38.4, 38.8, 39.6**
  it('an Admin acts only on Members and Guests, and the Owner on everyone but the Owner', () => {
    fc.assert(
      fc.property(roleArb, kindArb, (target, kind) => {
        const admin = authorizeTargeted(
          kind,
          { userId: 'a', role: 'ADMIN' },
          { userId: 'b', role: target },
        );
        expect(admin.ok).toBe(target === 'MEMBER' || target === 'GUEST');
        const owner = authorizeTargeted(
          kind,
          { userId: 'a', role: 'OWNER' },
          { userId: 'b', role: target },
        );
        expect(owner.ok).toBe(target !== 'OWNER');
      }),
      { numRuns: 100 },
    );
  });
});
