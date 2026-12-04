import { beforeAll, describe, expect, it } from 'vitest';
import { SPACE_NAME_RULE_MESSAGE } from '@hollowmere/shared';
import { MemorySpaceStore, type MemorySpaceStoreOptions } from './memory-space-store';
import {
  createSpaceService,
  generateSpaceId,
  inviteLinkFor,
  isSpaceId,
  parseInviteLink,
  SPACE_NOT_CREATED_MESSAGE,
  SPACE_NOT_FOUND_MESSAGE,
} from './space-service';
import {
  HOLLOWMERE_OFFICE_TEMPLATE,
  loadTemplateCatalog,
  type TemplateCatalog,
} from './space-templates';

let templates: TemplateCatalog;

beforeAll(async () => {
  const catalog = await loadTemplateCatalog();
  if (!catalog.ok) throw new Error(catalog.error.message);
  templates = catalog.value;
});

function setup(options: MemorySpaceStoreOptions = {}, newSpaceId?: () => string) {
  const store = new MemorySpaceStore(options);
  const service = createSpaceService({ store, templates, newSpaceId });
  return { store, service };
}

async function createOk(service: ReturnType<typeof setup>['service'], name = 'Kiroween HQ') {
  const result = await service.createSpace('owner-1', HOLLOWMERE_OFFICE_TEMPLATE, name);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

describe('loadTemplateCatalog', () => {
  it('loads the Hollowmere Office Template as a frozen Map_File document', () => {
    const office = templates.get(HOLLOWMERE_OFFICE_TEMPLATE);
    expect(office).toBeTypeOf('object');
    expect(Object.isFrozen(office)).toBe(true);
  });

  it('returns an error instead of throwing when the Map_File is missing', async () => {
    const result = await loadTemplateCatalog('does-not-exist.json');
    expect(result.ok).toBe(false);
  });
});

describe('createSpace', () => {
  it('creates the Space with the trimmed name, an Owner member, and a /s/{id} Invite_Link', async () => {
    const { store, service } = setup();
    const created = await createOk(service, '  Kiroween HQ  ');

    expect(created.space.name).toBe('Kiroween HQ');
    expect(created.space.template).toBe(HOLLOWMERE_OFFICE_TEMPLATE);
    expect(isSpaceId(created.space.id)).toBe(true);
    expect(created.space.inviteCode).not.toBe(created.space.id);
    expect(isSpaceId(created.space.inviteCode)).toBe(true);
    expect(created.inviteLink).toBe(`/s/${created.space.inviteCode}`);
    expect(created.owner).toEqual({
      spaceId: created.space.id,
      userId: 'owner-1',
      role: 'OWNER',
      banned: false,
    });
    expect(store.membersOf(created.space.id)).toHaveLength(1);
    expect(store.counts()).toEqual({ spaces: 1, members: 1 });
  });

  it('stores a deep copy of the Template map that can change without changing the Template', async () => {
    const { store, service } = setup();
    const { space } = await createOk(service);
    const template = templates.get(HOLLOWMERE_OFFICE_TEMPLATE);
    const stored = (await store.findSpaceMap(space.id)) as Record<string, unknown>;

    expect(stored).toEqual(template);
    expect(stored).not.toBe(template);
    expect(Object.isFrozen(stored)).toBe(false);
    stored['width'] = -1;
    expect((template as Record<string, unknown>)['width']).not.toBe(-1);
  });

  it('gives every Space its own Invite_Link', async () => {
    const { service } = setup();
    const a = await createOk(service, 'A');
    const b = await createOk(service, 'B');
    expect(a.inviteLink).not.toBe(b.inviteLink);
  });

  it.each([
    ['empty', ''],
    ['whitespace only', ' \t\n '],
    ['65 characters', 'x'.repeat(65)],
  ])('rejects a %s name and stores nothing', async (_label, name) => {
    const { store, service } = setup();
    const result = await service.createSpace('owner-1', HOLLOWMERE_OFFICE_TEMPLATE, name);
    expect(result).toEqual({
      ok: false,
      error: { field: 'name', message: SPACE_NAME_RULE_MESSAGE },
    });
    expect(store.counts()).toEqual({ spaces: 0, members: 0 });
  });

  it('accepts a 64-character name', async () => {
    const { service } = setup();
    const created = await createOk(service, 'x'.repeat(64));
    expect(created.space.name).toHaveLength(64);
  });

  it('rejects an unknown Template and stores nothing', async () => {
    const { store, service } = setup();
    const result = await service.createSpace('owner-1', 'Crypt', 'My Space');
    expect(result).toEqual({
      ok: false,
      error: { field: 'template', message: 'Template "Crypt" does not exist' },
    });
    expect(store.counts()).toEqual({ spaces: 0, members: 0 });
  });

  it.each(['insertSpace', 'insertMember', 'countMembersWithRole'] as const)(
    'rolls everything back when %s fails',
    async (operation) => {
      const { store, service } = setup({ failOn: (op) => op === operation });
      const result = await service.createSpace('owner-1', HOLLOWMERE_OFFICE_TEMPLATE, 'My Space');
      expect(result).toEqual({
        ok: false,
        error: { field: 'space', message: SPACE_NOT_CREATED_MESSAGE },
      });
      expect(store.counts()).toEqual({ spaces: 0, members: 0 });
    },
  );

  it('fails without changing the existing Space when the new id collides', async () => {
    const fixedId = generateSpaceId();
    const { store, service } = setup({}, () => fixedId);
    await createOk(service, 'First');
    const second = await service.createSpace('owner-2', HOLLOWMERE_OFFICE_TEMPLATE, 'Second');

    expect(second.ok).toBe(false);
    expect(store.counts()).toEqual({ spaces: 1, members: 1 });
    expect((await store.findSpace(fixedId))?.name).toBe('First');
  });

  it('generates an Invite_Code separate from the id for every Space', async () => {
    const { service } = setup();
    const codes = new Set<string>();
    for (let i = 0; i < 20; i++) {
      const { space } = await createOk(service, `S${i}`);
      expect(space.inviteCode).not.toBe(space.id);
      codes.add(space.inviteCode);
    }
    expect(codes.size).toBe(20);
  });

  it('fails and stores nothing when the generated code collides with another Space', async () => {
    const fixed = generateSpaceId();
    const store = new MemorySpaceStore();
    const service = createSpaceService({ store, templates, newInviteCode: () => fixed });
    await createOk(service, 'First');
    const second = await service.createSpace('owner-2', HOLLOWMERE_OFFICE_TEMPLATE, 'Second');
    expect(second.ok).toBe(false);
    expect(store.counts()).toEqual({ spaces: 1, members: 1 });
  });

  it('reports a malformed generated code as a creation failure', async () => {
    const store = new MemorySpaceStore();
    const service = createSpaceService({ store, templates, newInviteCode: () => 'bad' });
    const result = await service.createSpace('owner-1', HOLLOWMERE_OFFICE_TEMPLATE, 'S');
    expect(result.ok).toBe(false);
    expect(store.counts()).toEqual({ spaces: 0, members: 0 });
  });

  it('reports a malformed generated id as a creation failure', async () => {
    const { store, service } = setup({}, () => '../not-an-id');
    const result = await service.createSpace('owner-1', HOLLOWMERE_OFFICE_TEMPLATE, 'My Space');
    expect(result.ok).toBe(false);
    expect(store.counts()).toEqual({ spaces: 0, members: 0 });
  });
});

describe('parseInviteLink and resolveInvite', () => {
  it('generates 22-character URL-safe ids', () => {
    const ids = new Set(Array.from({ length: 50 }, generateSpaceId));
    expect(ids.size).toBe(50);
    for (const id of ids) expect(isSpaceId(id)).toBe(true);
  });

  it('accepts the path form and an absolute http(s) URL', () => {
    const id = generateSpaceId();
    expect(parseInviteLink(inviteLinkFor(id))).toEqual({ ok: true, value: id });
    expect(parseInviteLink(`https://hollowmere.example/s/${id}`)).toEqual({ ok: true, value: id });
    expect(parseInviteLink(`http://localhost:5173/s/${id}/`)).toEqual({ ok: true, value: id });
  });

  it.each([
    '',
    '/s/',
    '/s/short',
    '/x/AAAAAAAAAAAAAAAAAAAAAA',
    '/s/AAAAAAAAAAAAAAAAAAAAAA/extra',
    '/s/AAAAAAAAAAAAAAAAAAAA%2F',
    'ftp://example.com/s/AAAAAAAAAAAAAAAAAAAAAA',
    'not a url',
  ])('rejects the malformed link %j', (link) => {
    expect(parseInviteLink(link)).toEqual({
      ok: false,
      error: { field: 'invite', message: SPACE_NOT_FOUND_MESSAGE },
    });
  });

  it('resolves an Invite_Link back to its Space', async () => {
    const { service } = setup();
    const a = await createOk(service, 'A');
    const b = await createOk(service, 'B');
    expect(await service.resolveInvite(a.inviteLink)).toEqual({ ok: true, value: a.space });
    expect(await service.resolveInvite(b.inviteLink)).toEqual({ ok: true, value: b.space });
  });

  it('does not resolve the Space id as a code, and a replaced code stops resolving', async () => {
    const { store, service } = setup();
    const { space, inviteLink } = await createOk(service);
    expect((await service.resolveInvite(inviteLinkFor(space.id))).ok).toBe(false);

    const fresh = generateSpaceId();
    await store.setInviteCode(space.id, fresh);
    expect((await service.resolveInvite(inviteLink)).ok).toBe(false);
    const resolved = await service.resolveInvite(inviteLinkFor(fresh));
    expect(resolved).toEqual({ ok: true, value: { ...space, inviteCode: fresh } });
  });

  it('resolves a migrated Space whose code equals its id', async () => {
    const { store, service } = setup();
    const id = generateSpaceId();
    await store.insertSpace({ id, name: 'Old', template: 'x', inviteCode: id, mapJson: {} });
    const result = await service.resolveInvite(inviteLinkFor(id));
    expect(result.ok && result.value.id).toBe(id);
  });

  it('returns not-found for a well-formed link with no Space', async () => {
    const { service } = setup();
    const result = await service.resolveInvite(inviteLinkFor(generateSpaceId()));
    expect(result).toEqual({
      ok: false,
      error: { field: 'invite', message: SPACE_NOT_FOUND_MESSAGE },
    });
  });

  it('rejects a malformed link without touching the store', async () => {
    const touched: string[] = [];
    const { service } = setup({
      failOn: (op) => {
        touched.push(op);
        return true;
      },
    });
    const result = await service.resolveInvite('/s/../../etc/passwd');
    expect(result.ok).toBe(false);
    expect(touched).toEqual([]);
  });
});

describe('ensureMember', () => {
  it('gives a new visitor the configured join Role, and keeps existing Roles (Req 58.7)', async () => {
    const store = new MemorySpaceStore();
    const service = createSpaceService({ store, templates, joinRole: 'MEMBER' });
    const { space } = await createOk(service);
    const joined = await service.ensureMember(space.id, 'visitor-1');
    expect(joined.ok && joined.value.member.role).toBe('MEMBER');
    const owner = await service.ensureMember(space.id, 'owner-1');
    expect(owner.ok && owner.value.member.role).toBe('OWNER');
    expect(await store.countMembersWithRole(space.id, 'OWNER')).toBe(1);
  });

  it('creates a Guest member with banned = false for a new visitor', async () => {
    const { store, service } = setup();
    const { space } = await createOk(service);
    const result = await service.ensureMember(space.id, 'guest-1');

    expect(result).toEqual({
      ok: true,
      value: {
        member: { spaceId: space.id, userId: 'guest-1', role: 'GUEST', banned: false },
        created: true,
      },
    });
    expect(store.counts().members).toBe(2);
  });

  it('keeps an existing record and creates no second one', async () => {
    const { store, service } = setup();
    const { space } = await createOk(service);
    await service.ensureMember(space.id, 'guest-1');
    const again = await service.ensureMember(space.id, 'guest-1');

    expect(again.ok && again.value.created).toBe(false);
    expect(store.membersOf(space.id).filter((m) => m.userId === 'guest-1')).toHaveLength(1);
  });

  it('keeps the Owner as Owner when the Owner joins through the Invite_Link', async () => {
    const { store, service } = setup();
    const { space } = await createOk(service);
    const result = await service.ensureMember(space.id, 'owner-1');

    expect(result.ok && result.value).toEqual({
      member: { spaceId: space.id, userId: 'owner-1', role: 'OWNER', banned: false },
      created: false,
    });
    expect(await store.countMembersWithRole(space.id, 'OWNER')).toBe(1);
  });

  it('creates exactly one record when the same visitor joins concurrently', async () => {
    const { store, service } = setup();
    const { space } = await createOk(service);
    const results = await Promise.all(
      Array.from({ length: 5 }, () => service.ensureMember(space.id, 'guest-1')),
    );

    expect(results.filter((r) => r.ok && r.value.created)).toHaveLength(1);
    expect(store.membersOf(space.id).filter((m) => m.userId === 'guest-1')).toHaveLength(1);
  });

  it('keeps exactly one Owner however many visitors join', async () => {
    const { store, service } = setup();
    const { space } = await createOk(service);
    for (let i = 0; i < 10; i++) await service.ensureMember(space.id, `guest-${i}`);
    expect(await store.countMembersWithRole(space.id, 'OWNER')).toBe(1);
    expect(await store.countMembersWithRole(space.id, 'GUEST')).toBe(10);
  });

  it('returns not-found for an unknown or malformed Space id and stores nothing', async () => {
    const { store, service } = setup();
    const notFound = { ok: false, error: { field: 'spaceId', message: SPACE_NOT_FOUND_MESSAGE } };
    expect(await service.ensureMember(generateSpaceId(), 'guest-1')).toEqual(notFound);
    expect(await service.ensureMember('nope', 'guest-1')).toEqual(notFound);
    expect(store.counts()).toEqual({ spaces: 0, members: 0 });
  });
});
