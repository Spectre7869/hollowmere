import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ACTION_DENIED_MESSAGE,
  ADMIN_BAN_MESSAGE,
  ADMIN_KICK_MESSAGE,
  ADMIN_RENAME_MESSAGE,
  ADMIN_RESULT_MESSAGE,
  ADMIN_ROLE_MESSAGE,
  ADMIN_ROTATE_INVITE_MESSAGE,
  ADMIN_UNBAN_MESSAGE,
  BANNED_CLOSE_CODE,
  FORBIDDEN_MESSAGE,
  KICKED_CLOSE_CODE,
  MEMBERS_CHANGED_MESSAGE,
  ROLE_MESSAGE,
  SESSION_ENDED_MESSAGE,
  SPACE_NAME_RULE_MESSAGE,
  SPACE_RENAMED_MESSAGE,
  type GameMap,
  type PartCatalog,
  type SpaceRole,
} from '@hollowmere/shared';
import { MemoryChatStore } from '../chat-store';
import { MemoryLastPositionStore } from '../last-position-store';
import { MemorySessionStore } from '../memory-session-store';
import { MemorySpaceStore } from '../memory-space-store';
import { createModerationService } from '../moderation-service';
import { loadPartCatalog } from '../part-catalog';
import { SpaceState } from '../presence-schema';
import { createRateLimits } from '../rate-limits';
import { createSpaceService, inviteLinkFor } from '../space-service';
import { BANNED_MESSAGE, KICKED_MESSAGE, SpaceWorld } from '../space-world';
import { createAdminActions, NOT_IN_WORLD_MESSAGE } from './admin-actions';
import { RATE_DENIED_MESSAGE, type WorldActionMap } from './context';

const SPACE = 'space-1';
/** A well-formed Invite_Code (22 base64url characters) so `resolveInvite` accepts it. */
const OLD_CODE = 'O'.repeat(22);
const PUBLIC_ORIGIN = 'https://hollowmere.example.test';

interface Sent {
  sessionId: string;
  type: string;
  payload: Record<string, unknown>;
}

let catalog: PartCatalog;
let world: SpaceWorld;
let store: MemorySpaceStore;
let sent: Sent[];
let closed: { sessionId: string; code: number }[];
let ejected: string[];
let admitted: string[];
let claimsRemoved: string[];
let actions: WorldActionMap;
let nowMs: number;

function office(): GameMap {
  const count = 64;
  const empty = (): number[] => new Array<number>(count).fill(0);
  return {
    width: 8,
    height: 8,
    tileSize: 32,
    layers: {
      floor: new Array<number>(count).fill(1),
      walls: empty(),
      objects: empty(),
      aboveAvatar: empty(),
      effects: empty(),
    },
    objects: [],
    areas: [{ name: 'Pumpkin Patch', type: 'spawn', col: 0, row: 5, w: 8, h: 3 }],
  };
}

beforeAll(async () => {
  const loaded = await loadPartCatalog();
  if (!loaded.ok) throw new Error(loaded.error.message);
  catalog = loaded.value;
});
const sid = (userId: string): string => `s-${userId}`;
const to = (userId: string, type: string): Sent[] =>
  sent.filter((m) => m.sessionId === sid(userId) && m.type === type);
const lastDenied = (userId: string): Record<string, unknown> | undefined =>
  to(userId, ACTION_DENIED_MESSAGE).at(-1)?.payload;

async function addMember(userId: string, role: SpaceRole, online = true): Promise<void> {
  await store.insertMember({ spaceId: SPACE, userId, role });
  if (online) {
    await world.join(sid(userId), { userId, name: userId, avatarConfig: '{}', role });
  }
}

