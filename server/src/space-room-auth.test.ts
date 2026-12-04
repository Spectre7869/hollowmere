import { beforeAll, describe, expect, it } from 'vitest';
import {
  findSpawnArea,
  isWalkable,
  randomAvatarConfig,
  serializeAvatar,
  type PartCatalog,
} from '@hollowmere/shared';
import { loadPartCatalog } from './part-catalog';
import { SESSION_COOKIE } from './api-routes';
import { MemoryChatStore } from './chat-store';
import { MemoryLastPositionStore } from './last-position-store';
import { MemorySessionStore } from './memory-session-store';
import { MemorySpaceStore } from './memory-space-store';
import { SpaceState } from './presence-schema';
import { authorizeJoin, isAllowedOrigin, ORIGIN_NOT_ALLOWED_MESSAGE } from './space-room-auth';
import { isIntentionalClose, loadSpaceMap } from './space-room';
import { ACCESS_DENIED_MESSAGE, createSessionService, NO_SESSION_MESSAGE } from './session-service';
import { createSpaceService, generateSpaceId } from './space-service';
import {
  HOLLOWMERE_OFFICE_TEMPLATE,
  loadTemplateCatalog,
  type TemplateCatalog,
} from './space-templates';
import { SpaceWorld } from './space-world';

const ORIGIN = 'http://localhost:5173';
const HOST = 'localhost:2567';

let templates: TemplateCatalog;
let parts: PartCatalog;
beforeAll(async () => {
  const catalog = await loadTemplateCatalog();
  if (!catalog.ok) throw new Error(catalog.error.message);
  templates = catalog.value;
  const loaded = await loadPartCatalog();
  if (!loaded.ok) throw new Error(loaded.error.message);
  parts = loaded.value;
});

async function setup() {
  const spaceStore = new MemorySpaceStore();
  const spaces = createSpaceService({ store: spaceStore, templates });
  const sessions = createSessionService({
    store: new MemorySessionStore(),
    spaces,
    catalog: parts,
  });
  const owner = await sessions.issue();
  const created = await spaces.createSpace(owner.user.id, HOLLOWMERE_OFFICE_TEMPLATE, 'Haunt');
  if (!created.ok) throw new Error(created.error.message);
  const spaceId = created.value.space.id;
  const deps = { sessions, spaces: spaceStore, allowedOrigins: [ORIGIN] };
  const headers = (token: string | null, origin: string | null = ORIGIN): Headers => {
    const h = new Headers({ host: HOST });
    if (origin !== null) h.set('origin', origin);
    if (token !== null) h.set('cookie', `theme=dark; ${SESSION_COOKIE}=${token}`);
    return h;
  };
  return { spaceStore, sessions, spaceId, owner, deps, headers };
}

describe('authorizeJoin', () => {
  it('identifies the member from the session cookie, never from client input', async () => {
    const { deps, spaceId, owner, headers, sessions } = await setup();
    const look = randomAvatarConfig({ next: () => 0 }, parts);
    const saved = await sessions.saveProfile(owner.user.id, { name: 'Mort', avatarConfig: look });
    expect(saved.ok).toBe(true);
    const result = await authorizeJoin(deps, spaceId, headers(owner.token));
    expect(result).toEqual({
      ok: true,
      value: {
        userId: owner.user.id,
        name: 'Mort',
        avatarConfig: serializeAvatar(look),
        role: 'OWNER',
      },
    });
  });

  it('rejects a missing or unknown session', async () => {
    const { deps, spaceId, headers } = await setup();
    for (const token of [null, 'x'.repeat(43)]) {
      const result = await authorizeJoin(deps, spaceId, headers(token));
      expect(result).toEqual({
        ok: false,
        error: { field: 'session', message: NO_SESSION_MESSAGE },
      });
    }
  });

  it('rejects a banned member and a User with no membership (Req 1.4)', async () => {
    const { deps, spaceId, owner, headers, spaceStore, sessions } = await setup();
    spaceStore.setBanned(spaceId, owner.user.id, true);
    const denied = { ok: false, error: { field: 'access', message: ACCESS_DENIED_MESSAGE } };
    expect(await authorizeJoin(deps, spaceId, headers(owner.token))).toEqual(denied);
    const stranger = await sessions.issue();
    expect(await authorizeJoin(deps, spaceId, headers(stranger.token))).toEqual(denied);
    expect(await authorizeJoin(deps, generateSpaceId(), headers(owner.token))).toEqual(denied);
  });

  it('rejects a cross-site or missing Origin before reading the session', async () => {
    const { deps, spaceId, owner, headers } = await setup();
    for (const origin of ['https://evil.example.test', null]) {
      const result = await authorizeJoin(deps, spaceId, headers(owner.token, origin));
      expect(result).toEqual({
        ok: false,
        error: { field: 'origin', message: ORIGIN_NOT_ALLOWED_MESSAGE },
      });
    }
    expect(isAllowedOrigin(`http://${HOST}`, HOST, [])).toBe(true);
    expect(isAllowedOrigin('http://localhost:9999', HOST, [])).toBe(false);
  });
});

describe('SpaceRoom helpers', () => {
  it("loads the Space's own map copy and spawns in its Pumpkin Patch", async () => {
    const { spaceStore, spaceId } = await setup();
    const map = await loadSpaceMap(spaceStore, spaceId);
    expect(map).not.toBeNull();
    expect(await loadSpaceMap(spaceStore, generateSpaceId())).toBeNull();
    const world = new SpaceWorld({
      spaceId,
      map: map!,
      state: new SpaceState(),
      positions: new MemoryLastPositionStore(),
      send: () => undefined,
      catalog: parts,
      profiles: new MemorySessionStore(),
      rejectAvatar: () => undefined,
      chats: new MemoryChatStore(),
      members: spaceStore,
      sendChat: () => undefined,
      rejectChat: () => undefined,
    });
    const { presence } = await world.join('s1', {
      userId: 'u1',
      name: '',
      avatarConfig: '',
      role: 'OWNER',
    });
    const patch = findSpawnArea(map!)!;
    expect(patch.name).toBe('Pumpkin Patch');
    expect(presence.x).toBeGreaterThanOrEqual(patch.col);
    expect(presence.x).toBeLessThan(patch.col + patch.w);
    expect(presence.y).toBeGreaterThanOrEqual(patch.row);
    expect(presence.y).toBeLessThan(patch.row + patch.h);
    expect(isWalkable(map!, { col: presence.x, row: presence.y })).toBe(true);
  });

  it('treats tab-close close codes as a leave and network drops as reconnectable (Req 26.4)', () => {
    expect(isIntentionalClose(1001)).toBe(true);
    expect(isIntentionalClose(1000)).toBe(true);
    expect(isIntentionalClose(1006)).toBe(false);
    expect(isIntentionalClose(undefined)).toBe(false);
  });
});
