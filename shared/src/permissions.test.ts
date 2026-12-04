import { describe, expect, it } from 'vitest';
import {
  FORBIDDEN_MESSAGE,
  PERMISSION_MIN_ROLE,
  ROLE_RANK,
  applyRoleChange,
  authorizeTargeted,
  canAssignDesk,
  canBan,
  canChangeRole,
  canCreateChannel,
  canKick,
  canUnban,
  hasPermission,
  type Permission,
  type SpaceRole,
} from './permissions';

const ROLES: SpaceRole[] = ['OWNER', 'ADMIN', 'MEMBER', 'GUEST'];

// Literal copy of the table in requirements.md: [permission, minimum role].
const TABLE: [Permission, SpaceRole][] = [
  ['chat.send', 'GUEST'],
  ['chat.react', 'GUEST'],
  ['chat.deleteOwn', 'GUEST'],
  ['world.interact', 'GUEST'],
  ['media.publish', 'GUEST'],
  ['channel.join', 'GUEST'],
  ['channel.create', 'MEMBER'],
  ['attachment.upload', 'MEMBER'],
  ['desk.claim', 'MEMBER'],
  ['screen.share', 'MEMBER'],
  ['channel.archive', 'ADMIN'],
  ['message.deleteAny', 'ADMIN'],
  ['desk.assign', 'ADMIN'],
  ['members.view', 'ADMIN'],
  ['members.moderate', 'ADMIN'],
  ['space.settings', 'ADMIN'],
];

describe('permission table', () => {
  it('ranks Owner 3, Admin 2, Member 1, Guest 0', () => {
    expect(ROLE_RANK).toEqual({ OWNER: 3, ADMIN: 2, MEMBER: 1, GUEST: 0 });
  });

  it('lists exactly the 16 permissions with their minimum Roles', () => {
    expect(Object.keys(PERMISSION_MIN_ROLE).sort()).toEqual(TABLE.map(([p]) => p).sort());
    for (const [p, min] of TABLE) expect(PERMISSION_MIN_ROLE[p]).toBe(min);
  });

  it('grants every Role/Permission pair exactly when the rank reaches the minimum', () => {
    for (const [p, min] of TABLE) {
      for (const role of ROLES) {
        expect(hasPermission(role, p), `${role} ${p}`).toBe(ROLE_RANK[role] >= ROLE_RANK[min]);
      }
    }
  });

  it('matches the literal grants per Role', () => {
    const held = (role: SpaceRole) => TABLE.filter(([p]) => hasPermission(role, p)).length;
    expect(held('OWNER')).toBe(16);
    expect(held('ADMIN')).toBe(16);
    expect(held('MEMBER')).toBe(10);
    expect(held('GUEST')).toBe(6);
  });

  it('canCreateChannel is true for Member and above only', () => {
    expect(ROLES.map(canCreateChannel)).toEqual([true, true, true, false]);
  });
});

describe('canAssignDesk', () => {
  it('needs an Admin or Owner actor and a Member-or-above assignee', () => {
    for (const actor of ROLES) {
      for (const assignee of ROLES) {
        const expected = ROLE_RANK[actor] >= 2 && ROLE_RANK[assignee] >= 1;
        expect(canAssignDesk(actor, assignee), `${actor} -> ${assignee}`).toBe(expected);
      }
    }
  });

  it('denies a null assignee', () => {
    expect(canAssignDesk('OWNER', null)).toBe(false);
  });
});

describe('kick, ban, unban by Role pair', () => {
  it('accepts exactly when the actor moderates and the target ranks strictly lower', () => {
    for (const actor of ROLES) {
      for (const target of ROLES) {
        const expected = ROLE_RANK[actor] >= 2 && ROLE_RANK[target] < ROLE_RANK[actor];
        expect(canKick(actor, target), `kick ${actor} -> ${target}`).toBe(expected);
        expect(canBan(actor, target), `ban ${actor} -> ${target}`).toBe(expected);
        expect(canUnban(actor, target), `unban ${actor} -> ${target}`).toBe(expected);
      }
    }
  });

  it('literal examples', () => {
    expect(canKick('OWNER', 'ADMIN')).toBe(true);
    expect(canBan('ADMIN', 'MEMBER')).toBe(true);
    expect(canUnban('ADMIN', 'GUEST')).toBe(true);
    expect(canKick('ADMIN', 'ADMIN')).toBe(false);
    expect(canBan('ADMIN', 'OWNER')).toBe(false);
    expect(canUnban('ADMIN', 'ADMIN')).toBe(false);
    expect(canKick('OWNER', 'OWNER')).toBe(false);
    expect(canKick('MEMBER', 'GUEST')).toBe(false);
    expect(canBan('GUEST', 'GUEST')).toBe(false);
  });
});

describe('canChangeRole', () => {
  it('matches the Owner/Admin rules for every (actor, target, newRole)', () => {
    for (const actor of ROLES) {
      for (const target of ROLES) {
        for (const newRole of ROLES) {
          let expected = false;
          if (actor === 'OWNER') expected = target !== 'OWNER' && newRole !== 'OWNER';
          if (actor === 'ADMIN') {
            expected =
              (target === 'MEMBER' || target === 'GUEST') &&
              (newRole === 'MEMBER' || newRole === 'GUEST');
          }
          expect(canChangeRole(actor, target, newRole), `${actor} ${target} -> ${newRole}`).toBe(
            expected,
          );
        }
      }
    }
  });

  it('literal examples from Requirement 37', () => {
    expect(canChangeRole('OWNER', 'MEMBER', 'ADMIN')).toBe(true);
    expect(canChangeRole('ADMIN', 'GUEST', 'MEMBER')).toBe(true);
    expect(canChangeRole('ADMIN', 'ADMIN', 'MEMBER')).toBe(false);
    expect(canChangeRole('ADMIN', 'OWNER', 'MEMBER')).toBe(false);
    expect(canChangeRole('ADMIN', 'MEMBER', 'ADMIN')).toBe(false);
    expect(canChangeRole('OWNER', 'MEMBER', 'OWNER')).toBe(false);
    expect(canChangeRole('MEMBER', 'GUEST', 'MEMBER')).toBe(false);
    expect(canChangeRole('GUEST', 'GUEST', 'MEMBER')).toBe(false);
  });
});