beforeEach(async () => {
  vi.useFakeTimers();
  nowMs = 1_000_000;
  vi.setSystemTime(nowMs);
  sent = [];
  closed = [];
  ejected = [];
  admitted = [];
  claimsRemoved = [];
  store = new MemorySpaceStore();
  await store.insertSpace({
    id: SPACE,
    name: 'Haunt',
    template: 'hollowmere-office',
    inviteCode: OLD_CODE,
    mapJson: {},
  });
  world = new SpaceWorld({
    spaceId: SPACE,
    map: office(),
    state: new SpaceState(),
    positions: new MemoryLastPositionStore(),
    send: () => undefined,
    catalog,
    profiles: new MemorySessionStore(),
    rejectAvatar: () => undefined,
    chats: new MemoryChatStore(),
    members: store,
    sendChat: () => undefined,
    rejectChat: () => undefined,
    sendMessage: (sessionId, type, payload) =>
      sent.push({ sessionId, type, payload: payload as Record<string, unknown> }),
    closeClient: (sessionId, code) => closed.push({ sessionId, code }),
    media: {
      presenceChanged: () => undefined,
      left: () => undefined,
      eject: (u) => ejected.push(u),
    },
    limits: createRateLimits(() => Date.now()),
    random: { next: () => 0.5 },
    log: () => undefined,
  });
  actions = createAdminActions({
    moderation: createModerationService({ store, log: () => undefined }),
    origins: { publicOrigin: PUBLIC_ORIGIN, allowedOrigins: ['http://localhost:5173'] },
    disconnectUser: (userId, reason) => world.disconnectUser(userId, reason),
    media: { eject: (u) => ejected.push(u), admit: (u) => admitted.push(u) },
    removeDeskClaim: (u) => claimsRemoved.push(u),
  })(world.context);
  await addMember('owner', 'OWNER');
  await addMember('admin', 'ADMIN');
  await addMember('member', 'MEMBER');
  await addMember('guest', 'GUEST');
});

afterEach(() => {
  vi.useRealTimers();
});

const memberOf = (userId: string) => store.membersOf(SPACE).find((m) => m.userId === userId);
const act = (type: string, from: string, message: unknown): Promise<void> =>
  Promise.resolve(actions[type]?.(sid(from), message));

describe('admin:role', () => {
  it('stores the role, pushes it to the target at once, and informs the member-list viewers', async () => {
    await act(ADMIN_ROLE_MESSAGE, 'owner', { userId: 'member', role: 'ADMIN' });
    expect(memberOf('member')?.role).toBe('ADMIN');
    expect(to('member', ROLE_MESSAGE).at(-1)?.payload).toEqual({ role: 'ADMIN' });
    expect(world.roleOf(sid('member'))).toBe('ADMIN');
    expect(to('owner', ADMIN_RESULT_MESSAGE).at(-1)?.payload).toEqual({
      action: ADMIN_ROLE_MESSAGE,
      ok: true,
    });
    // The new Admin and the old ones hear it; Members and Guests do not.
    expect(to('member', MEMBERS_CHANGED_MESSAGE)).toHaveLength(1);
    expect(to('admin', MEMBERS_CHANGED_MESSAGE)).toHaveLength(1);
    expect(to('owner', MEMBERS_CHANGED_MESSAGE)).toHaveLength(1);
    expect(to('guest', MEMBERS_CHANGED_MESSAGE)).toHaveLength(0);
  });

  it('changes what the target may do on its next message', async () => {
    await act(ADMIN_ROLE_MESSAGE, 'owner', { userId: 'member', role: 'ADMIN' });
    await act(ADMIN_KICK_MESSAGE, 'member', { userId: 'guest' });
    expect(to('guest', SESSION_ENDED_MESSAGE)).toHaveLength(1);
    await act(ADMIN_ROLE_MESSAGE, 'owner', { userId: 'member', role: 'MEMBER' });
    sent.length = 0;
    await act(ADMIN_BAN_MESSAGE, 'member', { userId: 'admin' });
    expect(lastDenied('member')?.reason).toBe('forbidden');
  });

  it('stores the role of an offline member and sends nothing to it', async () => {
    await addMember('away', 'MEMBER', false);
    await act(ADMIN_ROLE_MESSAGE, 'owner', { userId: 'away', role: 'GUEST' });
    expect(memberOf('away')?.role).toBe('GUEST');
    expect(to('owner', ADMIN_RESULT_MESSAGE)).toHaveLength(1);
  });

  it('reports the claim removal when a member becomes a Guest', async () => {
    await store.upsertDeskClaim({
      spaceId: SPACE,
      deskId: 'd1',
      userId: 'member',
      assignedById: null,
    });
    await act(ADMIN_ROLE_MESSAGE, 'owner', { userId: 'member', role: 'GUEST' });
    expect(claimsRemoved).toEqual(['member']);
  });

  it('rejects an invalid payload with the field and ignores a non-object', async () => {
    await act(ADMIN_ROLE_MESSAGE, 'owner', { userId: 'member', role: 'KING' });
    expect(lastDenied('owner')).toMatchObject({ reason: 'invalid', field: 'role' });
    sent.length = 0;
    await act(ADMIN_ROLE_MESSAGE, 'owner', 'nope');
    expect(sent).toEqual([]);
  });
});

