import { describe, expect, it } from 'vitest';
import {
  ATTACH_REJECTED_MESSAGE,
  MemoryAttachmentStore,
  type NewAttachment,
} from './attachment-store';
import { createBlobKey } from './blob-store';

function upload(overrides: Partial<NewAttachment> = {}): NewAttachment {
  const spaceId = overrides.spaceId ?? 'space-a';
  return {
    spaceId,
    uploaderId: 'user-1',
    name: 'notes.txt',
    contentType: 'text/plain; charset=utf-8',
    size: 100,
    blobKey: createBlobKey(spaceId),
    ...overrides,
  };
}

const OWNER = { spaceId: 'space-a', uploaderId: 'user-1' };
const REJECTED = {
  ok: false,
  error: { field: 'attachmentIds', message: ATTACH_REJECTED_MESSAGE },
};

function clockStore(start = 1_000_000): {
  store: MemoryAttachmentStore;
  tick: (ms: number) => void;
} {
  let now = start;
  return {
    store: new MemoryAttachmentStore({ now: () => now }),
    tick: (ms) => {
      now += ms;
    },
  };
}

describe('MemoryAttachmentStore', () => {
  it('creates an unattached row and finds it by id', async () => {
    const { store } = clockStore(5000);
    const input = upload();
    const row = await store.create(input);
    expect(row).toEqual({ ...input, id: row.id, messageId: null, createdAt: 5000 });
    expect(await store.findById(row.id)).toEqual(row);
    expect(await store.findById('missing')).toBeNull();
  });

  it('refuses a second row with the same blob key', async () => {
    const store = new MemoryAttachmentStore();
    const input = upload();
    await store.create(input);
    await expect(store.create({ ...input })).rejects.toThrow();
  });

  it('sums the bytes of one Space, attached or not', async () => {
    const store = new MemoryAttachmentStore();
    expect(await store.totalBytes('space-a')).toBe(0);
    const a = await store.create(upload({ size: 2_097_152 }));
    await store.create(upload({ size: 10 }));
    await store.create(upload({ spaceId: 'space-b', size: 999 }));
    await store.attach([a.id], 'message-1', OWNER);
    expect(await store.totalBytes('space-a')).toBe(2_097_162);
    expect(await store.totalBytes('space-b')).toBe(999);
    await store.delete(a.id);
    expect(await store.totalBytes('space-a')).toBe(10);
  });

  it('attaches the sender’s own unattached uploads to a message', async () => {
    const store = new MemoryAttachmentStore();
    const a = await store.create(upload());
    const b = await store.create(upload());
    const result = await store.attach([b.id, a.id], 'message-1', OWNER);
    expect(result.ok && result.value.map((r) => [r.id, r.messageId])).toEqual([
      [b.id, 'message-1'],
      [a.id, 'message-1'],
    ]);
    expect((await store.findById(a.id))?.messageId).toBe('message-1');
  });

  it('attaches all or none when any id fails the ownership rules', async () => {
    const store = new MemoryAttachmentStore();
    const mine = await store.create(upload());
    const theirs = await store.create(upload({ uploaderId: 'user-2' }));
    const otherSpace = await store.create(upload({ spaceId: 'space-b' }));
    const used = await store.create(upload());
    await store.attach([used.id], 'message-0', OWNER);

    for (const ids of [
      [mine.id, theirs.id],
      [mine.id, otherSpace.id],
      [mine.id, used.id],
      [mine.id, 'missing'],
      [mine.id, mine.id],
    ]) {
      expect(await store.attach(ids, 'message-1', OWNER)).toEqual(REJECTED);
    }
    expect((await store.findById(mine.id))?.messageId).toBeNull();
    expect((await store.findById(used.id))?.messageId).toBe('message-0');
  });

  it('lists unattached rows created strictly before the cutoff, oldest first', async () => {
    const { store, tick } = clockStore(0);
    const oldest = await store.create(upload());
    tick(1000);
    const old = await store.create(upload({ spaceId: 'space-b' }));
    const attachedOld = await store.create(upload());
    await store.attach([attachedOld.id], 'message-1', OWNER);
    tick(1000);
    const atCutoff = await store.create(upload());
    tick(1);
    await store.create(upload());

    const orphans = await store.listUnattachedBefore(2000);
    expect(orphans.map((r) => r.id)).toEqual([oldest.id, old.id]);
    expect((await store.listUnattachedBefore(2001)).map((r) => r.id)).toEqual([
      oldest.id,
      old.id,
      atCutoff.id,
    ]);
    expect((await store.listUnattachedBefore(2000, 1)).map((r) => r.id)).toEqual([oldest.id]);
    expect(await store.listUnattachedBefore(0)).toEqual([]);
  });

  it('returns copies, so callers cannot change stored rows', async () => {
    const store = new MemoryAttachmentStore();
    const row = await store.create(upload());
    row.size = 1;
    const found = await store.findById(row.id);
    found!.messageId = 'tampered';
    expect(await store.findById(row.id)).toMatchObject({ size: 100, messageId: null });
  });

  it('deletes a row, and deleting a missing id is not an error', async () => {
    const store = new MemoryAttachmentStore();
    const row = await store.create(upload());
    await store.delete(row.id);
    await store.delete(row.id);
    expect(await store.findById(row.id)).toBeNull();
  });
});
