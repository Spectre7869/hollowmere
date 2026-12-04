import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  DISPLAY_NAME_RULE_MESSAGE,
  FORBIDDEN_MESSAGE,
  SPACE_NAME_RULE_MESSAGE,
  type PartCatalog,
} from '@hollowmere/shared';
import {
  ACCESS_DENIED_MESSAGE,
  createSessionService,
  hashSessionToken,
  NO_SESSION_MESSAGE,
  SESSION_TOKEN_PATTERN,
  SESSION_TTL_MS,
} from './session-service';
import {
  CHAT_HISTORY_FAILED_MESSAGE,
  JOIN_FAILED_MESSAGE,
  ORIGIN_REJECTED_MESSAGE,
  registerApiRoutes,
  SAVE_FAILED_MESSAGE,
  SESSION_COOKIE,
} from './api-routes';
import { MemoryChatStore, type MemoryChatStoreOptions } from './chat-store';
import { applyTrustProxy } from './http-routes';
import { createOnlineRegistry, type OnlineRegistry } from './online-registry';
import { MemorySessionStore, type MemorySessionStoreOptions } from './memory-session-store';
import { MemorySpaceStore, type MemorySpaceStoreOptions } from './memory-space-store';
import { loadPartCatalog } from './part-catalog';
import {
  createSpaceService,
  generateSpaceId,
  SPACE_NOT_CREATED_MESSAGE,
  SPACE_NOT_FOUND_MESSAGE,
} from './space-service';
import {
  HOLLOWMERE_OFFICE_TEMPLATE,
  loadTemplateCatalog,
  type TemplateCatalog,
} from './space-templates';

const CLIENT_ORIGIN = 'http://localhost:5173';
const EVIL_ORIGIN = 'https://evil.example.test';
/** A valid Avatar_Config: every part from the generated part catalog. */
const LOOK = {
  body: 'bedsheet',
  outfit: 'button-shirt',
  head: 'witch-hat',
  accessory: 'coffee-mug',
  tint: 'chrome',
  aura: 'none',
};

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

interface SetupOptions {
  sessionStore?: MemorySessionStoreOptions;
  spaceStore?: MemorySpaceStoreOptions;
  chatStore?: MemoryChatStoreOptions;
  /** TRUST_PROXY hop count applied to the app before the routes. */
  trustProxy?: number;
}

interface Harness {
  baseUrl: string;
  sessionStore: MemorySessionStore;
  spaceStore: MemorySpaceStore;
  chats: MemoryChatStore;
  online: OnlineRegistry;
  logs: string[];
  clock: { now: number };
}

let server: Server | undefined;

afterEach(async () => {
  const running = server;
  server = undefined;
  if (running) await new Promise<void>((resolve) => running.close(() => resolve()));
});