describe('denials', () => {
  const requests: [string, (target: string) => unknown][] = [
    [ADMIN_ROLE_MESSAGE, (u) => ({ userId: u, role: 'MEMBER' })],
    [ADMIN_KICK_MESSAGE, (u) => ({ userId: u })],
    [ADMIN_BAN_MESSAGE, (u) => ({ userId: u })],
    [ADMIN_UNBAN_MESSAGE, (u) => ({ userId: u })],
  ];

  it.each(requests)(
    '%s: every denial has the same forbidden message, whatever the target',
    async (type, build) => {
      const results: unknown[] = [];
      // A Guest acts on an existing member, an offline member, and a User that does not exist.
      await addMember('away', 'MEMBER', false);
      for (const target of ['owner', 'away', 'ghost-nobody', 'guest']) {
        sent.length = 0;
        await act(type, 'guest', build(target));
        results.push(lastDenied('guest'));
      }
      for (const r of results) {
        expect(r).toEqual({ action: type, reason: 'forbidden', message: FORBIDDEN_MESSAGE });
      }
    },
  );

  it.each(requests)('%s: targeting yourself is denied and changes nothing', async (type, build) => {
    for (const actor of ['owner', 'admin']) {
      sent.length = 0;
      await act(type, actor, build(actor));
      expect(lastDenied(actor)).toMatchObject({ reason: 'forbidden', message: FORBIDDEN_MESSAGE });
      expect(to(actor, SESSION_ENDED_MESSAGE)).toEqual([]);
    }
    expect(memberOf('admin')).toMatchObject({ role: 'ADMIN', banned: false });
    expect(closed).toEqual([]);
  });

  it('an Admin cannot act on the Owner or another Admin, and nobody learns more', async () => {
    await addMember('admin2', 'ADMIN');
    await act(ADMIN_KICK_MESSAGE, 'admin', { userId: 'owner' });
    await act(ADMIN_BAN_MESSAGE, 'admin', { userId: 'admin2' });
    expect(to('admin', ACTION_DENIED_MESSAGE).map((m) => m.payload.reason)).toEqual([
      'forbidden',
      'forbidden',
    ]);
    expect(closed).toEqual([]);
    expect(store.moderationEventsOf(SPACE)).toEqual([]);
  });
});

