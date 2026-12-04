import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  ATTACHMENT_LIMITS,
  FORBIDDEN_MESSAGE,
  type AttachmentInfo,
  type PartCatalog,
} from '@hollowmere/shared';
import {
  ATTACHMENT_NOT_FOUND_MESSAGE,
  attachmentDisposition,
  ORIGIN_REJECTED_MESSAGE,
  registerApiRoutes,
  SESSION_COOKIE,
} from './api-routes';
import {
  ATTACHMENT_QUOTA_MESSAGE,
  createAttachmentService,
  SPACE_ATTACHMENT_QUOTA_BYTES,
} from './attachment-service';
import { MemoryAttachmentStore } from './attachment-store';
import { createBlobKey, MemoryBlobStore } from './blob-store';
import { MemoryChatStore } from './chat-store';
import { MemorySessionStore } from './memory-session-store';
import { MemorySpaceStore } from './memory-space-store';
import { loadPartCatalog } from './part-catalog';
import { createRateLimits } from './rate-limits';
import { createSessionService } from './session-service';
import { createSpaceService } from './space-service';
import { loadTemplateCatalog, type TemplateCatalog } from './space-templates';

const CLIENT_ORIGIN = 'http://localhost:5173';
const EVIL_ORIGIN = 'https://evil.example.test';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const SVG = new TextEncoder().encode(
  '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
);
const TEXT = new TextEncoder().encode('meeting notes\n');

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

let server: Server | undefined;
afterEach(async () => {
  const running = server;
  server = undefined;
  if (running) await new Promise<void>((resolve) => running.close(() => resolve()));
});

interface User {
  id: string;
  token: string;
}

