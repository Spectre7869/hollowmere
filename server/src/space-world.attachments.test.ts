import { beforeAll, describe, expect, it } from 'vitest';
import {
  CHAT_BODY_RULE_MESSAGE,
  FORBIDDEN_MESSAGE,
  SPAWN_AREA_NAME,
  err,
  type ChatDelivery,
  type ChatRejection,
  type GameMap,
  type PartCatalog,
  type Result,
  type SpaceRole,
} from '@hollowmere/shared';
import {
  ATTACH_REJECTED_MESSAGE,
  MemoryAttachmentStore,
  type AttachmentRecord,
  type AttachOwner,
} from './attachment-store';
import { createBlobKey } from './blob-store';
import { MemoryChatStore } from './chat-store';
import { MemoryLastPositionStore } from './last-position-store';
import { MemorySessionStore } from './memory-session-store';
import { loadPartCatalog } from './part-catalog';
import { SpaceState } from './presence-schema';
import type { MemberRecord } from './space-store';
import { ATTACHMENT_IDS_RULE_MESSAGE, SpaceWorld } from './space-world';

const SPACE = 'space-1';

let catalog: PartCatalog;
beforeAll(async () => {
  const loaded = await loadPartCatalog();
  if (!loaded.ok) throw new Error(loaded.error.message);
  catalog = loaded.value;
});

function makeMap(): GameMap {
  const width = 6;
  const height = 6;
  const count = width * height;
  const empty = (): number[] => new Array<number>(count).fill(0);
  return {
    width,
    height,
    tileSize: 32,
    layers: {
      floor: new Array<number>(count).fill(1),
      walls: empty(),
      objects: empty(),
      aboveAvatar: empty(),
      effects: empty(),
    },
    objects: [],
    areas: [{ name: SPAWN_AREA_NAME, type: 'spawn', col: 0, row: 0, w: 6, h: 6 }],
  };
}

/** A real in-memory store whose `attach` refuses while `refuseAttach` is set (a lost race). */
class RacingAttachmentStore extends MemoryAttachmentStore {
  refuseAttach = false;
  override async attach(
    ids: readonly string[],
    messageId: string,
    owner: AttachOwner,
  ): Promise<Result<AttachmentRecord[]>> {
    if (this.refuseAttach) return err('attachmentIds', ATTACH_REJECTED_MESSAGE);
    return super.attach(ids, messageId, owner);
  }
}

function setup() {
  const chats = new MemoryChatStore();
  const attachments = new RacingAttachmentStore();
  const records = new Map<string, MemberRecord>();
  const delivered: { sessionId: string; delivery: ChatDelivery }[] = [];
  const rejected: { sessionId: string; rejection: ChatRejection }[] = [];
  let ids = 0;
  const world = new SpaceWorld({
    spaceId: SPACE,
    map: makeMap(),
    state: new SpaceState(),
    positions: new MemoryLastPositionStore(),
    send: () => undefined,
    catalog,
    profiles: new MemorySessionStore(),
    rejectAvatar: () => undefined,
    chats,
    attachments,
    members: {
      findMember: async (spaceId, userId) => {
        const m = records.get(userId);
        return m !== undefined && m.spaceId === spaceId ? { ...m } : null;
      },
    },
    sendChat: (sessionId, delivery) => delivered.push({ sessionId, delivery }),
    rejectChat: (sessionId, rejection) => rejected.push({ sessionId, rejection }),
    newId: () => `m${++ids}`,
    random: { next: () => 0.5 },
    log: () => undefined,
  });

  async function join(userId: string, role: SpaceRole = 'MEMBER'): Promise<void> {
    records.set(userId, { spaceId: SPACE, userId, role, banned: false });
    await world.join(`s-${userId}`, { userId, name: userId, avatarConfig: '{}', role });
  }

  async function upload(uploaderId: string, spaceId = SPACE): Promise<string> {
    const row = await attachments.create({
      spaceId,
      uploaderId,
      name: 'notes.txt',
      contentType: 'text/plain; charset=utf-8',
      size: 6,
      blobKey: createBlobKey(spaceId),
    });
    return row.id;
  }

  return { world, chats, attachments, delivered, rejected, join, upload };
}