describe('admin:kick', () => {
  it('ends the sessions with the reason and code, removes the Presence, and ejects media', async () => {
    await act(ADMIN_KICK_MESSAGE, 'admin', { userId: 'member' });
    expect(to('member', SESSION_ENDED_MESSAGE).at(-1)?.payload).toEqual({
      reason: 'kicked',
      message: KICKED_MESSAGE,
    });
    expect(closed).toEqual([{ sessionId: sid('member'), code: KICKED_CLOSE_CODE }]);
    expect(world.presenceOf('member')).toBeUndefined();
    expect(world.sessionOf('member')).toBeNull();
    expect(ejected).toContain('member');
    expect(memberOf('member')).toMatchObject({ role: 'MEMBER', banned: false });
    expect(store.moderationEventsOf(SPACE).map((e) => e.kind)).toEqual(['KICK']);
    expect(to('admin', ADMIN_RESULT_MESSAGE)).toHaveLength(1);
    expect(to('admin', MEMBERS_CHANGED_MESSAGE)).toHaveLength(1);
  });

  it('gives a kicked session no reconnect window', async () => {
    world.drop(sid('member'));
    await act(ADMIN_KICK_MESSAGE, 'admin', { userId: 'member' });
    expect(world.reconnect(sid('member'))).toBe(false);
    expect(closed.map((c) => c.sessionId)).toEqual([sid('member')]);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(world.presenceOf('member')).toBeUndefined();
  });

  it('answers not_found for an authorized target without a Presence and records nothing', async () => {
    await addMember('away', 'MEMBER', false);
    await act(ADMIN_KICK_MESSAGE, 'admin', { userId: 'away' });
    expect(lastDenied('admin')).toEqual({
      action: ADMIN_KICK_MESSAGE,
      reason: 'not_found',
      message: NOT_IN_WORLD_MESSAGE,
    });
    expect(NOT_IN_WORLD_MESSAGE).toBe('That person is not in the World.');
    expect(store.moderationEventsOf(SPACE)).toEqual([]);
    expect(closed).toEqual([]);
    expect(to('admin', ADMIN_RESULT_MESSAGE)).toEqual([]);
  });
});

describe('admin:ban and admin:unban', () => {
  it('bans an online member: session:ended banned, close code, no reconnection', async () => {
    await act(ADMIN_BAN_MESSAGE, 'owner', { userId: 'member' });
    expect(to('member', SESSION_ENDED_MESSAGE).at(-1)?.payload).toEqual({
      reason: 'banned',
      message: BANNED_MESSAGE,
    });
    expect(closed).toEqual([{ sessionId: sid('member'), code: BANNED_CLOSE_CODE }]);
    expect(world.presenceOf('member')).toBeUndefined();
    expect(memberOf('member')?.banned).toBe(true);
    expect(ejected).toContain('member');
  });

  it('bans a member in the reconnect window so it cannot come back', async () => {
    world.drop(sid('guest'));
    await act(ADMIN_BAN_MESSAGE, 'owner', { userId: 'guest' });
    expect(world.reconnect(sid('guest'))).toBe(false);
    expect(closed).toEqual([{ sessionId: sid('guest'), code: BANNED_CLOSE_CODE }]);
    expect(to('guest', SESSION_ENDED_MESSAGE)).toEqual([]);
  });

  it('bans an offline member: flag set, no disconnect, still succeeds', async () => {
    await addMember('away', 'MEMBER', false);
    await act(ADMIN_BAN_MESSAGE, 'owner', { userId: 'away' });
    expect(memberOf('away')?.banned).toBe(true);
    expect(closed).toEqual([]);
    expect(to('owner', ADMIN_RESULT_MESSAGE)).toHaveLength(1);
    expect(new Set(ejected)).toEqual(new Set(['away']));
  });

  it('banning twice succeeds without a second event or members:changed', async () => {
    await act(ADMIN_BAN_MESSAGE, 'owner', { userId: 'member' });
    sent.length = 0;
    await act(ADMIN_BAN_MESSAGE, 'owner', { userId: 'member' });
    expect(to('owner', ADMIN_RESULT_MESSAGE)).toHaveLength(1);
    expect(to('owner', MEMBERS_CHANGED_MESSAGE)).toEqual([]);
    expect(store.moderationEventsOf(SPACE).map((e) => e.kind)).toEqual(['BAN']);
  });

  it('unbans: clears the flag, keeps the Role, and lets media admit the member again', async () => {
    await act(ADMIN_BAN_MESSAGE, 'owner', { userId: 'member' });
    await act(ADMIN_UNBAN_MESSAGE, 'owner', { userId: 'member' });
    expect(memberOf('member')).toMatchObject({ banned: false, role: 'MEMBER' });
    expect(admitted).toEqual(['member']);
    expect(store.moderationEventsOf(SPACE).map((e) => e.kind)).toEqual(['BAN', 'UNBAN']);
  });
});

