import { describe, expect, it } from 'vitest';
import {
  createAttachmentService,
  ORPHAN_MAX_AGE_MS,
  ORPHAN_SWEEP_INTERVAL_MS,
  startOrphanSweep,
} from './attachment-service';
import { MemoryAttachmentStore, type NewAttachment } from './attachment-store';
import { MemoryBlobStore } from './blob-store';
import { MemoryChatStore } from './chat-store';
import type { TimerHandle, Timers } from './space-world';

const SPACE = 'space-a';
const USER = 'user-1';
const TEXT = new TextEncoder().encode('hello\n');

/** A real in-memory Blob_Store whose deletes fail while `failDeletes` is set. */
class FlakyBlobStore extends MemoryBlobStore {
  failDeletes = false;
  override async delete(key: string): Promise<void> {
    if (this.failDeletes) throw new Error('blob store unavailable');
    return super.delete(key);
  }
}

/** A real in-memory Attachment store whose `create` fails while `failCreate` is set. */
class FailingCreateStore extends MemoryAttachmentStore {
  failCreate = false;
  override async create(input: NewAttachment) {
    if (this.failCreate) throw new Error('database unavailable');
    return super.create(input);
  }
}

function setup() {
  const clock = { now: 10_000_000 };
  const attachments = new FailingCreateStore({ now: () => clock.now });
  const blobs = new FlakyBlobStore();
  const chats = new MemoryChatStore();
  const logs: string[] = [];
  const service = createAttachmentService({
    attachments,
    blobs,
    chats,
    now: () => clock.now,
    log: (m) => logs.push(m),
  });
  async function uploaded(name = 'notes.txt'): Promise<string> {
    const result = await service.upload({ spaceId: SPACE, uploaderId: USER, name, bytes: TEXT });
    if (!result.ok) throw new Error(result.error.message);
    return result.value.id;
  }
  async function attachedTo(messageId: string): Promise<string> {
    const id = await uploaded();
    const result = await attachments.attach([id], messageId, { spaceId: SPACE, uploaderId: USER });
    expect(result.ok).toBe(true);
    return id;
  }
  return { clock, attachments, blobs, chats, logs, service, uploaded, attachedTo };
}

describe('upload', () => {
  it('deletes the blob again when the metadata row cannot be stored', async () => {
    const h = setup();
    h.attachments.failCreate = true;
    await expect(
      h.service.upload({ spaceId: SPACE, uploaderId: USER, name: 'a.txt', bytes: TEXT }),
    ).rejects.toThrow('database unavailable');
    expect(h.blobs.keys()).toEqual([]);
  });
});

describe('deleteAttachmentsForMessage', () => {
  it('removes the blob and the row of every Attachment of the message', async () => {
    const h = setup();
    const first = await h.attachedTo('m1');
    const second = await h.attachedTo('m1');
    const other = await h.attachedTo('m2');
    await h.service.deleteAttachmentsForMessage('m1');
    expect(await h.attachments.findById(first)).toBeNull();
    expect(await h.attachments.findById(second)).toBeNull();
    expect(h.blobs.keys()).toEqual([(await h.attachments.findById(other))!.blobKey]);
    expect(h.logs).toEqual([]);
  });

  it('logs a failed blob delete, keeps no readable row, and the sweep deletes the blob later', async () => {
    const h = setup();
    const id = await h.attachedTo('m1');
    const { blobKey } = (await h.attachments.findById(id))!;
    h.blobs.failDeletes = true;
    await h.service.deleteAttachmentsForMessage('m1');

    expect(h.logs).toHaveLength(1);
    expect(h.logs[0]).toContain(`attachment blob delete failed for ${id}`);
    expect(h.blobs.keys()).toEqual([blobKey]);
    // The row is detached and marked: nobody can read or re-attach it.
    expect(await h.service.readable(SPACE, id, USER)).toBeNull();
    const again = await h.attachments.attach([id], 'm3', { spaceId: SPACE, uploaderId: USER });
    expect(again.ok).toBe(false);

    // A sweep while the store is still down retries and keeps the record.
    expect(await h.service.sweepOrphans()).toEqual({ deleted: 0, failed: 1 });
    h.blobs.failDeletes = false;
    expect(await h.service.sweepOrphans()).toEqual({ deleted: 1, failed: 0 });
    expect(h.blobs.keys()).toEqual([]);
    expect(await h.attachments.findById(id)).toBeNull();
  });
});

describe('sweepOrphans', () => {
  it('deletes uploads unattached for more than 1 hour and keeps newer and attached ones', async () => {
    const h = setup();
    const old = await h.uploaded('old.txt');
    const oldAttached = await h.attachedTo('m1');
    h.clock.now += 30 * 60 * 1000;
    const recent = await h.uploaded('recent.txt');
    h.clock.now += ORPHAN_MAX_AGE_MS - 30 * 60 * 1000 + 1;

    expect(await h.service.sweepOrphans()).toEqual({ deleted: 1, failed: 0 });
    expect(await h.attachments.findById(old)).toBeNull();
    expect(await h.attachments.findById(recent)).not.toBeNull();
    expect(await h.attachments.findById(oldAttached)).not.toBeNull();
    expect(h.blobs.keys()).toHaveLength(2);
  });
});

describe('startOrphanSweep', () => {
  function manualTimers() {
    const pending: { fn: () => void; ms: number; cleared: boolean }[] = [];
    const timers: Timers = {
      setTimeout(fn, ms): TimerHandle {
        const entry = { fn, ms, cleared: false };
        pending.push(entry);
        return { clear: () => (entry.cleared = true) };
      },
    };
    return { timers, pending };
  }

  it('runs a pass every 10 minutes, keeps going after a failed pass, and stops', async () => {
    const { timers, pending } = manualTimers();
    let passes = 0;
    const logs: string[] = [];
    const sweep = startOrphanSweep(
      {
        sweepOrphans: async () => {
          passes++;
          if (passes === 1) throw new Error('database unavailable');
          return { deleted: 0, failed: 0 };
        },
      },
      { timers, log: (m) => logs.push(m) },
    );
    expect(pending).toHaveLength(1);
    expect(pending[0]!.ms).toBe(ORPHAN_SWEEP_INTERVAL_MS);

    pending[0]!.fn();
    await new Promise((resolve) => setImmediate(resolve));
    expect(passes).toBe(1);
    expect(logs).toEqual(['[hollowmere] attachment sweep failed: Error']);
    expect(pending).toHaveLength(2);

    pending[1]!.fn();
    await new Promise((resolve) => setImmediate(resolve));
    expect(passes).toBe(2);
    expect(pending).toHaveLength(3);

    sweep.stop();
    expect(pending[2]!.cleared).toBe(true);
  });
});
