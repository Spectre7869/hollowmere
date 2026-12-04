import { beforeEach, describe, expect, it } from 'vitest';
import {
  canBan,
  canChangeRole,
  canKick,
  canUnban,
  FORBIDDEN_MESSAGE,
  type SpaceRole,
} from '@hollowmere/shared';
import { MemorySpaceStore, type SpaceTxOperation } from './memory-space-store';
import {
  createModerationService,
  noEffects,
  SAVE_FAILED_MESSAGE,
  type ModerationService,
} from './moderation-service';
import { ACCESS_DENIED_MESSAGE } from './session-service';

const SPACE = 'space-1';
const ROLES: SpaceRole[] = ['OWNER', 'ADMIN', 'MEMBER', 'GUEST'];
const FORBIDDEN = { ok: false, error: { field: 'permission', message: FORBIDDEN_MESSAGE } };

let failing: Set<SpaceTxOperation>;
let store: MemorySpaceStore;
let logged: string[];
let nextCodes: string[];
let service: ModerationService;

/** One member per Role, actor and target alike: `u-OWNER`, `u-ADMIN`, ... plus a second Admin and Member. */
async function seed(): Promise<void> {
  await store.insertSpace({
    id: SPACE,
    name: 'Haunt',
    template: 'hollowmere-office',
    inviteCode: 'code-1',
    mapJson: {},
  });
  await store.insertSpace({
    id: 'space-2',
    name: 'Other',
    template: 'hollowmere-office',
    inviteCode: 'code-2',
    mapJson: {},
  });
  for (const role of ROLES) await store.insertMember({ spaceId: SPACE, userId: `u-${role}`, role });
  await store.insertMember({ spaceId: SPACE, userId: 'admin-2', role: 'ADMIN' });
  await store.insertMember({ spaceId: SPACE, userId: 'member-2', role: 'MEMBER' });
}

beforeEach(async () => {
  failing = new Set();
  logged = [];
  nextCodes = [];
  store = new MemorySpaceStore({ failOn: (op) => failing.has(op) });
  await seed();
  service = createModerationService({
    store,
    newInviteCode: () => nextCodes.shift() ?? `fresh-${Math.random()}`,
    log: (message) => logged.push(message),
  });
});

const roleOf = (userId: string): SpaceRole | undefined =>
  store.membersOf(SPACE).find((m) => m.userId === userId)?.role;
const memberOf = (userId: string) => store.membersOf(SPACE).find((m) => m.userId === userId);
const kinds = (): string[] => store.moderationEventsOf(SPACE).map((e) => e.kind);

async function claimDesk(userId: string): Promise<void> {
  await store.upsertDeskClaim({
    spaceId: SPACE,
    deskId: `desk-${userId}`,
    userId,
    assignedById: null,
  });
}
const hasClaim = async (userId: string): Promise<boolean> =>
  (await store.listDeskClaims(SPACE)).some((c) => c.userId === userId);

