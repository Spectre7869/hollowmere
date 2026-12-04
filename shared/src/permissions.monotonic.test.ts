import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  PERMISSION_MIN_ROLE,
  ROLE_RANK,
  hasPermission,
  type Permission,
  type SpaceRole,
} from './permissions';

const roles = Object.keys(ROLE_RANK) as SpaceRole[];
const permissions = Object.keys(PERMISSION_MIN_ROLE) as Permission[];

const roleArb = fc.constantFrom(...roles);
const permissionArb = fc.constantFrom(...permissions);

const GUEST_DENIED: Permission[] = [
  'channel.create',
  'attachment.upload',
  'desk.claim',
  'screen.share',
  'channel.archive',
  'message.deleteAny',
  'desk.assign',
  'members.view',
  'members.moderate',
  'space.settings',
];

describe('permission monotonicity', () => {
  // Feature: hollowmere, Property 55: Permission monotonicity
  // **Validates: Requirements 35.2, 35.9**
  it('a lower role never holds a permission a higher role lacks', () => {
    fc.assert(
      fc.property(roleArb, roleArb, permissionArb, (r1, r2, p) => {
        fc.pre(ROLE_RANK[r1] <= ROLE_RANK[r2]);
        if (hasPermission(r1, p)) expect(hasPermission(r2, p)).toBe(true);
      }),
      { numRuns: 100 },
    );
  });

  // Feature: hollowmere, Property 55: Permission monotonicity
  // **Validates: Requirements 35.2, 35.9**
  it('hasPermission agrees with PERMISSION_MIN_ROLE and ROLE_RANK', () => {
    fc.assert(
      fc.property(roleArb, permissionArb, (role, p) => {
        expect(hasPermission(role, p)).toBe(ROLE_RANK[role] >= ROLE_RANK[PERMISSION_MIN_ROLE[p]]);
      }),
      { numRuns: 100 },
    );
  });

  // Feature: hollowmere, Property 55: Permission monotonicity
  // **Validates: Requirements 35.2, 35.9**
  it('the roles holding a permission are exactly those at or above its minimum role', () => {
    fc.assert(
      fc.property(permissionArb, (p) => {
        const holders = roles.filter((r) => hasPermission(r, p)).sort();
        const expected = roles.filter((r) => ROLE_RANK[r] >= ROLE_RANK[PERMISSION_MIN_ROLE[p]]);
        expect(holders).toEqual(expected.sort());
      }),
      { numRuns: 100 },
    );
  });

  // Feature: hollowmere, Property 55: Permission monotonicity
  // **Validates: Requirements 35.2, 35.9**
  it('a Guest lacks every Member-and-above permission', () => {
    fc.assert(
      fc.property(fc.constantFrom(...GUEST_DENIED), (p) => {
        expect(hasPermission('GUEST', p)).toBe(false);
      }),
      { numRuns: 100 },
    );
  });
});