describe('rate limit', () => {
  it('denies the 21st admin request in a minute with retryAfterMs, and recovers', async () => {
    for (let i = 0; i < 20; i++) await act(ADMIN_UNBAN_MESSAGE, 'owner', { userId: 'member' });
    expect(to('owner', ACTION_DENIED_MESSAGE)).toEqual([]);
    await act(ADMIN_BAN_MESSAGE, 'owner', { userId: 'member' });
    expect(lastDenied('owner')).toMatchObject({
      reason: 'rate',
      message: RATE_DENIED_MESSAGE,
    });
    expect(Number(lastDenied('owner')?.retryAfterMs)).toBeGreaterThan(0);
    expect(memberOf('member')?.banned).toBe(false);
    await vi.advanceTimersByTimeAsync(60_000);
    await act(ADMIN_BAN_MESSAGE, 'owner', { userId: 'member' });
    expect(memberOf('member')?.banned).toBe(true);
  });
});

describe('SpaceWorld.disconnectUser', () => {
  it('returns false and sends nothing for a User with no Presence', async () => {
    expect(await world.disconnectUser('nobody', 'kicked')).toBe(false);
    expect(closed).toEqual([]);
  });

  it('removes the Presence and saves the last position', async () => {
    const positions = new MemoryLastPositionStore();
    const w = new SpaceWorld({
      spaceId: SPACE,
      map: office(),
      state: new SpaceState(),
      positions,
      send: () => undefined,
      catalog,
      profiles: new MemorySessionStore(),
      rejectAvatar: () => undefined,
      chats: new MemoryChatStore(),
      members: store,
      sendChat: () => undefined,
      rejectChat: () => undefined,
      random: { next: () => 0.5 },
      log: () => undefined,
    });
    const { presence } = await w.join('s-x', {
      userId: 'x',
      name: 'x',
      avatarConfig: '{}',
      role: 'GUEST',
    });
    const at = { col: presence.x, row: presence.y };
    expect(await w.disconnectUser('x', 'kicked')).toBe(true);
    expect(w.presenceOf('x')).toBeUndefined();
    expect(await positions.findLastPosition(SPACE, 'x')).toMatchObject(at);
  });
});

const everyone = ['owner', 'admin', 'member', 'guest'];
const nameOf = async (): Promise<string | undefined> => (await store.findSpace(SPACE))?.name;
const codeOf = async (): Promise<string | undefined> => (await store.findSpace(SPACE))?.inviteCode;