describe('changeRole', () => {
  it.each(
    ROLES.flatMap((actor) =>
      ROLES.flatMap((target) => ROLES.map((to) => [actor, target, to] as const)),
    ),
  )('actor %s, target %s, new Role %s follows the shared rule', async (actor, target, to) => {
    const targetId =
      target === actor ? `${target === 'ADMIN' ? 'admin' : 'member'}-2` : `u-${target}`;
    // A second user of the actor's Role is needed when actor and target Roles match.
    if (target === actor && (actor === 'OWNER' || actor === 'GUEST')) {
      const extra = `extra-${actor}`;
      await store.insertMember({ spaceId: SPACE, userId: extra, role: target });
      const result = await service.changeRole(SPACE, `u-${actor}`, extra, to);
      expect(result.ok).toBe(canChangeRole(actor, target, to));
      return;
    }
    const result = await service.changeRole(SPACE, `u-${actor}`, targetId, to);
    expect(result.ok).toBe(canChangeRole(actor, target, to));
    if (result.ok) {
      expect(roleOf(targetId)).toBe(to);
      expect(kinds()).toEqual(['ROLE_CHANGE']);
    } else {
      expect(result).toEqual(FORBIDDEN);
      expect(roleOf(targetId)).toBe(target);
      expect(kinds()).toEqual([]);
    }
  });

  it('stores the new Role with an event holding only the old and new Role, and reports effects', async () => {
    const result = await service.changeRole(SPACE, 'u-OWNER', 'u-MEMBER', 'ADMIN');
    expect(result).toEqual({
      ok: true,
      value: {
        ...noEffects(),
        pushRole: { userId: 'u-MEMBER', role: 'ADMIN' },
        mediaUpdate: { userId: 'u-MEMBER', kind: 'role' },
        membersChanged: true,
      },
    });
    expect(store.moderationEventsOf(SPACE)).toEqual([
      {
        spaceId: SPACE,
        actorId: 'u-OWNER',
        targetId: 'u-MEMBER',
        kind: 'ROLE_CHANGE',
        detail: { from: 'MEMBER', to: 'ADMIN' },
      },
    ]);
  });

  it('denies self-targeting and ownership transfer, so exactly one Owner remains', async () => {
    expect((await service.changeRole(SPACE, 'u-OWNER', 'u-OWNER', 'ADMIN')).ok).toBe(false);
    expect((await service.changeRole(SPACE, 'u-OWNER', 'u-ADMIN', 'OWNER')).ok).toBe(false);
    expect((await service.changeRole(SPACE, 'u-ADMIN', 'u-OWNER', 'GUEST')).ok).toBe(false);
    expect(store.membersOf(SPACE).filter((m) => m.role === 'OWNER')).toHaveLength(1);
  });

  it('rolls back when the OWNER count would not stay at one', async () => {
    // A store with two Owners (corrupt) must not let any change commit.
    await store.insertMember({ spaceId: SPACE, userId: 'second-owner', role: 'OWNER' });
    const result = await service.changeRole(SPACE, 'u-OWNER', 'u-MEMBER', 'ADMIN');
    expect(result).toEqual({ ok: false, error: { field: 'save', message: SAVE_FAILED_MESSAGE } });
    expect(roleOf('u-MEMBER')).toBe('MEMBER');
    expect(kinds()).toEqual([]);
  });

  it('clears the DeskClaim when the new Role is GUEST, and only then', async () => {
    await claimDesk('u-MEMBER');
    await claimDesk('member-2');
    const demoted = await service.changeRole(SPACE, 'u-ADMIN', 'u-MEMBER', 'GUEST');
    expect(demoted.ok && demoted.value.removeDeskClaim).toEqual({ userId: 'u-MEMBER' });
    expect(await hasClaim('u-MEMBER')).toBe(false);
    const promoted = await service.changeRole(SPACE, 'u-OWNER', 'member-2', 'ADMIN');
    expect(promoted.ok && promoted.value.removeDeskClaim).toBeNull();
    expect(await hasClaim('member-2')).toBe(true);
  });

  it('applies to a target with no session: the stored Role changes', async () => {
    expect((await service.changeRole(SPACE, 'u-ADMIN', 'u-GUEST', 'MEMBER')).ok).toBe(true);
    expect(roleOf('u-GUEST')).toBe('MEMBER');
  });

  it('re-reads the actor inside the transaction, so a concurrent demotion denies the request', async () => {
    const first = service.changeRole(SPACE, 'u-OWNER', 'u-ADMIN', 'MEMBER');
    // Queued behind the first transaction; the actor it re-reads is already a Member.
    const second = service.changeRole(SPACE, 'u-ADMIN', 'u-GUEST', 'MEMBER');
    expect((await first).ok).toBe(true);
    expect((await second).ok).toBe(false);
    expect(roleOf('u-GUEST')).toBe('GUEST');
    expect(kinds()).toEqual(['ROLE_CHANGE']);
  });

  it('denies a banned or unknown actor with the access-denied result', async () => {
    store.forceBan(SPACE, 'u-ADMIN', true);
    const access = { ok: false, error: { field: 'access', message: ACCESS_DENIED_MESSAGE } };
    expect(await service.changeRole(SPACE, 'u-ADMIN', 'u-MEMBER', 'GUEST')).toEqual(access);
    expect(await service.changeRole(SPACE, 'nobody', 'u-MEMBER', 'GUEST')).toEqual(access);
  });

  it('rolls the Role change back when the audit write fails', async () => {
    await claimDesk('u-MEMBER');
    failing.add('appendModerationEvent');
    const result = await service.changeRole(SPACE, 'u-OWNER', 'u-MEMBER', 'GUEST');
    expect(result.ok).toBe(false);
    expect(roleOf('u-MEMBER')).toBe('MEMBER');
    expect(await hasClaim('u-MEMBER')).toBe(true);
  });
});

