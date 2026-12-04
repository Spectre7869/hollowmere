import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  FORBIDDEN_MESSAGE,
  ROLE_RANK,
  authorizeTargeted,
  hasPermission,
  type RoleActor,
  type SpaceRole,
  type TargetedAction,
} from './permissions';

const roles = Object.keys(ROLE_RANK) as SpaceRole[];
const roleArb = fc.constantFrom(...roles);
const kindArb = fc.constantFrom<TargetedAction>('role', 'kick', 'ban', 'unban');
const newRoleArb = fc.option(roleArb, { nil: undefined });
const idArb = fc.string({ minLength: 0, maxLength: 12 });
const actorArb: fc.Arbitrary<RoleActor> = fc.record({ userId: idArb, role: roleArb });
const targetArb: fc.Arbitrary<RoleActor> = fc.record({ userId: idArb, role: roleArb });

describe('denials do not depend on the target', () => {
  // Feature: hollowmere, Property 58: Denials do not depend on the target
  // **Validates: Requirements 35.4, 35.6**
  it('an actor without moderation rights gets the same denial for any two targets', () => {
    const nonModerator = actorArb.filter((a) => !hasPermission(a.role, 'members.moderate'));
    fc.assert(
      fc.property(
        kindArb,
        nonModerator,
        targetArb,
        targetArb,
        newRoleArb,
        (kind, actor, t1, t2, newRole) => {
          const r1 = authorizeTargeted(kind, actor, t1, newRole);
          const r2 = authorizeTargeted(kind, actor, t2, newRole);
          expect(r1.ok).toBe(false);
          expect(r2.ok).toBe(false);
          expect(r1).toEqual(r2);
          if (!r1.ok) expect(r1.error.message).toBe(FORBIDDEN_MESSAGE);
        },
      ),
      { numRuns: 200 },
    );
  });

  it('any two denied requests by the same actor return deep-equal errors', () => {
    fc.assert(
      fc.property(
        kindArb,
        actorArb,
        targetArb,
        targetArb,
        newRoleArb,
        newRoleArb,
        (kind, actor, t1, t2, nr1, nr2) => {
          const r1 = authorizeTargeted(kind, actor, t1, nr1);
          const r2 = authorizeTargeted(kind, actor, t2, nr2);
          fc.pre(!r1.ok && !r2.ok);
          expect(r1).toEqual(r2);
        },
      ),
      { numRuns: 200 },
    );
  });
});