describe('authorizeTargeted', () => {
  const forbidden = { ok: false, error: { field: 'permission', message: FORBIDDEN_MESSAGE } };

  it('uses the exact forbidden message', () => {
    expect(FORBIDDEN_MESSAGE).toBe('You do not have permission to do that.');
  });

  it('agrees with the pure rules for different users and every Role pair', () => {
    for (const actorRole of ROLES) {
      for (const targetRole of ROLES) {
        const actor = { userId: 'a', role: actorRole };
        const target = { userId: 'b', role: targetRole };
        expect(authorizeTargeted('kick', actor, target).ok).toBe(canKick(actorRole, targetRole));
        expect(authorizeTargeted('ban', actor, target).ok).toBe(canBan(actorRole, targetRole));
        expect(authorizeTargeted('unban', actor, target).ok).toBe(canUnban(actorRole, targetRole));
        for (const newRole of ROLES) {
          expect(authorizeTargeted('role', actor, target, newRole).ok).toBe(
            canChangeRole(actorRole, targetRole, newRole),
          );
        }
      }
    }
  });

  it('returns ok with an undefined value on success', () => {
    expect(
      authorizeTargeted('kick', { userId: 'a', role: 'OWNER' }, { userId: 'b', role: 'GUEST' }),
    ).toEqual({
      ok: true,
      value: undefined,
    });
  });

  it('denies self-targeting for every kind, even for the Owner', () => {
    for (const role of ROLES) {
      const me = { userId: 'me', role };
      expect(authorizeTargeted('kick', me, me)).toEqual(forbidden);
      expect(authorizeTargeted('ban', me, me)).toEqual(forbidden);
      expect(authorizeTargeted('unban', me, me)).toEqual(forbidden);
      expect(authorizeTargeted('role', me, me, 'MEMBER')).toEqual(forbidden);
    }
  });

  it('denies a role request with no new Role', () => {
    expect(
      authorizeTargeted('role', { userId: 'a', role: 'OWNER' }, { userId: 'b', role: 'GUEST' }),
    ).toEqual(forbidden);
  });

  it('returns the identical error for every denial, whatever the target', () => {
    const actor = { userId: 'a', role: 'ADMIN' as SpaceRole };
    const denials = [
      authorizeTargeted('kick', actor, { userId: 'x', role: 'OWNER' }),
      authorizeTargeted('kick', actor, { userId: 'y', role: 'ADMIN' }),
      authorizeTargeted('ban', actor, { userId: 'z', role: 'OWNER' }),
      authorizeTargeted('role', actor, { userId: 'w', role: 'MEMBER' }, 'ADMIN'),
      authorizeTargeted(
        'role',
        { userId: 'g', role: 'GUEST' },
        { userId: 'v', role: 'GUEST' },
        'MEMBER',
      ),
    ];
    for (const d of denials) expect(d).toEqual(forbidden);
  });
});

describe('applyRoleChange', () => {
  const roster = () => ({
    members: new Map<string, SpaceRole>([
      ['owner', 'OWNER'],
      ['admin', 'ADMIN'],
      ['member', 'MEMBER'],
      ['guest', 'GUEST'],
    ]),
  });

  it('lets the Owner promote a Member to Admin without touching the input roster', () => {
    const before = roster();
    const res = applyRoleChange(before, 'owner', 'member', 'ADMIN');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.members.get('member')).toBe('ADMIN');
      expect(res.value.members.get('owner')).toBe('OWNER');
    }
    expect(before.members.get('member')).toBe('MEMBER');
  });

  it('lets an Admin move a Guest to Member', () => {
    const res = applyRoleChange(roster(), 'admin', 'guest', 'MEMBER');
    expect(res.ok && res.value.members.get('guest')).toBe('MEMBER');
  });

  it('denies Admin promoting to Admin, changing an Admin, and any self change', () => {
    const forbidden = { ok: false, error: { field: 'permission', message: FORBIDDEN_MESSAGE } };
    expect(applyRoleChange(roster(), 'admin', 'member', 'ADMIN')).toEqual(forbidden);
    expect(applyRoleChange(roster(), 'admin', 'owner', 'MEMBER')).toEqual(forbidden);
    expect(applyRoleChange(roster(), 'owner', 'owner', 'ADMIN')).toEqual(forbidden);
    expect(applyRoleChange(roster(), 'member', 'guest', 'MEMBER')).toEqual(forbidden);
  });

  it('denies naming the Owner Role, so the Owner stays unique', () => {
    expect(applyRoleChange(roster(), 'owner', 'admin', 'OWNER').ok).toBe(false);
  });

  it('gives an unknown actor or target the same denial as a rank failure', () => {
    const forbidden = { ok: false, error: { field: 'permission', message: FORBIDDEN_MESSAGE } };
    expect(applyRoleChange(roster(), 'owner', 'nobody', 'MEMBER')).toEqual(forbidden);
    expect(applyRoleChange(roster(), 'nobody', 'guest', 'MEMBER')).toEqual(forbidden);
  });
});
