import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  applyRoleChange,
  authorizeTargeted,
  canChangeRole,
  type Roster,
  type SpaceRole,
} from './permissions';

const ROLES: SpaceRole[] = ['OWNER', 'ADMIN', 'MEMBER', 'GUEST'];

const roleArb = fc.constantFrom(...ROLES);

/** Literal oracle for Req 37.1-37.6 (the identity check is separate). */
function oracleRole(actor: SpaceRole, target: SpaceRole, newRole: SpaceRole): boolean {
  if (actor === 'OWNER') {
    return (
      target !== 'OWNER' && (newRole === 'ADMIN' || newRole === 'MEMBER' || newRole === 'GUEST')
    );
  }
  if (actor === 'ADMIN') {
    return (
      (target === 'MEMBER' || target === 'GUEST') && (newRole === 'MEMBER' || newRole === 'GUEST')
    );
  }
  return false;
}

function countOwners(r: Roster): number {
  let n = 0;
  for (const role of r.members.values()) if (role === 'OWNER') n += 1;
  return n;
}

// A roster with exactly one Owner (u0) and 1-7 other members who are not Owners.
const rosterArb = fc
  .array(fc.constantFrom<SpaceRole>('ADMIN', 'MEMBER', 'GUEST'), { minLength: 1, maxLength: 7 })
  .map((others): Roster => {
    const members = new Map<string, SpaceRole>([['u0', 'OWNER']]);
    others.forEach((role, i) => members.set(`u${i + 1}`, role));
    return { members };
  });

describe('role-change rules (Req 37)', () => {
  // Feature: hollowmere, Property 56: Role-change rules and the exactly-one-Owner invariant
  // **Validates: Requirements 37.1, 37.2, 37.3, 37.4, 37.5, 37.6, 37.11, 2.3**
  it('canChangeRole and authorizeTargeted match the literal oracle for every Role triple', () => {
    fc.assert(
      fc.property(roleArb, roleArb, roleArb, fc.boolean(), (actor, target, newRole, self) => {
        const expected = oracleRole(actor, target, newRole);
        expect(canChangeRole(actor, target, newRole)).toBe(expected);

        const actorId = 'a';
        const targetId = self ? 'a' : 'b';
        const res = authorizeTargeted(
          'role',
          { userId: actorId, role: actor },
          { userId: targetId, role: self ? actor : target },
          newRole,
        );
        // A self-target is always denied; otherwise the rank rules decide.
        const expectedAuth = self ? false : expected;
        expect(res.ok).toBe(expectedAuth);
      }),
      { numRuns: 200 },
    );
  });

  it('authorizeTargeted denies a role request that has no new Role', () => {
    for (const actor of ROLES) {
      for (const target of ROLES) {
        const res = authorizeTargeted(
          'role',
          { userId: 'a', role: actor },
          { userId: 'b', role: target },
        );
        expect(res.ok).toBe(false);
      }
    }
  });

  // Feature: hollowmere, Property 56: Role-change rules and the exactly-one-Owner invariant
  // **Validates: Requirements 37.1, 37.2, 37.3, 37.4, 37.5, 37.6, 37.11, 2.3**
  it('keeps exactly one Owner after every request and leaves the roster unchanged on denial', () => {
    const requestArb = fc.record({
      actor: fc.integer({ min: 0, max: 8 }),
      target: fc.integer({ min: 0, max: 8 }),
      newRole: roleArb,
    });
    fc.assert(
      fc.property(rosterArb, fc.array(requestArb, { maxLength: 30 }), (initial, requests) => {
        let roster = initial;
        expect(countOwners(roster)).toBe(1);
        for (const req of requests) {
          // Indexes past the roster size name unknown users.
          const actorId = `u${req.actor}`;
          const targetId = `u${req.target}`;
          const before = new Map(roster.members);
          const actorRole = roster.members.get(actorId);
          const targetRole = roster.members.get(targetId);
          const shouldAllow =
            actorRole !== undefined &&
            targetRole !== undefined &&
            actorId !== targetId &&
            oracleRole(actorRole, targetRole, req.newRole);

          const res = applyRoleChange(roster, actorId, targetId, req.newRole);
          expect(res.ok).toBe(shouldAllow);
          if (res.ok) {
            expect(res.value.members.get(targetId)).toBe(req.newRole);
            roster = res.value;
          } else {
            expect(roster.members).toEqual(before);
          }
          expect(countOwners(roster)).toBe(1);
          expect(roster.members.get('u0')).toBe('OWNER');
        }
      }),
      { numRuns: 200 },
    );
  });
});