describe('chat with attachmentIds', () => {
  it('accepts an empty body with an Attachment, attaches it, and delivers it to everyone', async () => {
    const h = setup();
    await h.join('u1');
    await h.join('u2', 'GUEST');
    const id = await h.upload('u1');

    await h.world.chat('s-u1', { channel: 'everyone', body: '', attachmentIds: [id] });

    expect(h.rejected).toEqual([]);
    const info = { id, name: 'notes.txt', size: 6, contentType: 'text/plain; charset=utf-8' };
    expect(h.delivered.map((d) => d.sessionId).sort()).toEqual(['s-u1', 's-u2']);
    for (const { delivery } of h.delivered) {
      expect(delivery).toMatchObject({ id: 'm1', body: '', attachments: [info] });
    }
    expect(h.chats.all()).toHaveLength(1);
    expect((await h.attachments.findById(id))!.messageId).toBe('m1');
  });

  it('rejects an empty body without an Attachment', async () => {
    const h = setup();
    await h.join('u1');
    await h.world.chat('s-u1', { channel: 'everyone', body: '  ', clientId: 'c1' });
    expect(h.rejected).toEqual([
      {
        sessionId: 's-u1',
        rejection: { clientId: 'c1', field: 'body', message: CHAT_BODY_RULE_MESSAGE },
      },
    ]);
    expect(h.chats.all()).toEqual([]);
  });

  it("rejects another User's upload and stores nothing", async () => {
    const h = setup();
    await h.join('u1');
    await h.join('u2');
    const theirs = await h.upload('u2');

    await h.world.chat('s-u1', {
      channel: 'everyone',
      body: 'look',
      attachmentIds: [theirs],
      clientId: 'c1',
    });

    expect(h.rejected).toEqual([
      {
        sessionId: 's-u1',
        rejection: { clientId: 'c1', field: 'attachmentIds', message: ATTACH_REJECTED_MESSAGE },
      },
    ]);
    expect(h.delivered).toEqual([]);
    expect(h.chats.all()).toEqual([]);
    expect((await h.attachments.findById(theirs))!.messageId).toBeNull();
  });

  it('rejects an upload from another Space and an already attached one', async () => {
    const h = setup();
    await h.join('u1');
    const elsewhere = await h.upload('u1', 'space-2');
    await h.world.chat('s-u1', { channel: 'everyone', body: 'x', attachmentIds: [elsewhere] });
    const id = await h.upload('u1');
    await h.world.chat('s-u1', { channel: 'everyone', body: 'first', attachmentIds: [id] });
    await h.world.chat('s-u1', { channel: 'everyone', body: 'again', attachmentIds: [id] });
    expect(h.rejected.map((r) => r.rejection.field)).toEqual(['attachmentIds', 'attachmentIds']);
    expect(h.chats.all().map((m) => m.body)).toEqual(['first']);
  });

  it('removes the stored message and rejects when attaching fails after the insert', async () => {
    const h = setup();
    await h.join('u1');
    const id = await h.upload('u1');
    h.attachments.refuseAttach = true;

    await h.world.chat('s-u1', { channel: 'everyone', body: 'hi', attachmentIds: [id] });

    expect(h.rejected.map((r) => r.rejection)).toEqual([
      { clientId: '', field: 'attachmentIds', message: ATTACH_REJECTED_MESSAGE },
    ]);
    expect(h.delivered).toEqual([]);
    expect(h.chats.all()).toEqual([]);
  });

  it('refuses attachmentIds from a Guest, on Nearby, and over 3 or repeated', async () => {
    const h = setup();
    await h.join('g1', 'GUEST');
    await h.join('u1');
    const guestId = await h.upload('g1');
    await h.world.chat('s-g1', { channel: 'everyone', body: '', attachmentIds: [guestId] });
    expect(h.rejected.at(-1)!.rejection).toMatchObject({
      field: 'attachmentIds',
      message: FORBIDDEN_MESSAGE,
    });

    const id = await h.upload('u1');
    await h.world.chat('s-u1', { channel: 'nearby', body: 'x', attachmentIds: [id] });
    expect(h.rejected.at(-1)!.rejection.field).toBe('attachmentIds');

    await h.world.chat('s-u1', { channel: 'everyone', body: 'x', attachmentIds: [id, id] });
    expect(h.rejected.at(-1)!.rejection.message).toBe(ATTACHMENT_IDS_RULE_MESSAGE);
    await h.world.chat('s-u1', {
      channel: 'everyone',
      body: 'x',
      attachmentIds: ['a', 'b', 'c', 'd'],
    });
    expect(h.rejected.at(-1)!.rejection.message).toBe(ATTACHMENT_IDS_RULE_MESSAGE);
    expect(h.chats.all()).toEqual([]);
    expect(h.delivered).toEqual([]);
  });

  it('delivers a Direct_Message Attachment to the two parties only', async () => {
    const h = setup();
    await h.join('u1');
    await h.join('u2');
    await h.join('u3');
    const id = await h.upload('u1');
    await h.world.chat('s-u1', {
      channel: 'dm',
      recipientId: 'u2',
      body: '',
      attachmentIds: [id],
    });
    expect(h.delivered.map((d) => d.sessionId).sort()).toEqual(['s-u1', 's-u2']);
    expect(h.delivered[0]!.delivery.attachments).toHaveLength(1);
  });
});