describe('kick', () => {
  it.each(ROLES.flatMap((actor) => ROLES.map((target) => [actor, target] as const)))(
    'actor %s, target %s follows the shared rule',
    async (actor, target) => {
      const targetId = `t-${target}`;
      await store.insertMember({ spaceId: SPACE, userId: targetId, role: target });
      const result = await service.kick(SPACE, `u-${actor}`, targetId);
      expect(result.ok).toBe(canKick(actor, target));
      if (!result.ok) expect(result).toEqual(FORBIDDEN);
      expect(kinds()).toEqual(result.ok ? ['KICK'] : []);
    },
  );

  it('closes sessions, ejects from media, clears the claim, and keeps Role and banned flag', async () => {
    await claimDesk('u-MEMBER');
    const result = await service.kick(SPACE, 'u-ADMIN', 'u-MEMBER');
    expect(result).toEqual({
      ok: true,
      value: {
        ...noEffects(),
        closeSessions: { userId: 'u-MEMBER', reason: 'kicked' },
        mediaUpdate: { userId: 'u-MEMBER', kind: 'eject' },
        removeDeskClaim: { userId: 'u-MEMBER' },
        membersChanged: true,
      },
    });
    expect(memberOf('u-MEMBER')).toMatchObject({ role: 'MEMBER', banned: false });
    expect(await hasClaim('u-MEMBER')).toBe(false);
  });

  it('still succeeds, and logs, when the audit write fails', async () => {
    failing.add('appendModerationEvent');
    const result = await service.kick(SPACE, 'u-OWNER', 'u-ADMIN');
    expect(result.ok).toBe(true);
    expect(logged).toHaveLength(1);
    expect(kinds()).toEqual([]);
  });

  it('denies self-kick', async () => {
    expect(await service.kick(SPACE, 'u-OWNER', 'u-OWNER')).toEqual(FORBIDDEN);
  });
});