async function setup(options: SetupOptions = {}): Promise<Harness> {
  const sessionStore = new MemorySessionStore(options.sessionStore);
  const spaceStore = new MemorySpaceStore(options.spaceStore);
  const chats = new MemoryChatStore(options.chatStore);
  const clock = { now: Date.UTC(2026, 9, 31, 12) };
  const spaces = createSpaceService({ store: spaceStore, templates });
  const sessions = createSessionService({
    store: sessionStore,
    spaces,
    catalog: parts,
    now: () => new Date(clock.now),
  });
  const logs: string[] = [];
  const online = createOnlineRegistry();
  const app = express();
  applyTrustProxy(app, options.trustProxy ?? 0);
  registerApiRoutes(app, {
    sessions,
    spaces,
    members: spaceStore,
    chats,
    online,
    allowedOrigins: [CLIENT_ORIGIN],
    log: (m) => logs.push(m),
  });
  server = createServer(app);
  const running = server;
  await new Promise<void>((resolve) => running.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${(running.address() as AddressInfo).port}`;
  return { baseUrl, sessionStore, spaceStore, chats, online, logs, clock };
}

interface ApiBody {
  spaceId?: string;
  user?: { id: string; displayName: string | null; avatarConfig: unknown };
  error?: { field: string; message: string };
  [key: string]: unknown;
}

interface CallOptions {
  method?: string;
  cookie?: string;
  origin?: string | null;
  json?: unknown;
  body?: string;
  contentType?: string;
  headers?: Record<string, string>;
}

async function call(h: Harness, path: string, options: CallOptions = {}) {
  const headers: Record<string, string> = { ...options.headers };
  const origin = options.origin === undefined ? CLIENT_ORIGIN : options.origin;
  if (origin !== null) headers['Origin'] = origin;
  if (options.cookie) headers['Cookie'] = `${SESSION_COOKIE}=${options.cookie}`;
  let body: string | undefined = options.body;
  if (options.json !== undefined) body = JSON.stringify(options.json);
  if (body !== undefined) headers['Content-Type'] = options.contentType ?? 'application/json';
  const response = await fetch(`${h.baseUrl}${path}`, {
    method: options.method ?? 'POST',
    headers,
    body,
  });
  const text = await response.text();
  const setCookies = response.headers.getSetCookie();
  const sessionCookie = setCookies.find((c) => c.startsWith(`${SESSION_COOKIE}=`));
  const token = sessionCookie?.slice(SESSION_COOKIE.length + 1).split(';')[0];
  return {
    status: response.status,
    headers: response.headers,
    data: (text === '' ? null : JSON.parse(text)) as ApiBody | null,
    sessionCookie,
    token,
  };
}

async function createSpace(h: Harness, cookie?: string, name = 'Kiroween HQ') {
  const res = await call(h, '/api/spaces', { cookie, json: { name } });
  expect(res.status).toBe(201);
  return res;
}

/** A Space created by a separate host, so the visitor under test starts with no session. */
async function hostSpace(h: Harness): Promise<string> {
  const res = await createSpace(h);
  return res.data!.spaceId! as string;
}

/** The join URL for a Space: the path segment is its current Invite_Code, not its id. */
async function joinPath(h: Harness, spaceId: string): Promise<string> {
  const space = await h.spaceStore.findSpace(spaceId);
  return `/api/join/${space?.inviteCode ?? spaceId}`;
}

describe('POST /api/join/:inviteCode', () => {
  it('issues a Guest Temporary_Session as an HttpOnly SameSite=Lax cookie, storing only its hash', async () => {
    const h = await setup();
    const spaceId = await hostSpace(h);
    const res = await call(h, await joinPath(h, spaceId));

    expect(res.status).toBe(200);
    expect(res.data).toMatchObject({
      spaceId,
      spaceName: 'Kiroween HQ',
      role: 'GUEST',
      reused: false,
    });
    expect(res.data!.user).toEqual({
      id: expect.any(String),
      displayName: null,
      avatarConfig: null,
    });
    expect(res.token).toMatch(SESSION_TOKEN_PATTERN);
    const cookie = res.sessionCookie!;
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Path=/');
    expect(cookie).not.toContain('Secure'); // served over plain http in this test
    const expires = /Expires=([^;]+)/.exec(cookie)?.[1];
    expect(Date.parse(expires!)).toBe(Math.floor((h.clock.now + SESSION_TTL_MS) / 1000) * 1000);
    expect(h.sessionStore.tokenHashes()).toContain(hashSessionToken(res.token!));
    expect(h.sessionStore.tokenHashes()).not.toContain(res.token);
    expect(res.headers.get('cache-control')).toBe('no-store');

    const members = h.spaceStore.membersOf(spaceId);
    expect(members.filter((m) => m.role === 'GUEST')).toEqual([
      { spaceId, userId: res.data!.user!.id, role: 'GUEST', banned: false },
    ]);
  });

  it('sets the Secure flag behind a trusted https proxy (TRUST_PROXY), and only then', async () => {
    const forwarded = { headers: { 'X-Forwarded-Proto': 'https' } };
    const trusted = await setup({ trustProxy: 1 });
    const secure = await call(
      trusted,
      await joinPath(trusted, await hostSpace(trusted)),
      forwarded,
    );
    expect(secure.status).toBe(200);
    expect(secure.sessionCookie).toContain('Secure');

    await new Promise<void>((resolve) => server!.close(() => resolve()));
    // Without TRUST_PROXY a client-sent X-Forwarded-Proto is ignored.
    const untrusted = await setup();
    const plain = await call(
      untrusted,
      await joinPath(untrusted, await hostSpace(untrusted)),
      forwarded,
    );
    expect(plain.status).toBe(200);
    expect(plain.sessionCookie).not.toContain('Secure');
  });

  it('reuses a valid session without issuing a new one', async () => {
    const h = await setup();
    const spaceId = await hostSpace(h);
    const first = await call(h, await joinPath(h, spaceId));
    const sessionsBefore = h.sessionStore.counts().sessions;

    const second = await call(h, await joinPath(h, spaceId), { cookie: first.token });
    expect(second.status).toBe(200);
    expect(second.data).toMatchObject({ role: 'GUEST', reused: true });
    expect(second.data!.user!.id).toBe(first.data!.user!.id);
    expect(second.sessionCookie).toBeUndefined();
    expect(h.sessionStore.counts().sessions).toBe(sessionsBefore);
    expect(h.spaceStore.membersOf(spaceId)).toHaveLength(2); // host + one guest
  });

  it("keeps the existing Role when the Space's Owner joins with their session", async () => {
    const h = await setup();
    const created = await createSpace(h);
    const res = await call(h, await joinPath(h, created.data!.spaceId!), { cookie: created.token });
    expect(res.status).toBe(200);
    expect(res.data).toMatchObject({ role: 'OWNER', reused: true });
  });

  it('makes a session holder a Guest in another Space they had not joined', async () => {
    const h = await setup();
    const own = await createSpace(h);
    const otherSpaceId = await hostSpace(h);
    const res = await call(h, await joinPath(h, otherSpaceId), { cookie: own.token });
    expect(res.data).toMatchObject({ role: 'GUEST', reused: true });
    const [owner] = h.spaceStore.membersOf(own.data!.spaceId!);
    expect(res.data!.user!.id).toBe(owner!.userId);
    expect(res.sessionCookie).toBeUndefined();
  });

  it('issues a new session when the presented one has expired', async () => {
    const h = await setup();
    const spaceId = await hostSpace(h);
    const first = await call(h, await joinPath(h, spaceId));
    h.clock.now += SESSION_TTL_MS;
    const res = await call(h, await joinPath(h, spaceId), { cookie: first.token });
    expect(res.data).toMatchObject({ reused: false, role: 'GUEST' });
    expect(res.token).toMatch(SESSION_TOKEN_PATTERN);
    expect(res.token).not.toBe(first.token);
  });

  it('returns not-found for an unknown Space without issuing a session', async () => {
    const h = await setup();
    const res = await call(h, await joinPath(h, generateSpaceId()));
    expect(res.status).toBe(404);
    expect(res.data).toEqual({ error: { field: 'spaceId', message: SPACE_NOT_FOUND_MESSAGE } });
    expect(res.sessionCookie).toBeUndefined();
    expect(h.sessionStore.counts()).toEqual({ users: 0, sessions: 0 });
  });

  it.each(['not-a-space', 'A'.repeat(23), '%00', 'abc%2F..%2Fdef'])(
    'returns not-found for the malformed Space id %j without issuing a session',
    async (spaceId) => {
      const h = await setup();
      const res = await call(h, await joinPath(h, spaceId));
      expect(res.status).toBe(404);
      expect(res.data!.error!.message).toBe(SPACE_NOT_FOUND_MESSAGE);
      expect(res.sessionCookie).toBeUndefined();
      expect(h.sessionStore.counts()).toEqual({ users: 0, sessions: 0 });
    },
  );

  it('translates the Invite_Code in the URL to the stable Space id in the response', async () => {
    const h = await setup();
    const created = await createSpace(h);
    const spaceId = created.data!.spaceId as string;
    const code = (created.data!.inviteLink as string).replace('/s/', '');
    expect(code).not.toBe(spaceId);

    const res = await call(h, `/api/join/${code}`);
    expect(res.status).toBe(200);
    expect(res.data).toMatchObject({ spaceId, role: 'GUEST' });
    expect(h.spaceStore.membersOf(spaceId).map((m) => m.role)).toContain('GUEST');
  });

  it('does not accept the Space id as a code, nor a replaced code, and stores nothing', async () => {
    const h = await setup();
    const created = await createSpace(h);
    const spaceId = created.data!.spaceId as string;
    const oldCode = (created.data!.inviteLink as string).replace('/s/', '');

    const byId = await call(h, `/api/join/${spaceId}`);
    expect(byId.status).toBe(404);

    await h.spaceStore.setInviteCode(spaceId, generateSpaceId());
    const replaced = await call(h, `/api/join/${oldCode}`);
    expect(replaced.status).toBe(404);
    expect(replaced.sessionCookie).toBeUndefined();
    expect(h.spaceStore.membersOf(spaceId)).toHaveLength(1);
  });

  it('rejects a banned member with access denied', async () => {
    const h = await setup();
    const spaceId = await hostSpace(h);
    const first = await call(h, await joinPath(h, spaceId));
    expect(h.spaceStore.forceBan(spaceId, first.data!.user!.id, true)).toBe(true);

    const res = await call(h, await joinPath(h, spaceId), { cookie: first.token });
    expect(res.status).toBe(403);
    expect(res.data).toEqual({ error: { field: 'access', message: ACCESS_DENIED_MESSAGE } });
    expect(res.sessionCookie).toBeUndefined();
    expect(h.spaceStore.membersOf(spaceId).find((m) => m.banned)?.role).toBe('GUEST');
  });

  it('returns joining failed when session storage fails, logging no token', async () => {
    let failing = false;
    const h = await setup({ sessionStore: { failOn: () => failing } });
    const spaceId = await hostSpace(h);
    const first = await call(h, await joinPath(h, spaceId));
    failing = true;

    for (const cookie of [undefined, first.token]) {
      const res = await call(h, await joinPath(h, spaceId), { cookie });
      expect(res.status).toBe(500);
      expect(res.data).toEqual({ error: { field: 'session', message: JOIN_FAILED_MESSAGE } });
      expect(res.sessionCookie).toBeUndefined();
    }
    expect(h.logs.length).toBeGreaterThan(0);
    for (const line of h.logs) expect(line).not.toContain(first.token);
  });

  it('removes the new session when creating the Guest record fails', async () => {
    let failing = false;
    const h = await setup({
      spaceStore: { failOn: (op) => failing && op === 'insertMemberIfAbsent' },
    });
    const spaceId = await hostSpace(h);
    const before = h.sessionStore.counts();
    failing = true;
    const res = await call(h, await joinPath(h, spaceId));
    expect(res.status).toBe(500);
    expect(res.sessionCookie).toBeUndefined();
    expect(h.sessionStore.counts()).toEqual(before);
  });
});

describe('POST /api/spaces', () => {
  it('creates a Space owned by a newly issued session', async () => {
    const h = await setup();
    const res = await call(h, '/api/spaces', {
      json: { name: '  Kiroween HQ  ', template: HOLLOWMERE_OFFICE_TEMPLATE },
    });
    expect(res.status).toBe(201);
    const spaceId = res.data!.spaceId! as string;
    expect(res.data).toEqual({
      spaceId,
      name: 'Kiroween HQ',
      template: HOLLOWMERE_OFFICE_TEMPLATE,
      inviteLink: `/s/${(await h.spaceStore.findSpace(spaceId))!.inviteCode}`,
      role: 'OWNER',
    });
    expect(res.token).toMatch(SESSION_TOKEN_PATTERN);
    expect(h.spaceStore.membersOf(spaceId).map((m) => m.role)).toEqual(['OWNER']);
  });

  it('uses the existing session as the Owner and issues no new one', async () => {
    const h = await setup();
    const first = await createSpace(h);
    const second = await createSpace(h, first.token, 'Second Space');
    expect(second.sessionCookie).toBeUndefined();
    expect(h.sessionStore.counts().sessions).toBe(1);
    const [owner] = h.spaceStore.membersOf(second.data!.spaceId!);
    const [firstOwner] = h.spaceStore.membersOf(first.data!.spaceId!);
    expect(owner!.userId).toBe(firstOwner!.userId);
  });

  it.each([[''], ['   '], ['x'.repeat(65)], [42], [undefined]])(
    'rejects the Space name %j with the 1-to-64 rule and stores nothing',
    async (name) => {
      const h = await setup();
      const res = await call(h, '/api/spaces', { json: { name } });
      expect(res.status).toBe(400);
      expect(res.data).toEqual({ error: { field: 'name', message: SPACE_NAME_RULE_MESSAGE } });
      expect(res.sessionCookie).toBeUndefined();
      expect(h.spaceStore.counts()).toEqual({ spaces: 0, members: 0 });
      expect(h.sessionStore.counts()).toEqual({ users: 0, sessions: 0 });
    },
  );

  it('rejects an unknown Template', async () => {
    const h = await setup();
    const res = await call(h, '/api/spaces', { json: { name: 'Crypt', template: 'The Crypt' } });
    expect(res.status).toBe(400);
    expect(res.data!.error!.field).toBe('template');
    expect(h.spaceStore.counts().spaces).toBe(0);
  });

  it('returns could-not-be-created on a storage failure and keeps no session', async () => {
    const h = await setup({ spaceStore: { failOn: (op) => op === 'insertMember' } });
    const res = await call(h, '/api/spaces', { json: { name: 'Kiroween HQ' } });
    expect(res.status).toBe(500);
    expect(res.data).toEqual({ error: { field: 'space', message: SPACE_NOT_CREATED_MESSAGE } });
    expect(res.sessionCookie).toBeUndefined();
    expect(h.sessionStore.counts()).toEqual({ users: 0, sessions: 0 });
  });
});

describe('PUT /api/me', () => {
  async function joined(h: Harness) {
    const spaceId = await hostSpace(h);
    const res = await call(h, await joinPath(h, spaceId));
    return { spaceId, token: res.token! };
  }

  it('saves the trimmed name and Avatar_Config, which the next join returns', async () => {
    const h = await setup();
    const { spaceId, token } = await joined(h);
    const res = await call(h, '/api/me', {
      method: 'PUT',
      cookie: token,
      json: { name: '  Casper  ', avatarConfig: LOOK },
    });
    expect(res.status).toBe(200);
    expect(res.data!.user).toMatchObject({ displayName: 'Casper', avatarConfig: LOOK });

    const again = await call(h, await joinPath(h, spaceId), { cookie: token });
    expect(again.data!.user).toMatchObject({ displayName: 'Casper', avatarConfig: LOOK });
  });

  it('requires a valid session', async () => {
    const h = await setup();
    const body = { name: 'Casper', avatarConfig: LOOK };
    for (const cookie of [undefined, 'A'.repeat(43), 'short']) {
      const res = await call(h, '/api/me', { method: 'PUT', cookie, json: body });
      expect(res.status).toBe(401);
    }
  });

  it.each([
    [{ name: '', avatarConfig: LOOK }, 'name', DISPLAY_NAME_RULE_MESSAGE],
    [{ name: '   ', avatarConfig: LOOK }, 'name', DISPLAY_NAME_RULE_MESSAGE],
    [{ name: 'x'.repeat(33), avatarConfig: LOOK }, 'name', DISPLAY_NAME_RULE_MESSAGE],
    [{ avatarConfig: LOOK }, 'name', DISPLAY_NAME_RULE_MESSAGE],
    [{ name: 'Casper' }, 'avatarConfig', 'Avatar_Config must be a JSON object'],
    [
      { name: 'Casper', avatarConfig: ['ghost'] },
      'avatarConfig',
      'Avatar_Config must be a JSON object',
    ],
    [
      { name: 'Casper', avatarConfig: 'ghost' },
      'avatarConfig',
      'Avatar_Config must be a JSON object',
    ],
    // Req 3.10: unknown, missing, and extra parts are rejected.
    [
      { name: 'Casper', avatarConfig: { ...LOOK, outfit: 'no-such-outfit' } },
      'outfit',
      'unknown outfit "no-such-outfit"',
    ],
    [{ name: 'Casper', avatarConfig: { ...LOOK, aura: undefined } }, 'aura', 'aura is missing'],
    [
      { name: 'Casper', avatarConfig: { ...LOOK, pad: 'x' } },
      'avatarConfig',
      'unexpected field "pad"',
    ],
    [['Casper'], 'body', 'Request body must be a JSON object'],
  ])('rejects %j on field %s and saves nothing', async (json, field, message) => {
    const h = await setup();
    const { spaceId, token } = await joined(h);
    const res = await call(h, '/api/me', { method: 'PUT', cookie: token, json });
    expect(res.status).toBe(400);
    expect(res.data).toEqual({ error: { field, message } });
    const again = await call(h, await joinPath(h, spaceId), { cookie: token });
    expect(again.data!.user).toMatchObject({ displayName: null, avatarConfig: null });
  });

  it('rejects malformed JSON, non-JSON bodies, and oversized bodies', async () => {
    const h = await setup();
    const { token } = await joined(h);
    const malformed = await call(h, '/api/me', { method: 'PUT', cookie: token, body: '{"name":' });
    expect(malformed.status).toBe(400);
    const text = await call(h, '/api/me', {
      method: 'PUT',
      cookie: token,
      body: 'name=Casper',
      contentType: 'text/plain',
    });
    expect(text.status).toBe(415);
    const huge = await call(h, '/api/me', {
      method: 'PUT',
      cookie: token,
      json: { name: 'Casper', avatarConfig: { pad: 'x'.repeat(20 * 1024) } },
    });
    expect(huge.status).toBe(413);
    expect(huge.data).toEqual({ error: { field: 'body', message: 'Request body is too large' } });
  });

  it('returns saving failed when storage fails', async () => {
    const h = await setup({ sessionStore: { failOn: (op) => op === 'saveProfile' } });
    const { token } = await joined(h);
    const res = await call(h, '/api/me', {
      method: 'PUT',
      cookie: token,
      json: { name: 'Casper', avatarConfig: LOOK },
    });
    expect(res.status).toBe(500);
    expect(res.data).toEqual({ error: { field: 'profile', message: SAVE_FAILED_MESSAGE } });
  });
});

describe('CSRF origin check', () => {
  const originRejected = { error: { field: 'origin', message: ORIGIN_REJECTED_MESSAGE } };

  it.each([[null], [EVIL_ORIGIN], ['null'], ['http://localhost:5174']])(
    'rejects a join with Origin %j before issuing a session',
    async (origin) => {
      const h = await setup();
      const spaceId = await hostSpace(h);
      const before = h.sessionStore.counts();
      const res = await call(h, await joinPath(h, spaceId), { origin });
      expect(res.status).toBe(403);
      expect(res.data).toEqual(originRejected);
      expect(res.sessionCookie).toBeUndefined();
      expect(h.sessionStore.counts()).toEqual(before);
    },
  );

  it('rejects a cross-origin profile save and Space creation even with a valid cookie', async () => {
    const h = await setup();
    const created = await createSpace(h);
    const save = await call(h, '/api/me', {
      method: 'PUT',
      origin: EVIL_ORIGIN,
      cookie: created.token,
      json: { name: 'Pwned', avatarConfig: LOOK },
    });
    expect(save.status).toBe(403);
    const space = await call(h, '/api/spaces', {
      origin: EVIL_ORIGIN,
      cookie: created.token,
      json: { name: 'Pwned' },
    });
    expect(space.status).toBe(403);
    expect(h.spaceStore.counts().spaces).toBe(1);
  });

  it("accepts the server's own origin", async () => {
    const h = await setup();
    const spaceId = await hostSpace(h);
    const res = await call(h, await joinPath(h, spaceId), { origin: h.baseUrl });
    expect(res.status).toBe(200);
  });

  it('answers CORS with credentials only for allowed origins', async () => {
    const h = await setup();
    const preflight = await call(h, '/api/me', { method: 'OPTIONS' });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('access-control-allow-origin')).toBe(CLIENT_ORIGIN);
    expect(preflight.headers.get('access-control-allow-credentials')).toBe('true');
    expect(preflight.headers.get('access-control-allow-headers')).toBe(
      'Content-Type, X-Attachment-Name',
    );

    const evil = await call(h, '/api/me', { method: 'OPTIONS', origin: EVIL_ORIGIN });
    expect(evil.status).toBe(403);
    expect(evil.headers.get('access-control-allow-origin')).toBeNull();
  });
});

describe('GET /api/spaces/:spaceId/chat', () => {
  /** A Space with a host and one visitor, both Space_Members with sessions. */
  async function chatSpace(h: Harness) {
    const created = await createSpace(h);
    const spaceId = created.data!.spaceId! as string;
    const hostToken = created.token!;
    const host = await call(h, await joinPath(h, spaceId), { cookie: hostToken });
    const visitor = await call(h, await joinPath(h, spaceId));
    return {
      spaceId,
      host: { id: host.data!.user!.id, token: hostToken },
      visitor: { id: visitor.data!.user!.id, token: visitor.token! },
    };
  }

  let seq = 0;
  async function seed(
    h: Harness,
    spaceId: string,
    senderId: string,
    createdAt: number,
    extra: { channel?: 'everyone' | 'dm'; recipientId?: string; id?: string } = {},
  ): Promise<string> {
    const id = extra.id ?? `msg-${String(++seq).padStart(4, '0')}`;
    await h.chats.insert(
      {
        id,
        spaceId,
        channel: extra.channel ?? 'everyone',
        senderId,
        recipientId: extra.recipientId ?? '',
        body: `body ${id}`,
        createdAt,
      },
      { name: 'Casper', avatarConfig: '{"body":"bedsheet"}' },
    );
    return id;
  }

  const history = (h: Harness, spaceId: string, query: string, token?: string) =>
    call(h, `/api/spaces/${spaceId}/chat?${query}`, { method: 'GET', cookie: token });

  it('returns the latest 50 Everyone messages oldest first, uncached (Req 19.8)', async () => {
    const h = await setup();
    const { spaceId, host, visitor } = await chatSpace(h);
    // 60 messages inserted out of order, plus messages that must not appear.
    const order = Array.from({ length: 60 }, (_, i) => (i * 37) % 60);
    const ids = new Map<number, string>();
    for (const t of order) ids.set(t, await seed(h, spaceId, host.id, 1000 + t));
    await seed(h, spaceId, host.id, 5000, { channel: 'dm', recipientId: visitor.id });
    const other = (await createSpace(h, undefined, 'Elsewhere')).data!.spaceId! as string;
    await seed(h, other, host.id, 5000);

    const res = await history(h, spaceId, 'channel=everyone', visitor.token);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const messages = res.data!['messages'] as Record<string, unknown>[];
    expect(messages.map((m) => m['createdAt'])).toEqual(
      Array.from({ length: 50 }, (_, i) => 1010 + i),
    );
    expect(messages[0]).toEqual({
      id: ids.get(10),
      channel: 'everyone',
      senderId: host.id,
      senderName: 'Casper',
      senderAvatarConfig: '{"body":"bedsheet"}',
      recipientId: '',
      body: `body ${ids.get(10)}`,
      createdAt: 1010,
    });
  });

  it('orders messages with the same createdAt by id', async () => {
    const h = await setup();
    const { spaceId, host } = await chatSpace(h);
    await seed(h, spaceId, host.id, 1000, { id: 'b' });
    await seed(h, spaceId, host.id, 1000, { id: 'a' });
    await seed(h, spaceId, host.id, 999, { id: 'c' });
    const res = await history(h, spaceId, 'channel=everyone', host.token);
    expect((res.data!['messages'] as { id: string }[]).map((m) => m.id)).toEqual(['c', 'a', 'b']);
  });

  it('returns only the messages between the two Users of a Direct_Message pair', async () => {
    const h = await setup();
    const { spaceId, host, visitor } = await chatSpace(h);
    const third = 'third-user';
    const toVisitor = await seed(h, spaceId, host.id, 1, {
      channel: 'dm',
      recipientId: visitor.id,
    });
    const toHost = await seed(h, spaceId, visitor.id, 2, { channel: 'dm', recipientId: host.id });
    await seed(h, spaceId, host.id, 3, { channel: 'dm', recipientId: third });
    await seed(h, spaceId, third, 4, { channel: 'dm', recipientId: visitor.id });
    await seed(h, spaceId, host.id, 5); // Everyone

    const res = await history(h, spaceId, `dm=${host.id}`, visitor.token);
    expect(res.status).toBe(200);
    expect((res.data!['messages'] as { id: string }[]).map((m) => m.id)).toEqual([
      toVisitor,
      toHost,
    ]);
    const fromHost = await history(h, spaceId, `dm=${visitor.id}`, host.token);
    expect((fromHost.data!['messages'] as { id: string }[]).map((m) => m.id)).toEqual([
      toVisitor,
      toHost,
    ]);
  });

  it('caps a Direct_Message pair at the latest 50', async () => {
    const h = await setup();
    const { spaceId, host, visitor } = await chatSpace(h);
    for (let t = 0; t < 55; t++) {
      const [from, to] = t % 2 === 0 ? [host.id, visitor.id] : [visitor.id, host.id];
      await seed(h, spaceId, from, t, { channel: 'dm', recipientId: to });
    }
    const res = await history(h, spaceId, `dm=${host.id}`, visitor.token);
    const times = (res.data!['messages'] as { createdAt: number }[]).map((m) => m.createdAt);
    expect(times).toEqual(Array.from({ length: 50 }, (_, i) => 5 + i));
  });

  it('requires a session (401) and a non-banned Space_Member (403)', async () => {
    const h = await setup();
    const { spaceId, visitor } = await chatSpace(h);
    await seed(h, spaceId, visitor.id, 1);

    const anonymous = await history(h, spaceId, 'channel=everyone');
    expect(anonymous.status).toBe(401);
    expect(anonymous.data!.error!.field).toBe('session');

    // A User of another Space is not a Space_Member here.
    const other = await createSpace(h, undefined, 'Elsewhere');
    const outsider = await history(h, spaceId, 'channel=everyone', other.token);
    expect(outsider.status).toBe(403);
    expect(outsider.data!.error).toEqual({ field: 'access', message: ACCESS_DENIED_MESSAGE });

    h.spaceStore.forceBan(spaceId, visitor.id, true);
    const banned = await history(h, spaceId, 'channel=everyone', visitor.token);
    expect(banned.status).toBe(403);
    expect(banned.data!['messages']).toBeUndefined();
  });

  it('validates the Space id and the query', async () => {
    const h = await setup();
    const { spaceId, visitor } = await chatSpace(h);
    const notFound = await history(h, 'not-a-space', 'channel=everyone', visitor.token);
    expect(notFound.status).toBe(404);
    for (const query of ['', 'channel=nearby', 'channel=shout', `channel=everyone&dm=x`, 'dm=']) {
      const res = await history(h, spaceId, query, visitor.token);
      expect(res.status, query).toBe(400);
      expect(res.data!.error!.message).toEqual(expect.any(String));
    }
    const repeated = await history(h, spaceId, 'dm=a&dm=b', visitor.token);
    expect(repeated.status).toBe(400);
  });

  it('answers 500 when the history cannot be read', async () => {
    const h = await setup({ chatStore: { failRead: () => true } });
    const { spaceId, visitor } = await chatSpace(h);
    const res = await history(h, spaceId, 'channel=everyone', visitor.token);
    expect(res.status).toBe(500);
    expect(res.data!.error).toEqual({ field: 'chat', message: CHAT_HISTORY_FAILED_MESSAGE });
    expect(h.logs).toEqual(['[hollowmere] chat history failed: Error']);
  });
});

describe('GET /api/spaces/:spaceId/members and /settings', () => {
  const FORBIDDEN = { field: 'permission', message: FORBIDDEN_MESSAGE };
  const DENIED = { field: 'access', message: ACCESS_DENIED_MESSAGE };

  /** An Owner, an Admin, a Member, and a Guest with sessions, plus a banned Member. */
  async function adminSpace(h: Harness) {
    const created = await createSpace(h);
    const spaceId = created.data!.spaceId! as string;
    const owner = { id: created.data!.user?.id ?? '', token: created.token! };
    const ownerJoin = await call(h, await joinPath(h, spaceId), { cookie: owner.token });
    owner.id = ownerJoin.data!.user!.id;
    const visitor = async (role: 'ADMIN' | 'MEMBER' | 'GUEST', banned = false) => {
      const res = await call(h, await joinPath(h, spaceId));
      const id = res.data!.user!.id;
      await h.spaceStore.setMemberRole(spaceId, id, role);
      if (banned) await h.spaceStore.setBanned(spaceId, id, true);
      return { id, token: res.token! };
    };
    return {
      spaceId,
      owner,
      admin: await visitor('ADMIN'),
      member: await visitor('MEMBER'),
      guest: await visitor('GUEST'),
      banned: await visitor('MEMBER', true),
    };
  }

  const get = (h: Harness, spaceId: string, route: string, token?: string) =>
    call(h, `/api/spaces/${spaceId}/${route}`, { method: 'GET', cookie: token });

  it('answers 401 without a session', async () => {
    const h = await setup();
    const { spaceId } = await adminSpace(h);
    for (const route of ['members', 'settings']) {
      const res = await get(h, spaceId, route);
      expect(res.status).toBe(401);
      expect(res.data).toEqual({ error: { field: 'session', message: NO_SESSION_MESSAGE } });
    }
  });

  it('answers 403 Access denied to a banned member and to a member of another Space', async () => {
    const h = await setup();
    const { spaceId, banned } = await adminSpace(h);
    const other = await adminSpace(h);
    for (const route of ['members', 'settings']) {
      for (const token of [banned.token, other.admin.token]) {
        const res = await get(h, spaceId, route, token);
        expect(res.status).toBe(403);
        expect(res.data).toEqual({ error: DENIED });
      }
    }
  });

  it('answers the forbidden 403 to a Member and a Guest on both routes', async () => {
    const h = await setup();
    const { spaceId, member, guest } = await adminSpace(h);
    for (const route of ['members', 'settings']) {
      for (const who of [member, guest]) {
        const res = await get(h, spaceId, route, who.token);
        expect(res.status).toBe(403);
        expect(res.data).toEqual({ error: FORBIDDEN });
      }
    }
  });

  it('lists every member with online flags, banned members, and Desk ids for an Admin', async () => {
    const h = await setup();
    const { spaceId, owner, admin, member, guest, banned } = await adminSpace(h);
    h.spaceStore.setDisplayName(member.id, 'Casper');
    h.online.add(spaceId, owner.id);
    h.online.add(spaceId, banned.id);
    await h.spaceStore.upsertDeskClaim({
      spaceId,
      deskId: 'desk-1',
      userId: member.id,
      assignedById: null,
    });

    const res = await get(h, spaceId, 'members', admin.token);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const members = res.data!['members'] as Record<string, unknown>[];
    const byId = new Map(members.map((m) => [m['userId'], m]));
    expect(members).toHaveLength(5);
    expect(byId.get(owner.id)).toEqual({
      userId: owner.id,
      displayName: null,
      role: 'OWNER',
      banned: false,
      online: true,
      deskId: null,
    });
    expect(byId.get(member.id)).toMatchObject({
      displayName: 'Casper',
      role: 'MEMBER',
      online: false,
      deskId: 'desk-1',
    });
    expect(byId.get(guest.id)).toMatchObject({ role: 'GUEST', online: false });
    // A banned member is listed but never shown online.
    expect(byId.get(banned.id)).toMatchObject({ banned: true, online: false });
    // Only MemberListItem fields: no session data and no Invite_Code.
    for (const m of members) {
      expect(Object.keys(m).sort()).toEqual(
        ['banned', 'deskId', 'displayName', 'online', 'role', 'userId'].sort(),
      );
    }
    const code = (await h.spaceStore.findSpace(spaceId))!.inviteCode;
    expect(JSON.stringify(res.data)).not.toContain(code);
  });

  it('returns the name and the absolute Invite_Link of the current code only', async () => {
    const h = await setup();
    const { spaceId, owner, admin } = await adminSpace(h);
    const before = (await h.spaceStore.findSpace(spaceId))!.inviteCode;

    const first = await get(h, spaceId, 'settings', admin.token);
    expect(first.status).toBe(200);
    expect(first.headers.get('cache-control')).toBe('no-store');
    expect(first.data).toEqual({ name: 'Kiroween HQ', inviteLink: `${CLIENT_ORIGIN}/s/${before}` });

    await h.spaceStore.setInviteCode(spaceId, generateSpaceId());
    const after = (await h.spaceStore.findSpace(spaceId))!.inviteCode;
    const second = await get(h, spaceId, 'settings', owner.token);
    expect(second.data).toEqual({ name: 'Kiroween HQ', inviteLink: `${CLIENT_ORIGIN}/s/${after}` });
    expect(JSON.stringify(second.data)).not.toContain(before);
  });

  it('answers 404 for a malformed Space id', async () => {
    const h = await setup();
    const res = await get(h, 'nope', 'members');
    expect(res.status).toBe(404);
  });
});

describe('GET /api/spaces/:code/count (Req 61.7)', () => {
  async function inviteCodeOf(h: Harness, spaceId: string): Promise<string> {
    return (await h.spaceStore.findSpace(spaceId))!.inviteCode;
  }

  it('returns only the number of connected Avatars, with no session needed', async () => {
    const h = await setup();
    const spaceId = await hostSpace(h);
    const code = await inviteCodeOf(h, spaceId);
    const empty = await call(h, `/api/spaces/${code}/count`, { method: 'GET', origin: null });
    expect(empty.status).toBe(200);
    expect(empty.data).toEqual({ online: 0 });
    h.online.add(spaceId, 'u1');
    h.online.add(spaceId, 'u2');
    h.online.add(spaceId, 'u2');
    h.online.add('other-space', 'u3');
    const res = await call(h, `/api/spaces/${code}/count`, { method: 'GET', origin: null });
    expect(res.status).toBe(200);
    expect(res.data).toEqual({ online: 2 });
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.sessionCookie).toBeUndefined();
  });

  it('answers 404 like a failed join for unknown and malformed codes, and for a Space id', async () => {
    const h = await setup();
    const spaceId = await hostSpace(h);
    for (const code of [generateSpaceId(), 'not-a-space', spaceId]) {
      const res = await call(h, `/api/spaces/${code}/count`, { method: 'GET', origin: null });
      expect(res.status, code).toBe(404);
      expect(res.data).toEqual({ error: { field: 'spaceId', message: SPACE_NOT_FOUND_MESSAGE } });
    }
  });
});