describe('admin:rename', () => {
  beforeEach(() => {
    sent.length = 0; // drop the join messages
  });

  it.each(['owner', 'admin'])(
    '%s: stores the trimmed name, records the event, and tells every session',
    async (actor) => {
      await act(ADMIN_RENAME_MESSAGE, actor, { name: '  New Haunt  ' });
      expect(await nameOf()).toBe('New Haunt');
      expect(store.moderationEventsOf(SPACE).map((e) => e.kind)).toEqual(['SPACE_RENAME']);
      for (const user of everyone) {
        expect(to(user, SPACE_RENAMED_MESSAGE).map((m) => m.payload)).toEqual([
          { name: 'New Haunt' },
        ]);
      }
      expect(to(actor, ADMIN_RESULT_MESSAGE).map((m) => m.payload)).toEqual([
        { action: ADMIN_RENAME_MESSAGE, ok: true },
      ]);
    },
  );

  it.each(['member', 'guest'])(
    '%s: is forbidden, with the same reply for a valid and an invalid name, and nothing changes',
    async (actor) => {
      for (const name of ['New Haunt', '', 'x'.repeat(65)]) {
        sent.length = 0;
        await act(ADMIN_RENAME_MESSAGE, actor, { name });
        expect(lastDenied(actor)).toEqual({
          action: ADMIN_RENAME_MESSAGE,
          reason: 'forbidden',
          message: FORBIDDEN_MESSAGE,
        });
        expect(sent).toHaveLength(1);
      }
      expect(await nameOf()).toBe('Haunt');
      expect(store.moderationEventsOf(SPACE)).toEqual([]);
    },
  );

  it.each(['', '   ', 'x'.repeat(65)])(
    'rejects the name %j with the rule message and keeps the stored name',
    async (name) => {
      await act(ADMIN_RENAME_MESSAGE, 'owner', { name });
      expect(lastDenied('owner')).toEqual({
        action: ADMIN_RENAME_MESSAGE,
        reason: 'invalid',
        field: 'name',
        message: SPACE_NAME_RULE_MESSAGE,
      });
      expect(await nameOf()).toBe('Haunt');
      expect(sent.filter((m) => m.type === SPACE_RENAMED_MESSAGE)).toEqual([]);
      expect(store.moderationEventsOf(SPACE)).toEqual([]);
    },
  );

  it('accepts a 64-character name', async () => {
    await act(ADMIN_RENAME_MESSAGE, 'owner', { name: 'x'.repeat(64) });
    expect(await nameOf()).toBe('x'.repeat(64));
  });

  it('rejects a name that is not a string and ignores a payload that is not an object', async () => {
    await act(ADMIN_RENAME_MESSAGE, 'owner', { name: 7 });
    expect(lastDenied('owner')).toMatchObject({ reason: 'invalid', field: 'name' });
    sent.length = 0;
    await act(ADMIN_RENAME_MESSAGE, 'owner', null);
    expect(sent).toEqual([]);
    expect(await nameOf()).toBe('Haunt');
  });

  it('shares the admin rate bucket', async () => {
    for (let i = 0; i < 20; i++) await act(ADMIN_RENAME_MESSAGE, 'owner', { name: `n${i}` });
    await act(ADMIN_RENAME_MESSAGE, 'owner', { name: 'late' });
    expect(lastDenied('owner')).toMatchObject({ reason: 'rate' });
    expect(await nameOf()).toBe('n19');
  });
});

