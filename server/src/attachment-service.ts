/**
 * File Attachments (Req 54.1–54.9): upload, the read check for downloads, deletion with
 * a message, and the orphan sweep. Bytes live in the `BlobStore`, metadata in the
 * `AttachmentStore`; this module keeps the two consistent.
 *
 * Deletion always runs in three steps: mark the row deleted (`markDeleted`), delete the
 * blob, delete the row. A failed blob delete leaves the marked row in place, so the
 * sweep finds it through `listDeleted` (also after a restart) without listing blobs.
 */
import { err, ok, validateAttachment, type AttachmentInfo, type Result } from '@hollowmere/shared';
import { toAttachmentInfo, type AttachmentRecord, type AttachmentStore } from './attachment-store';
import { createBlobKey, type BlobStore } from './blob-store';
import type { ChatStore } from './chat-store';
import { SYSTEM_TIMERS, type TimerHandle, type Timers } from './space-world';

/** Stored Attachment bytes allowed per Space, attached or not (Req 54.8). */
export const SPACE_ATTACHMENT_QUOTA_BYTES = 200 * 1024 * 1024;
export const ATTACHMENT_QUOTA_MESSAGE =
  'This Space has used its 200 MiB attachment quota. Delete some files and try again.';
/** How often the orphan sweep runs (design.md, Attachments). */
export const ORPHAN_SWEEP_INTERVAL_MS = 10 * 60 * 1000;
/** Unattached uploads older than this are deleted by the sweep (Req 54.9). */
export const ORPHAN_MAX_AGE_MS = 60 * 60 * 1000;

export interface UploadInput {
  spaceId: string;
  uploaderId: string;
  /** The client's filename, already decoded from the header. */
  name: string;
  bytes: Uint8Array;
}

export interface SweepResult {
  /** Rows whose blob and row were both deleted. */
  deleted: number;
  /** Rows whose blob delete failed; they stay marked and are retried next pass. */
  failed: number;
}

export interface AttachmentService {
  /**
   * Validates the bytes and name (`validateAttachment`), checks the Space quota, writes
   * the blob, then the metadata row; if the row cannot be stored the blob is deleted.
   * Expected refusals are results (fields `size`, `bytes`, `name`, `quota`); storage
   * failures reject.
   */
  upload(input: UploadInput): Promise<Result<AttachmentInfo>>;
  /**
   * The Attachment when `userId` (already checked to be a non-banned member of `spaceId`)
   * may read it: the uploader while it is unattached, any member for an Everyone message,
   * and only the sender and the recipient for a Direct_Message (Req 54.5). Null for a
   * missing Attachment and for no access alike (Req 54.6).
   */
  readable(spaceId: string, attachmentId: string, userId: string): Promise<AttachmentRecord | null>;
  /** The stored bytes of a readable Attachment, or null when the blob is gone. */
  bytesOf(record: AttachmentRecord): Promise<Uint8Array | null>;
  /** `AttachmentInfo` lists by message id, for chat history (Req 19.5). */
  infoByMessage(messageIds: readonly string[]): Promise<Map<string, AttachmentInfo[]>>;
  /**
   * Deletes the blobs and rows of every Attachment of a message (Req 54.9). Call it before
   * the message row is deleted, because that delete cascades to the rows. A failed blob
   * delete is logged and left to the sweep. Never rejects for a blob failure.
   */
  deleteAttachmentsForMessage(messageId: string): Promise<void>;
  /** Deletes unattached uploads older than 1 hour and retries failed blob deletes. */
  sweepOrphans(): Promise<SweepResult>;
}

export interface AttachmentServiceDeps {
  attachments: AttachmentStore;
  blobs: BlobStore;
  chats: Pick<ChatStore, 'findById'>;
  /** Clock in epoch ms; defaults to `Date.now`. */
  now?: () => number;
  /** Error sink; receives error names and ids only. */
  log?: (message: string) => void;
}