describe('ban and unban', () => {
  it.each(ROLES.flatMap((actor) => ROLES.map((target) => [actor, target] as const)))(
    'actor %s, target %s follows the shared rule',
    async (actor, target) => {
      const targetId = `t-${target}`;
      await store.insertMember({ spaceId: SPACE, userId: targetId, role: target });
      const banned = await service.ban(SPACE, `u-${actor}`, targetId);
      expect(banned.ok).toBe(canBan(actor, target));
      expect(memberOf(targetId)?.banned).toBe(banned.ok);
      if (banned.ok) {
        const unbanned = await service.unban(SPACE, `u-${actor}`, targetId);
        expect(unbanned.ok).toBe(canUnban(actor, target));
        expect(memberOf(targetId)?.banned).toBe(false);
      } else {
        expect(banned).toEqual(FORBIDDEN);
        store.forceBan(SPACE, targetId, true);
        expect(await service.unban(SPACE, `u-${actor}`, targetId)).toEqual(FORBIDDEN);
        expect(memberOf(targetId)?.banned).toBe(true);
      }
    },
  );

  it('ban sets the flag, clears the claim, and reports session close and eject', async () => {
    await claimDesk('u-MEMBER');
    const result = await service.ban(SPACE, 'u-ADMIN', 'u-MEMBER');
    expect(result).toEqual({
      ok: true,
      value: {
        ...noEffects(),
        closeSessions: { userId: 'u-MEMBER', reason: 'banned' },
        mediaUpdate: { userId: 'u-MEMBER', kind: 'eject' },
        removeDeskClaim: { userId: 'u-MEMBER' },
        membersChanged: true,
      },
    });
    expect(memberOf('u-MEMBER')).toMatchObject({ role: 'MEMBER', banned: true });
    expect(await hasClaim('u-MEMBER')).toBe(false);
    expect(kinds()).toEqual(['BAN']);
  });

  it('unban clears the flag, keeps the Role, and leaves the claim cleared', async () => {
    await service.ban(SPACE, 'u-ADMIN', 'u-MEMBER');
    const result = await service.unban(SPACE, 'u-ADMIN', 'u-MEMBER');
    expect(result).toEqual({ ok: true, value: { ...noEffects(), membersChanged: true } });
    expect(memberOf('u-MEMBER')).toMatchObject({ role: 'MEMBER', banned: false });
    expect(await hasClaim('u-MEMBER')).toBe(false);
    expect(kinds()).toEqual(['BAN', 'UNBAN']);
  });

  it('a repeated ban or an unban of a member who is not banned succeeds with no change and no event', async () => {
    expect(await service.unban(SPACE, 'u-ADMIN', 'u-MEMBER')).toEqual({
      ok: true,
      value: noEffects(),
    });
    await service.ban(SPACE, 'u-ADMIN', 'u-MEMBER');
    expect(await service.ban(SPACE, 'u-ADMIN', 'u-MEMBER')).toEqual({
      ok: true,
      value: noEffects(),
    });
    expect(kinds()).toEqual(['BAN']);
  });

  it('rolls the ban back when the audit write fails', async () => {
    await claimDesk('u-MEMBER');
    failing.add('appendModerationEvent');
    expect((await service.ban(SPACE, 'u-ADMIN', 'u-MEMBER')).ok).toBe(false);
    expect(memberOf('u-MEMBER')?.banned).toBe(false);
    expect(await hasClaim('u-MEMBER')).toBe(true);
  });

  it('rolls the unban back when the audit write fails', async () => {
    await service.ban(SPACE, 'u-ADMIN', 'u-MEMBER');
    failing.add('appendModerationEvent');
    expect((await service.unban(SPACE, 'u-ADMIN', 'u-MEMBER')).ok).toBe(false);
    expect(memberOf('u-MEMBER')?.banned).toBe(true);
  });
});

describe('renameSpace', () => {
  it('stores the trimmed name with an event holding the old and new name', async () => {
    const result = await service.renameSpace(SPACE, 'u-ADMIN', '  New Haunt  ');
    expect(result).toEqual({
      ok: true,
      value: { ...noEffects(), spaceRenamed: { name: 'New Haunt' }, name: 'New Haunt' },
    });
    expect((await store.findSpace(SPACE))?.name).toBe('New Haunt');
    expect(store.moderationEventsOf(SPACE)).toEqual([
      {
        spaceId: SPACE,
        actorId: 'u-ADMIN',
        targetId: null,
        kind: 'SPACE_RENAME',
        detail: { from: 'Haunt', to: 'New Haunt' },
      },
    ]);
  });

  it.each(['', '   ', 'x'.repeat(65)])(
    'rejects the invalid name %j and keeps the name',
    async (name) => {
      const result = await service.renameSpace(SPACE, 'u-OWNER', name);
      expect(result.ok).toBe(false);
      expect((await store.findSpace(SPACE))?.name).toBe('Haunt');
      expect(kinds()).toEqual([]);
    },
  );

  it('denies Members and Guests, and rolls back when the audit write fails', async () => {
    expect(await service.renameSpace(SPACE, 'u-MEMBER', 'Nope')).toEqual(FORBIDDEN);
    expect(await service.renameSpace(SPACE, 'u-GUEST', 'Nope')).toEqual(FORBIDDEN);
    failing.add('appendModerationEvent');
    expect((await service.renameSpace(SPACE, 'u-OWNER', 'Nope')).ok).toBe(false);
    expect((await store.findSpace(SPACE))?.name).toBe('Haunt');
  });
});

