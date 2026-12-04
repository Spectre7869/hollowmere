import { beforeEach, describe, expect, it } from 'vitest';
import { FORBIDDEN_MESSAGE, type SpaceRole } from '@hollowmere/shared';
import { createPermissionService, type PermissionService } from './permission-service';
import { MemorySpaceStore } from './memory-space-store';
import { ACCESS_DENIED_MESSAGE } from './session-service';

const SPACE = 'space-1';
const ACCESS = { ok: false, error: { field: 'access', message: ACCESS_DENIED_MESSAGE } };
const FORBIDDEN = { ok: false, error: { field: 'permission', message: FORBIDDEN_MESSAGE } };

let store: MemorySpaceStore;
let service: PermissionService;

async function addMember(userId: string, role: SpaceRole, banned = false): Promise<void> {
  await store.insertMember({ spaceId: SPACE, userId, role });
  if (banned) await store.setBanned(SPACE, userId, true);
}

beforeEach(async () => {
  store = new MemorySpaceStore();
  await store.insertSpace({
    id: SPACE,
    name: 'Haunt',
    template: 'hollowmere-office',
    inviteCode: 'code',
    mapJson: {},
  });
  service = createPermissionService(store);
  await addMember('owner', 'OWNER');
  await addMember('admin', 'ADMIN');
  await addMember('admin2', 'ADMIN');
  await addMember('member', 'MEMBER');
  await addMember('guest', 'GUEST');
  await addMember('banned', 'MEMBER', true);
});

describe('authorize', () => {
  it('grants a Permission by the stored Role', async () => {
    const granted = await service.authorize(SPACE, 'member', 'desk.claim');
    expect(granted).toMatchObject({ ok: true, value: { userId: 'member', role: 'MEMBER' } });
    expect((await service.authorize(SPACE, 'owner', 'space.settings')).ok).toBe(true);
  });

  it('denies a lower Role with the single forbidden message', async () => {
    expect(await service.authorize(SPACE, 'guest', 'desk.claim')).toEqual(FORBIDDEN);
    expect(await service.authorize(SPACE, 'member', 'members.view')).toEqual(FORBIDDEN);
  });

  it('answers "Access denied" for a banned or missing member, whatever the Permission', async () => {
    for (const permission of ['chat.send', 'members.moderate'] as const) {
      expect(await service.authorize(SPACE, 'banned', permission)).toEqual(ACCESS);
      expect(await service.authorize(SPACE, 'nobody', permission)).toEqual(ACCESS);
      expect(await service.authorize('other-space', 'owner', permission)).toEqual(ACCESS);
    }
  });
});

describe('authorizeTargeted', () => {
  it('returns both records when the rank rule allows it', async () => {
    const result = await service.authorizeTargeted('kick', SPACE, 'admin', 'member');
    expect(result).toMatchObject({
      ok: true,
      value: { actor: { userId: 'admin' }, target: { userId: 'member' } },
    });
    const role = await service.authorizeTargeted('role', SPACE, 'owner', 'admin', 'GUEST');
    expect(role.ok).toBe(true);
  });

  it('allows unban of a banned target', async () => {
    expect((await service.authorizeTargeted('unban', SPACE, 'admin', 'banned')).ok).toBe(true);
  });

  it('gives an identical denial for every target: higher, equal, self, owner, and missing', async () => {
    const targets = ['owner', 'admin', 'admin2', 'admin', 'missing-user'];
    for (const target of targets) {
      expect(await service.authorizeTargeted('kick', SPACE, 'admin', target)).toEqual(FORBIDDEN);
    }
    // A Member lacking members.moderate gets the same result for an existing and a missing target.
    expect(await service.authorizeTargeted('ban', SPACE, 'member', 'guest')).toEqual(FORBIDDEN);
    expect(await service.authorizeTargeted('ban', SPACE, 'member', 'missing-user')).toEqual(
      FORBIDDEN,
    );
    expect(await service.authorizeTargeted('role', SPACE, 'owner', 'owner', 'ADMIN')).toEqual(
      FORBIDDEN,
    );
    expect(await service.authorizeTargeted('role', SPACE, 'owner', 'guest')).toEqual(FORBIDDEN);
  });

  it('answers "Access denied" for a banned or missing actor, whatever the target', async () => {
    for (const target of ['guest', 'missing-user']) {
      expect(await service.authorizeTargeted('kick', SPACE, 'banned', target)).toEqual(ACCESS);
      expect(await service.authorizeTargeted('kick', SPACE, 'nobody', target)).toEqual(ACCESS);
    }
  });
});