export function createAttachmentService(deps: AttachmentServiceDeps): AttachmentService {
  const { attachments, blobs } = deps;
  const now = deps.now ?? Date.now;
  const log = deps.log ?? ((message: string) => console.error(message));
  /** spaceId → the tail of that Space's upload queue, so quota checks never race. */
  const uploadQueues = new Map<string, Promise<unknown>>();

  function inSpaceQueue<T>(spaceId: string, job: () => Promise<T>): Promise<T> {
    const previous = uploadQueues.get(spaceId) ?? Promise.resolve();
    const run = previous.then(job, job);
    const tail = run.catch(() => undefined);
    uploadQueues.set(spaceId, tail);
    void tail.then(() => {
      if (uploadQueues.get(spaceId) === tail) uploadQueues.delete(spaceId);
    });
    return run;
  }

  /** Blob, then row, of an already marked row. False when the blob delete failed. */
  async function finishDelete(record: AttachmentRecord): Promise<boolean> {
    try {
      await blobs.delete(record.blobKey);
    } catch (error) {
      log(
        `[hollowmere] attachment blob delete failed for ${record.id}: ${describeError(error)}; ` +
          'the orphan sweep will retry it',
      );
      return false;
    }
    await attachments.delete(record.id);
    return true;
  }

  return {
    async upload(input) {
      const valid = validateAttachment({
        name: input.name,
        size: input.bytes.length,
        bytes: input.bytes,
      });
      if (!valid.ok) return valid;
      const size = input.bytes.length;
      return inSpaceQueue(input.spaceId, async (): Promise<Result<AttachmentInfo>> => {
        const used = await attachments.totalBytes(input.spaceId);
        if (used + size > SPACE_ATTACHMENT_QUOTA_BYTES) {
          return err('quota', ATTACHMENT_QUOTA_MESSAGE);
        }
        const blobKey = createBlobKey(input.spaceId);
        await blobs.put(blobKey, input.bytes);
        let record: AttachmentRecord;
        try {
          record = await attachments.create({
            spaceId: input.spaceId,
            uploaderId: input.uploaderId,
            name: valid.value.name,
            contentType: valid.value.contentType,
            size,
            blobKey,
          });
        } catch (error) {
          await blobs.delete(blobKey).catch((deleteError: unknown) => {
            log(
              `[hollowmere] attachment blob cleanup failed after a metadata error: ` +
                describeError(deleteError),
            );
          });
          throw error;
        }
        return ok(toAttachmentInfo(record));
      });
    },

    async readable(spaceId, attachmentId, userId) {
      const record = await attachments.findById(attachmentId);
      if (record === null || record.spaceId !== spaceId) return null;
      if (record.messageId === null) {
        // Unattached (or marked deleted, whose uploader is the sentinel): uploader only.
        return record.uploaderId === userId ? record : null;
      }
      const message = await deps.chats.findById(record.messageId);
      if (message === null || message.spaceId !== spaceId) return null;
      if (message.channel === 'dm') {
        return message.senderId === userId || message.recipientId === userId ? record : null;
      }
      return record;
    },

    bytesOf(record) {
      return blobs.get(record.blobKey);
    },

    async infoByMessage(messageIds) {
      const byMessage = new Map<string, AttachmentInfo[]>();
      if (messageIds.length === 0) return byMessage;
      for (const record of await attachments.listByMessages(messageIds)) {
        if (record.messageId === null) continue;
        const list = byMessage.get(record.messageId) ?? [];
        list.push(toAttachmentInfo(record));
        byMessage.set(record.messageId, list);
      }
      return byMessage;
    },

    async deleteAttachmentsForMessage(messageId) {
      const records = await attachments.listByMessages([messageId]);
      for (const record of records) {
        // Marking first detaches the row, so the message delete's cascade cannot drop
        // the only record of a blob whose delete failed.
        await attachments.markDeleted(record.id);
        await finishDelete(record);
      }
    },

    async sweepOrphans() {
      const result: SweepResult = { deleted: 0, failed: 0 };
      const stale = await attachments.listUnattachedBefore(now() - ORPHAN_MAX_AGE_MS);
      for (const record of stale) {
        // Claim the row only if it is still unattached: a chat send may have attached it
        // after the listing.
        if (!(await attachments.markDeleted(record.id, { onlyIfUnattached: true }))) continue;
        if (await finishDelete(record)) result.deleted++;
        else result.failed++;
      }
      for (const record of await attachments.listDeleted()) {
        if (await finishDelete(record)) result.deleted++;
        else result.failed++;
      }
      return result;
    },
  };
}

export interface OrphanSweepOptions {
  timers?: Timers;
  intervalMs?: number;
  log?: (message: string) => void;
}

/**
 * Runs `sweepOrphans` every `intervalMs` (default 10 minutes). The next pass is scheduled
 * after the current one finishes, so passes never overlap. A failing pass is logged and
 * the schedule continues. `stop()` cancels the next pass.
 */
export function startOrphanSweep(
  service: Pick<AttachmentService, 'sweepOrphans'>,
  options: OrphanSweepOptions = {},
): { stop(): void } {
  const timers = options.timers ?? SYSTEM_TIMERS;
  const intervalMs = options.intervalMs ?? ORPHAN_SWEEP_INTERVAL_MS;
  const log = options.log ?? ((message: string) => console.error(message));
  let handle: TimerHandle | null = null;
  let stopped = false;

  const schedule = (): void => {
    if (stopped) return;
    handle = timers.setTimeout(() => {
      handle = null;
      service
        .sweepOrphans()
        .catch((error: unknown) => {
          log(`[hollowmere] attachment sweep failed: ${describeError(error)}`);
        })
        .finally(schedule);
    }, intervalMs);
  };
  schedule();
  return {
    stop() {
      stopped = true;
      handle?.clear();
      handle = null;
    },
  };
}

/** Error name and code only: driver messages can quote values. */
function describeError(error: unknown): string {
  if (!(error instanceof Error)) return 'unknown error';
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? `${error.name} (${code})` : error.name;
}