async function setup() {
  const clock = { now: Date.UTC(2026, 9, 31, 12) };
  const sessionStore = new MemorySessionStore();
  const spaceStore = new MemorySpaceStore();
  const chats = new MemoryChatStore();
  const attachments = new MemoryAttachmentStore({ now: () => clock.now });
  const blobs = new MemoryBlobStore();
  const spaces = createSpaceService({ store: spaceStore, templates });
  const sessions = createSessionService({
    store: sessionStore,
    spaces,
    catalog: parts,
    now: () => new Date(clock.now),
  });
  const logs: string[] = [];
  const service = createAttachmentService({
    attachments,
    blobs,
    chats,
    now: () => clock.now,
    log: (m) => logs.push(m),
  });
  const app = express();
  registerApiRoutes(app, {
    sessions,
    spaces,
    members: spaceStore,
    chats,
    attachments: service,
    limits: createRateLimits(() => clock.now),
    allowedOrigins: [CLIENT_ORIGIN],
    log: (m) => logs.push(m),
  });
  server = createServer(app);
  const running = server;
  await new Promise<void>((resolve) => running.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${(running.address() as AddressInfo).port}`;

  async function post(path: string, init: RequestInit & { token?: string; origin?: string }) {
    const headers = new Headers(init.headers);
    headers.set('Origin', init.origin ?? CLIENT_ORIGIN);
    if (init.token) headers.set('Cookie', `${SESSION_COOKIE}=${init.token}`);
    return fetch(`${baseUrl}${path}`, { method: 'POST', ...init, headers });
  }

  /** A Space with an Owner, a Member, and a Guest, each with a session. */
  async function space() {
    const created = await post('/api/spaces', {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Kiroween HQ' }),
    });
    const ownerToken = cookieToken(created);
    const { spaceId } = (await created.json()) as { spaceId: string };
    const inviteCode = (await spaceStore.findSpace(spaceId))!.inviteCode;
    const join = async (token?: string): Promise<User> => {
      const res = await post(`/api/join/${inviteCode}`, token ? { token } : {});
      const body = (await res.json()) as { user: { id: string } };
      return { id: body.user.id, token: token ?? cookieToken(res) };
    };
    const owner = await join(ownerToken);
    const member = await join();
    await spaceStore.setMemberRole(spaceId, member.id, 'MEMBER');
    const guest = await join();
    return { spaceId, owner, member, guest };
  }

  async function upload(
    spaceId: string,
    user: User,
    bytes: Uint8Array,
    name: string,
    options: { contentType?: string; origin?: string } = {},
  ) {
    const res = await post(`/api/spaces/${spaceId}/attachments`, {
      token: user.token,
      ...(options.origin ? { origin: options.origin } : {}),
      headers: {
        'Content-Type': options.contentType ?? 'application/octet-stream',
        'X-Attachment-Name': encodeURIComponent(name),
      },
      body: bytes,
    });
    return { status: res.status, data: (await res.json()) as Record<string, unknown> };
  }

  async function download(spaceId: string, user: User, id: string) {
    return fetch(`${baseUrl}/api/spaces/${spaceId}/attachments/${id}`, {
      headers: { Cookie: `${SESSION_COOKIE}=${user.token}` },
    });
  }

  return { clock, chats, attachments, blobs, logs, baseUrl, space, upload, download, post };
}

function cookieToken(res: Response): string {
  const cookie = res.headers.getSetCookie().find((c) => c.startsWith(`${SESSION_COOKIE}=`));
  return cookie!.slice(SESSION_COOKIE.length + 1).split(';')[0]!;
}

// Real HTTP round trips: the first test pays Express and fetch start-up, which
// can pass the 5 s default when the full suite runs every file in parallel.
const HTTP_TEST_TIMEOUT_MS = 20_000;

describe('POST /api/spaces/:spaceId/attachments', { timeout: HTTP_TEST_TIMEOUT_MS }, () => {
  it('stores a Member upload and types it from the bytes, ignoring a spoofed Content-Type', async () => {
    const h = await setup();
    const { spaceId, member } = await h.space();
    const res = await h.upload(spaceId, member, PNG, 'shot.png', { contentType: 'text/html' });
    expect(res.status).toBe(201);
    expect(res.data).toEqual({
      id: expect.any(String),
      name: 'shot.png',
      size: PNG.length,
      contentType: 'image/png',
    });
    // A JSON Content-Type does not send the bytes through the JSON parser either.
    const json = await h.upload(spaceId, member, PNG, 'two.png', {
      contentType: 'application/json',
    });
    expect(json.status).toBe(201);
    expect(json.data['contentType']).toBe('image/png');

    const row = await h.attachments.findById(res.data['id'] as string);
    expect(row).toMatchObject({ spaceId, uploaderId: member.id, messageId: null });
    // The blob key is server-generated and never holds the client's filename (Req 54.3).
    expect(row!.blobKey).toMatch(new RegExp(`^${spaceId}/[0-9a-f-]{36}$`));
    expect(await h.blobs.get(row!.blobKey)).toEqual(PNG);
  });

  it('rejects an SVG, whatever its name or claimed type', async () => {
    const h = await setup();
    const { spaceId, member } = await h.space();
    const svg = await h.upload(spaceId, member, SVG, 'logo.svg', {
      contentType: 'image/svg+xml',
    });
    expect(svg.status).toBe(400);
    expect(svg.data).toMatchObject({ error: { field: 'name' } });
    const disguised = await h.upload(spaceId, member, SVG, 'logo.png', {
      contentType: 'image/png',
    });
    expect(disguised.status).toBe(400);
    expect(h.blobs.keys()).toEqual([]);
  });

  it('denies a Guest with the forbidden message and stores nothing', async () => {
    const h = await setup();
    const { spaceId, guest } = await h.space();
    const res = await h.upload(spaceId, guest, TEXT, 'notes.txt');
    expect(res.status).toBe(403);
    expect(res.data).toEqual({ error: { field: 'permission', message: FORBIDDEN_MESSAGE } });
    expect(h.blobs.keys()).toEqual([]);
  });

  it('rejects a cross-origin upload before any work', async () => {
    const h = await setup();
    const { spaceId, member } = await h.space();
    const res = await h.upload(spaceId, member, TEXT, 'notes.txt', { origin: EVIL_ORIGIN });
    expect(res.status).toBe(403);
    expect(res.data).toEqual({ error: { field: 'origin', message: ORIGIN_REJECTED_MESSAGE } });
    expect(h.blobs.keys()).toEqual([]);
  });

  it('enforces the 200 MiB Space quota', async () => {
    const h = await setup();
    const { spaceId, member } = await h.space();
    // Existing rows count toward the quota whether or not they are attached.
    await h.attachments.create({
      spaceId,
      uploaderId: member.id,
      name: 'big.pdf',
      contentType: 'application/pdf',
      size: SPACE_ATTACHMENT_QUOTA_BYTES - TEXT.length,
      blobKey: createBlobKey(spaceId),
    });
    expect((await h.upload(spaceId, member, TEXT, 'fits.txt')).status).toBe(201);
    const over = await h.upload(spaceId, member, new Uint8Array([0x61]), 'one.txt');
    expect(over.status).toBe(413);
    expect(over.data).toEqual({ error: { field: 'quota', message: ATTACHMENT_QUOTA_MESSAGE } });
  });

  it('answers 413 for a body over 2 MiB and accepts exactly 2 MiB', async () => {
    const h = await setup();
    const { spaceId, member } = await h.space();
    const max = new Uint8Array(ATTACHMENT_LIMITS.maxBytes).fill(0x61);
    expect((await h.upload(spaceId, member, max, 'max.txt')).status).toBe(201);
    const tooBig = new Uint8Array(ATTACHMENT_LIMITS.maxBytes + 1).fill(0x61);
    const res = await h.upload(spaceId, member, tooBig, 'big.txt');
    expect(res.status).toBe(413);
    expect(h.blobs.keys()).toHaveLength(1);
  });

  it('allows 10 uploads per minute and refuses the 11th with 429', async () => {
    const h = await setup();
    const { spaceId, member } = await h.space();
    for (let i = 0; i < 10; i++) {
      expect((await h.upload(spaceId, member, TEXT, `n${i}.txt`)).status).toBe(201);
    }
    const res = await h.upload(spaceId, member, TEXT, 'n10.txt');
    expect(res.status).toBe(429);
    expect(res.data).toMatchObject({ error: { field: 'rate' } });
    h.clock.now += 60_000;
    expect((await h.upload(spaceId, member, TEXT, 'later.txt')).status).toBe(201);
  });

  it('decodes and sanitizes the X-Attachment-Name header and refuses malformed encoding', async () => {
    const h = await setup();
    const { spaceId, member } = await h.space();
    const res = await h.upload(spaceId, member, TEXT, '../../etc/Notizen – Ü.txt');
    expect(res.status).toBe(201);
    expect(res.data['name']).toBe('....etcNotizen – Ü.txt');
    const bad = await h.post(`/api/spaces/${spaceId}/attachments`, {
      token: member.token,
      headers: { 'X-Attachment-Name': '%E0%A4%A.txt' },
      body: TEXT,
    });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toMatchObject({ error: { field: 'name' } });
  });
});

describe('GET /api/spaces/:spaceId/attachments/:id', { timeout: HTTP_TEST_TIMEOUT_MS }, () => {
  it('sends the bytes as a download with the safety headers and the sniffed type', async () => {
    const h = await setup();
    const { spaceId, member } = await h.space();
    const up = await h.upload(spaceId, member, PNG, 'Ünïcode "shot".png', {
      contentType: 'text/html',
    });
    const res = await h.download(spaceId, member, up.data['id'] as string);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('content-disposition')).toBe(
      `attachment; filename="_n_code _shot_.png"; filename*=UTF-8''%C3%9Cn%C3%AFcode%20%22shot%22.png`,
    );
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('content-security-policy')).toBe('sandbox');
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(PNG);
  });

  it('lets only the uploader read an unattached upload, with the same 404 as a missing id', async () => {
    const h = await setup();
    const { spaceId, member, owner } = await h.space();
    const up = await h.upload(spaceId, member, TEXT, 'notes.txt');
    const id = up.data['id'] as string;
    const notFound = { error: { field: 'attachment', message: ATTACHMENT_NOT_FOUND_MESSAGE } };

    const other = await h.download(spaceId, owner, id);
    const missing = await h.download(spaceId, owner, '00000000-0000-4000-8000-000000000000');
    expect(other.status).toBe(404);
    expect(missing.status).toBe(404);
    expect(await other.json()).toEqual(notFound);
    expect(await missing.json()).toEqual(notFound);
    expect((await h.download(spaceId, member, id)).status).toBe(200);
  });

  it('answers 404 to a third User for a Direct_Message Attachment', async () => {
    const h = await setup();
    const { spaceId, member, owner, guest } = await h.space();
    const up = await h.upload(spaceId, member, TEXT, 'secret.txt');
    const id = up.data['id'] as string;
    await h.chats.insert(
      {
        id: 'dm-1',
        spaceId,
        channel: 'dm',
        senderId: member.id,
        recipientId: owner.id,
        body: '',
        createdAt: h.clock.now,
      },
      { name: 'Member', avatarConfig: '' },
    );
    const attached = await h.attachments.attach([id], 'dm-1', { spaceId, uploaderId: member.id });
    expect(attached.ok).toBe(true);

    expect((await h.download(spaceId, member, id)).status).toBe(200);
    expect((await h.download(spaceId, owner, id)).status).toBe(200);
    const third = await h.download(spaceId, guest, id);
    expect(third.status).toBe(404);
    expect(await third.json()).toEqual({
      error: { field: 'attachment', message: ATTACHMENT_NOT_FOUND_MESSAGE },
    });
  });

  it('lets every member read an Everyone Attachment, and history lists it', async () => {
    const h = await setup();
    const { spaceId, member, guest } = await h.space();
    const up = await h.upload(spaceId, member, TEXT, 'agenda.txt');
    const info = up.data as unknown as AttachmentInfo;
    await h.chats.insert(
      {
        id: 'e-1',
        spaceId,
        channel: 'everyone',
        senderId: member.id,
        recipientId: '',
        body: '',
        createdAt: h.clock.now,
      },
      { name: 'Member', avatarConfig: '' },
    );
    await h.attachments.attach([info.id], 'e-1', { spaceId, uploaderId: member.id });

    expect((await h.download(spaceId, guest, info.id)).status).toBe(200);
    const history = await fetch(`${h.baseUrl}/api/spaces/${spaceId}/chat?channel=everyone`, {
      headers: { Cookie: `${SESSION_COOKIE}=${guest.token}` },
    });
    const body = (await history.json()) as { messages: { id: string; attachments?: unknown }[] };
    expect(body.messages).toHaveLength(1);
    expect(body.messages[0]!.attachments).toEqual([info]);
  });

  it('answers 403 to a non-member before looking the file up', async () => {
    const h = await setup();
    const first = await h.space();
    const second = await h.space();
    const up = await h.upload(first.spaceId, first.member, TEXT, 'notes.txt');
    const res = await h.download(first.spaceId, second.member, up.data['id'] as string);
    expect(res.status).toBe(403);
  });
});

describe('attachmentDisposition', () => {
  it('quotes an ASCII fallback and percent-encodes the exact name', () => {
    expect(attachmentDisposition('report.pdf')).toBe(
      `attachment; filename="report.pdf"; filename*=UTF-8''report.pdf`,
    );
    expect(attachmentDisposition("a;b'(c)*%.txt")).toBe(
      `attachment; filename="a;b'(c)*_.txt"; filename*=UTF-8''a%3Bb%27%28c%29%2A%25.txt`,
    );
  });
});