describe('rotateInvite', () => {
  it('stores a new code, finds the Space by it, and drops the old code', async () => {
    nextCodes = ['brand-new'];
    const result = await service.rotateInvite(SPACE, 'u-ADMIN');
    expect(result).toEqual({
      ok: true,
      value: { inviteCode: 'brand-new', inviteLink: '/s/brand-new' },
    });
    expect((await store.findSpaceByInviteCode('brand-new'))?.id).toBe(SPACE);
    expect(await store.findSpaceByInviteCode('code-1')).toBeNull();
    expect((await store.findSpaceByInviteCode('code-2'))?.id).toBe('space-2');
  });

  it('writes an event whose detail does not contain the code', async () => {
    nextCodes = ['secret-code'];
    await service.rotateInvite(SPACE, 'u-OWNER');
    const events = store.moderationEventsOf(SPACE);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ kind: 'INVITE_ROTATE', targetId: null });
    expect(JSON.stringify(events)).not.toContain('secret-code');
  });

  it('retries with a new code when the first collides with another Space or the current code', async () => {
    nextCodes = ['code-2', 'code-1', 'unique'];
    const result = await service.rotateInvite(SPACE, 'u-OWNER');
    expect(result).toMatchObject({ ok: true, value: { inviteCode: 'unique' } });
  });

  it('gives up with the save error after repeated collisions and changes nothing', async () => {
    nextCodes = Array.from({ length: 10 }, () => 'code-2');
    const result = await service.rotateInvite(SPACE, 'u-OWNER');
    expect(result.ok).toBe(false);
    expect((await store.findSpace(SPACE))?.inviteCode).toBe('code-1');
    expect(kinds()).toEqual([]);
  });

  it('denies Members and Guests without using up a code', async () => {
    nextCodes = ['x'];
    expect(await service.rotateInvite(SPACE, 'u-MEMBER')).toEqual(FORBIDDEN);
    expect(await service.rotateInvite(SPACE, 'u-GUEST')).toEqual(FORBIDDEN);
    expect((await store.findSpace(SPACE))?.inviteCode).toBe('code-1');
  });

  it('rolls the new code back when the audit write fails', async () => {
    failing.add('appendModerationEvent');
    expect((await service.rotateInvite(SPACE, 'u-OWNER')).ok).toBe(false);
    expect((await store.findSpace(SPACE))?.inviteCode).toBe('code-1');
  });
});

describe('recordEvent', () => {
  it('stores the event for a member who is not banned', async () => {
    const result = await service.recordEvent({
      spaceId: SPACE,
      actorId: 'u-ADMIN',
      targetId: 'u-MEMBER',
      kind: 'DESK_CLEAR',
    });
    expect(result.ok).toBe(true);
    expect(kinds()).toEqual(['DESK_CLEAR']);
  });

  it('refuses a banned actor and reports a failed write', async () => {
    store.forceBan(SPACE, 'u-ADMIN', true);
    const entry = {
      spaceId: SPACE,
      actorId: 'u-ADMIN',
      targetId: null,
      kind: 'DESK_ASSIGN',
    } as const;
    expect((await service.recordEvent(entry)).ok).toBe(false);
    store.forceBan(SPACE, 'u-ADMIN', false);
    failing.add('appendModerationEvent');
    expect((await service.recordEvent(entry)).ok).toBe(false);
  });
});

describe('denials never reveal the target', () => {
  it('returns the same result for an existing target, a missing target, and a higher-ranked target', async () => {
    const results = [
      await service.kick(SPACE, 'u-MEMBER', 'u-OWNER'),
      await service.kick(SPACE, 'u-MEMBER', 'ghost'),
      await service.ban(SPACE, 'u-MEMBER', 'u-GUEST'),
      await service.unban(SPACE, 'u-MEMBER', 'ghost'),
      await service.changeRole(SPACE, 'u-MEMBER', 'u-GUEST', 'ADMIN'),
      await service.changeRole(SPACE, 'u-ADMIN', 'ghost', 'MEMBER'),
      await service.kick(SPACE, 'u-ADMIN', 'u-OWNER'),
      await service.kick(SPACE, 'u-ADMIN', 'admin-2'),
    ];
    for (const r of results) expect(r).toEqual(FORBIDDEN);
  });
});