describe('admin:rotate-invite', () => {
  beforeEach(() => {
    sent.length = 0; // drop the join messages
  });

  /** The code in the absolute link of the requester's latest `admin:result`. */
  const linkTo = (userId: string): string | undefined =>
    to(userId, ADMIN_RESULT_MESSAGE).at(-1)?.payload.inviteLink as string | undefined;

  it.each(['owner', 'admin'])(
    '%s: stores a fresh code and sends the absolute link to the requester only',
    async (actor) => {
      await act(ADMIN_ROTATE_INVITE_MESSAGE, actor, {});
      const code = await codeOf();
      expect(code).not.toBe(OLD_CODE);
      expect(code).toMatch(/^[A-Za-z0-9_-]{22}$/);
      expect(to(actor, ADMIN_RESULT_MESSAGE).map((m) => m.payload)).toEqual([
        {
          action: ADMIN_ROTATE_INVITE_MESSAGE,
          ok: true,
          inviteLink: `${PUBLIC_ORIGIN}${inviteLinkFor(code ?? '')}`,
        },
      ]);
      expect(store.moderationEventsOf(SPACE).map((e) => e.kind)).toEqual(['INVITE_ROTATE']);
      // No other session hears anything, and no message anywhere carries the new code.
      expect(sent.filter((m) => m.sessionId !== sid(actor))).toEqual([]);
      expect(JSON.stringify(sent.filter((m) => m.type !== ADMIN_RESULT_MESSAGE))).not.toContain(
        code ?? '',
      );
      expect(JSON.stringify(store.moderationEventsOf(SPACE))).not.toContain(code ?? '');
    },
  );

  it.each(['member', 'guest'])(
    '%s: is forbidden, gets no link, and the code stays',
    async (actor) => {
      await act(ADMIN_ROTATE_INVITE_MESSAGE, actor, {});
      expect(lastDenied(actor)).toEqual({
        action: ADMIN_ROTATE_INVITE_MESSAGE,
        reason: 'forbidden',
        message: FORBIDDEN_MESSAGE,
      });
      expect(sent).toHaveLength(1);
      expect(linkTo(actor)).toBeUndefined();
      expect(await codeOf()).toBe(OLD_CODE);
      expect(store.moderationEventsOf(SPACE)).toEqual([]);
    },
  );

  it('leaves connected sessions, the reconnection window, and members untouched', async () => {
    world.drop(sid('guest'));
    const members = store.membersOf(SPACE);
    const presences = everyone.map((u) => world.presenceOf(u)?.x);
    await act(ADMIN_ROTATE_INVITE_MESSAGE, 'owner', {});
    expect(store.membersOf(SPACE)).toEqual(members);
    expect(everyone.map((u) => world.presenceOf(u)?.x)).toEqual(presences);
    expect(closed).toEqual([]);
    expect(ejected).toEqual([]);
    expect(sent.filter((m) => m.type === SESSION_ENDED_MESSAGE)).toEqual([]);
    expect(world.reconnect(sid('guest'))).toBe(true);
    for (const user of ['admin', 'member']) expect(world.sessionOf(user)).toBe(sid(user));
  });

  it('stops the old code resolving and resolves the new one to the same Space', async () => {
    const service = createSpaceService({ store, templates: new Map() });
    expect((await service.resolveInvite(inviteLinkFor(OLD_CODE))).ok).toBe(true);
    await act(ADMIN_ROTATE_INVITE_MESSAGE, 'owner', {});
    const link = linkTo('owner') ?? '';
    const old = await service.resolveInvite(inviteLinkFor(OLD_CODE));
    expect(old).toMatchObject({ ok: false, error: { message: 'Space not found' } });
    const fresh = await service.resolveInvite(link);
    expect(fresh.ok && fresh.value.id).toBe(SPACE);
    // The link the requester got is the one the Space now answers to.
    expect(link).toBe(`${PUBLIC_ORIGIN}${inviteLinkFor((await codeOf()) ?? '')}`);
  });

  it('builds the link from the first allowed origin when no public origin is set', async () => {
    actions = createAdminActions({
      moderation: createModerationService({ store, log: () => undefined }),
      origins: {
        publicOrigin: null,
        allowedOrigins: ['http://localhost:5173', 'https://other.test'],
      },
      disconnectUser: (userId, reason) => world.disconnectUser(userId, reason),
    })(world.context);
    await act(ADMIN_ROTATE_INVITE_MESSAGE, 'owner', {});
    expect(linkTo('owner')).toBe(`http://localhost:5173${inviteLinkFor((await codeOf()) ?? '')}`);
  });

  it('ignores a payload that is not an object and shares the admin rate bucket', async () => {
    await act(ADMIN_ROTATE_INVITE_MESSAGE, 'owner', 'nope');
    expect(sent).toEqual([]);
    for (let i = 0; i < 20; i++) await act(ADMIN_ROTATE_INVITE_MESSAGE, 'owner', {});
    const code = await codeOf();
    await act(ADMIN_ROTATE_INVITE_MESSAGE, 'owner', {});
    expect(lastDenied('owner')).toMatchObject({ reason: 'rate' });
    expect(await codeOf()).toBe(code);
  });
});
