import { describe, expect, it } from 'vitest';
import { canBan, canChangeRole, canKick, canUnban, type SpaceRole } from '@hollowmere/shared';
import { ASSIGNABLE_ROLES, canShowMembersControl, rowActions } from './role-menu';

const ROLES: readonly SpaceRole[] = ['OWNER', 'ADMIN', 'MEMBER', 'GUEST'];

describe('rowActions (Req 36.6, 37.1, 38.1, 39.8)', () => {
  for (const local of ROLES) {
    for (const target of ROLES) {
      it(`${local} on a ${target} row follows the shared predicates`, () => {
        const live = rowActions(local, { role: target, banned: false, isLocal: false });
        expect(live.roles).toEqual(ASSIGNABLE_ROLES.filter((r) => canChangeRole(local, target, r)));
        expect(live.kick).toBe(canKick(local, target));
        expect(live.ban).toBe(canBan(local, target));
        expect(live.unban).toBe(false);

        const banned = rowActions(local, { role: target, banned: true, isLocal: false });
        expect(banned).toEqual({
          roles: [],
          kick: false,
          ban: false,
          unban: canUnban(local, target),
        });
      });
    }
  }

  it('offers nothing on the local row, on the Owner row, or without a local Role', () => {
    for (const local of ROLES) {
      const own = rowActions(local, { role: local, banned: false, isLocal: true });
      expect(own).toEqual({ roles: [], kick: false, ban: false, unban: false });
      const owner = rowActions(local, { role: 'OWNER', banned: false, isLocal: false });
      expect(owner).toEqual({ roles: [], kick: false, ban: false, unban: false });
    }
    expect(rowActions(null, { role: 'GUEST', banned: false, isLocal: false }).kick).toBe(false);
  });

  it('never offers the Owner Role, and hides Kick on an offline member', () => {
    const owner = rowActions('OWNER', { role: 'MEMBER', banned: false, isLocal: false });
    expect(owner.roles).toEqual(['ADMIN', 'MEMBER', 'GUEST']);
    const admin = rowActions('ADMIN', { role: 'MEMBER', banned: false, isLocal: false });
    expect(admin.roles).toEqual(['MEMBER', 'GUEST']);
    const offline = rowActions('ADMIN', {
      role: 'MEMBER',
      banned: false,
      isLocal: false,
      online: false,
    });
    expect(offline.kick).toBe(false);
    expect(offline.ban).toBe(true);
  });
});

describe('canShowMembersControl (Req 36.1, 36.2)', () => {
  it('shows for Owner and Admin in full mode only', () => {
    expect(canShowMembersControl('OWNER', 'full')).toBe(true);
    expect(canShowMembersControl('ADMIN', 'full')).toBe(true);
    expect(canShowMembersControl('MEMBER', 'full')).toBe(false);
    expect(canShowMembersControl('GUEST', 'full')).toBe(false);
    expect(canShowMembersControl(null, 'full')).toBe(false);
    expect(canShowMembersControl('OWNER', 'basic')).toBe(false);
  });
});
