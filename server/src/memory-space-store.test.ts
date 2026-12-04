import { describe, expect, it } from 'vitest';
import { MemorySpaceStore } from './memory-space-store';

const space = {
  id: 'space-1',
  name: 'S',
  template: 'Hollowmere Office',
  inviteCode: 'code-1',
  mapJson: { width: 2 },
};

describe('MemorySpaceStore', () => {
  it('commits every write of a transaction that resolves', async () => {
    const store = new MemorySpaceStore();
    await store.transaction(async (tx) => {
      await tx.insertSpace(space);
      await tx.insertMember({ spaceId: 'space-1', userId: 'u1', role: 'OWNER' });
    });
    expect(store.counts()).toEqual({ spaces: 1, members: 1 });
  });

  it('keeps no write of a transaction that rejects', async () => {
    const store = new MemorySpaceStore();
    await expect(
      store.transaction(async (tx) => {
        await tx.insertSpace(space);
        await tx.insertMember({ spaceId: 'space-1', userId: 'u1', role: 'OWNER' });
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(store.counts()).toEqual({ spaces: 0, members: 0 });
    expect(await store.findSpace('space-1')).toBeNull();
  });

  it('rejects a duplicate member and a member of a missing Space', async () => {
    const store = new MemorySpaceStore();
    await store.insertSpace(space);
    await store.insertMember({ spaceId: 'space-1', userId: 'u1', role: 'OWNER' });
    await expect(
      store.insertMember({ spaceId: 'space-1', userId: 'u1', role: 'GUEST' }),
    ).rejects.toThrow();
    await expect(
      store.insertMember({ spaceId: 'missing', userId: 'u1', role: 'GUEST' }),
    ).rejects.toThrow();
    expect(
      await store.insertMemberIfAbsent({ spaceId: 'space-1', userId: 'u1', role: 'GUEST' }),
    ).toBe(false);
    expect((await store.findMember('space-1', 'u1'))?.role).toBe('OWNER');
  });

  it('stores a copy of the map, so the caller cannot change it afterwards', async () => {
    const store = new MemorySpaceStore();
    const mapJson = { width: 2 };
    await store.insertSpace({ ...space, mapJson });
    mapJson.width = 99;
    expect(await store.findSpaceMap('space-1')).toEqual({ width: 2 });
  });

  it('refuses to use a transaction handle after the transaction ends', async () => {
    const store = new MemorySpaceStore();
    let leaked: Parameters<Parameters<MemorySpaceStore['transaction']>[0]>[0] | undefined;
    await store.transaction(async (tx) => {
      leaked = tx;
    });
    await expect(leaked!.findSpace('space-1')).rejects.toThrow('already finished');
  });

  it('stores and finds the Invite_Code of a Space', async () => {
    const store = new MemorySpaceStore();
    await store.insertSpace(space);
    expect(await store.findSpace('space-1')).toEqual({
      id: 'space-1',
      name: 'S',
      template: 'Hollowmere Office',
      inviteCode: 'code-1',
    });
    expect((await store.findSpaceByInviteCode('code-1'))?.id).toBe('space-1');
    expect(await store.findSpaceByInviteCode('space-1')).toBeNull();
    await expect(store.insertSpace({ ...space, id: 'space-2' })).rejects.toThrow('Invite_Code');
  });
});

async function seeded() {
  const store = new MemorySpaceStore();
  await store.insertSpace(space);
  await store.insertSpace({ ...space, id: 'space-2', inviteCode: 'code-2' });
  await store.insertMember({ spaceId: 'space-1', userId: 'u1', role: 'OWNER' });
  await store.insertMember({ spaceId: 'space-1', userId: 'u2', role: 'GUEST' });
  return store;
}

describe('MemorySpaceStore member administration', () => {
  it('sets a Role and the banned flag, and reports a missing member as null', async () => {
    const store = await seeded();
    expect((await store.setMemberRole('space-1', 'u2', 'ADMIN'))?.role).toBe('ADMIN');
    expect(await store.setBanned('space-1', 'u2', true)).toEqual({
      spaceId: 'space-1',
      userId: 'u2',
      role: 'ADMIN',
      banned: true,
    });
    expect((await store.findMember('space-1', 'u2'))?.banned).toBe(true);
    expect(await store.setMemberRole('space-1', 'nobody', 'ADMIN')).toBeNull();
    expect(await store.setBanned('space-2', 'u2', true)).toBeNull();
    expect(await store.countMembersWithRole('space-1', 'OWNER')).toBe(1);
  });

  it('lists the members of one Space, banned ones included, with display names', async () => {
    const store = await seeded();
    store.setDisplayName('u1', 'Casper');
    await store.setBanned('space-1', 'u2', true);
    await store.insertMember({ spaceId: 'space-2', userId: 'u3', role: 'OWNER' });
    const list = await store.listMembers('space-1');
    expect(list).toEqual([
      { spaceId: 'space-1', userId: 'u1', role: 'OWNER', banned: false, displayName: 'Casper' },
      { spaceId: 'space-1', userId: 'u2', role: 'GUEST', banned: true, displayName: null },
    ]);
    expect(await store.listMembers('missing')).toEqual([]);
  });

  it('renames a Space', async () => {
    const store = await seeded();
    expect((await store.renameSpace('space-1', 'New name'))?.name).toBe('New name');
    expect((await store.findSpace('space-1'))?.name).toBe('New name');
    expect(await store.renameSpace('missing', 'x')).toBeNull();
  });

  it('replaces the Invite_Code, rejecting a code another Space uses', async () => {
    const store = await seeded();
    expect((await store.setInviteCode('space-1', 'code-3'))?.inviteCode).toBe('code-3');
    expect(await store.findSpaceByInviteCode('code-1')).toBeNull();
    expect((await store.findSpaceByInviteCode('code-3'))?.id).toBe('space-1');
    await expect(store.setInviteCode('space-1', 'code-2')).rejects.toThrow('Invite_Code');
    expect((await store.findSpace('space-1'))?.inviteCode).toBe('code-3');
    // Setting a Space's own current code again is not a duplicate.
    expect((await store.setInviteCode('space-1', 'code-3'))?.inviteCode).toBe('code-3');
    expect(await store.setInviteCode('missing', 'code-9')).toBeNull();
  });

  it('rolls back administration writes of a transaction that rejects', async () => {
    const store = await seeded();
    await expect(
      store.transaction(async (tx) => {
        await tx.setMemberRole('space-1', 'u2', 'ADMIN');
        await tx.setBanned('space-1', 'u2', true);
        await tx.renameSpace('space-1', 'Renamed');
        await tx.setInviteCode('space-1', 'code-3');
        await tx.upsertDeskClaim({
          spaceId: 'space-1',
          deskId: 'd1',
          userId: 'u2',
          assignedById: null,
        });
        await tx.appendModerationEvent({
          spaceId: 'space-1',
          actorId: 'u1',
          targetId: 'u2',
          kind: 'BAN',
        });
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(await store.findMember('space-1', 'u2')).toMatchObject({ role: 'GUEST', banned: false });
    expect(await store.findSpace('space-1')).toMatchObject({
      name: 'S',
      inviteCode: 'code-1',
    });
    expect(await store.listDeskClaims('space-1')).toEqual([]);
    expect(store.moderationEventsOf('space-1')).toEqual([]);
  });

  it('fails an operation by injection without changing anything', async () => {
    const store = new MemorySpaceStore({ failOn: (op) => op === 'setBanned' });
    await store.insertSpace(space);
    await store.insertMember({ spaceId: 'space-1', userId: 'u1', role: 'GUEST' });
    await expect(store.setBanned('space-1', 'u1', true)).rejects.toThrow('injected');
    expect((await store.findMember('space-1', 'u1'))?.banned).toBe(false);
  });
});

describe('MemorySpaceStore desk claims', () => {
  const claim = (deskId: string, userId: string, assignedById: string | null = null) => ({
    spaceId: 'space-1',
    deskId,
    userId,
    assignedById,
  });

  it('keeps one claim per desk and one claim per member', async () => {
    const store = await seeded();
    await store.upsertDeskClaim(claim('d1', 'u1'));
    // Another member takes the same desk: the first claim is replaced.
    await store.upsertDeskClaim(claim('d1', 'u2', 'u1'));
    expect(await store.listDeskClaims('space-1')).toEqual([claim('d1', 'u2', 'u1')]);
    // The same member claims another desk: the old desk is freed.
    await store.upsertDeskClaim(claim('d2', 'u2'));
    expect(await store.listDeskClaims('space-1')).toEqual([claim('d2', 'u2')]);
    // Claims of other Spaces are not touched.
    await store.upsertDeskClaim({ ...claim('d2', 'u2'), spaceId: 'space-2' });
    expect(await store.listDeskClaims('space-1')).toHaveLength(1);
    expect(await store.listDeskClaims('space-2')).toHaveLength(1);
    await expect(
      store.upsertDeskClaim({ ...claim('d1', 'u1'), spaceId: 'missing' }),
    ).rejects.toThrow();
  });

  it('deletes a claim by desk or by member and reports whether one existed', async () => {
    const store = await seeded();
    await store.upsertDeskClaim(claim('d1', 'u1'));
    await store.upsertDeskClaim(claim('d2', 'u2'));
    expect(await store.deleteDeskClaimByDesk('space-1', 'd1')).toBe(true);
    expect(await store.deleteDeskClaimByDesk('space-1', 'd1')).toBe(false);
    expect(await store.deleteDeskClaimByUser('space-1', 'u2')).toBe(true);
    expect(await store.deleteDeskClaimByUser('space-1', 'u2')).toBe(false);
    expect(await store.listDeskClaims('space-1')).toEqual([]);
  });

  it('rolls back a replacing claim of a transaction that rejects', async () => {
    const store = await seeded();
    await store.upsertDeskClaim(claim('d1', 'u1'));
    await expect(
      store.transaction(async (tx) => {
        await tx.upsertDeskClaim(claim('d1', 'u2'));
        await tx.deleteDeskClaimByUser('space-1', 'u2');
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(await store.listDeskClaims('space-1')).toEqual([claim('d1', 'u1')]);
  });
});

describe('MemorySpaceStore moderation events', () => {
  it('appends events in order and rejects an event for a missing Space', async () => {
    const store = await seeded();
    await store.appendModerationEvent({
      spaceId: 'space-1',
      actorId: 'u1',
      targetId: 'u2',
      kind: 'ROLE_CHANGE',
      detail: { from: 'GUEST', to: 'ADMIN' },
    });
    await store.appendModerationEvent({
      spaceId: 'space-1',
      actorId: 'u1',
      targetId: null,
      kind: 'INVITE_ROTATE',
    });
    expect(store.moderationEventsOf('space-1')).toEqual([
      {
        spaceId: 'space-1',
        actorId: 'u1',
        targetId: 'u2',
        kind: 'ROLE_CHANGE',
        detail: { from: 'GUEST', to: 'ADMIN' },
      },
      { spaceId: 'space-1', actorId: 'u1', targetId: null, kind: 'INVITE_ROTATE', detail: null },
    ]);
    expect(store.moderationEventsOf('space-2')).toEqual([]);
    await expect(
      store.appendModerationEvent({
        spaceId: 'missing',
        actorId: 'u1',
        targetId: null,
        kind: 'KICK',
      }),
    ).rejects.toThrow();
  });
});
