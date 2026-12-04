/**
 * Attachment metadata (Req 54.4, 54.8, 54.9, 56.5). The bytes live in the `BlobStore`
 * under `blobKey`; this store keeps who uploaded what, its size for the per-Space quota,
 * and the message it belongs to (`messageId` is null until the message is sent).
 * `PrismaAttachmentStore` runs against PostgreSQL and `MemoryAttachmentStore` against
 * process memory, with the same observable behavior.
 */
import { randomUUID } from 'node:crypto';
import { err, ok, type AttachmentInfo, type Result } from '@hollowmere/shared';
import type { PrismaClient } from './generated/prisma/client.js';

export interface AttachmentRecord {
  id: string;
  spaceId: string;
  uploaderId: string;
  /** The Chat_Message this Attachment belongs to, or null while unattached. */
  messageId: string | null;
  /** Sanitized display name. */
  name: string;
  /** Content type detected from the bytes. */
  contentType: string;
  /** Size in bytes. */
  size: number;
  blobKey: string;
  /** Epoch milliseconds. */
  createdAt: number;
}

export type NewAttachment = Omit<AttachmentRecord, 'id' | 'messageId' | 'createdAt'>;

/** Who is attaching: every id must be an unattached upload of this User in this Space (Req 54.7). */
export interface AttachOwner {
  spaceId: string;
  uploaderId: string;
}

export const ATTACH_REJECTED_MESSAGE =
  'Every attachment must be your own unattached upload in this Space';

/** Default page size for `listUnattachedBefore`, so one sweep pass stays bounded. */
export const DEFAULT_ORPHAN_LIST_LIMIT = 500;

/**
 * `uploaderId` of a row marked for deletion. Real User ids are UUIDs, so no sender ever
 * matches it: a marked row cannot be attached or downloaded, and `listDeleted` finds it
 * after a restart too. Marking reuses existing columns, so it needs no migration.
 */
export const DELETED_UPLOADER_ID = '';

export interface AttachmentStore {
  /** Stores the metadata of a new, unattached upload and returns the stored row. */
  create(input: NewAttachment): Promise<AttachmentRecord>;
  findById(id: string): Promise<AttachmentRecord | null>;
  /** Bytes of every Attachment row of the Space, attached or not, for the quota (Req 54.8). */
  totalBytes(spaceId: string): Promise<number>;
  /**
   * Sets `messageId` on every listed Attachment, all or none. Fails with field
   * `attachmentIds` when an id is repeated, missing, in another Space, uploaded by
   * someone else, or already attached; nothing changes then.
   */
  attach(
    ids: readonly string[],
    messageId: string,
    owner: AttachOwner,
  ): Promise<Result<AttachmentRecord[]>>;
  /**
   * Unattached rows created strictly before `cutoff` (epoch ms), oldest first (Req 54.9).
   * Rows marked for deletion are left to `listDeleted`.
   */
  listUnattachedBefore(cutoff: number, limit?: number): Promise<AttachmentRecord[]>;
  /** Every row attached to one of `messageIds`, oldest first. */
  listByMessages(messageIds: readonly string[]): Promise<AttachmentRecord[]>;
  /**
   * Detaches the row and marks it for deletion (see `DELETED_UPLOADER_ID`), so its blob
   * can be deleted next and a failed blob delete is retried by the sweep. With
   * `onlyIfUnattached`, a row that was attached meanwhile is left alone. True when the
   * row was marked.
   */
  markDeleted(id: string, options?: { onlyIfUnattached?: boolean }): Promise<boolean>;
  /** Rows marked for deletion whose blob delete has not finished, oldest first. */
  listDeleted(limit?: number): Promise<AttachmentRecord[]>;
  /** Removes one row. A missing id is not an error. */
  delete(id: string): Promise<void>;
}

function oldestFirst(a: AttachmentRecord, b: AttachmentRecord): number {
  return a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/** The fields of a row that clients see in `ChatDelivery.attachments` and upload replies. */
export function toAttachmentInfo(record: AttachmentRecord): AttachmentInfo {
  return {
    id: record.id,
    name: record.name,
    size: record.size,
    contentType: record.contentType,
  };
}

function attachRejected(): Result<AttachmentRecord[]> {
  return err('attachmentIds', ATTACH_REJECTED_MESSAGE);
}

function hasDuplicates(ids: readonly string[]): boolean {
  return new Set(ids).size !== ids.length;
}

export interface MemoryAttachmentStoreOptions {
  /** Clock for `createdAt`, in epoch ms. Defaults to `Date.now`. */
  now?: () => number;
}

/** In-process `AttachmentStore` for tests and the in-memory store mode. */
export class MemoryAttachmentStore implements AttachmentStore {
  private readonly rows = new Map<string, AttachmentRecord>();
  private readonly now: () => number;

  constructor(options: MemoryAttachmentStoreOptions = {}) {
    this.now = options.now ?? Date.now;
  }

  async create(input: NewAttachment): Promise<AttachmentRecord> {
    for (const row of this.rows.values()) {
      if (row.blobKey === input.blobKey) throw new Error('duplicate blob key');
    }
    const row: AttachmentRecord = {
      ...input,
      id: randomUUID(),
      messageId: null,
      createdAt: this.now(),
    };
    this.rows.set(row.id, row);
    return { ...row };
  }

  async findById(id: string): Promise<AttachmentRecord | null> {
    const row = this.rows.get(id);
    return row ? { ...row } : null;
  }

  async totalBytes(spaceId: string): Promise<number> {
    let total = 0;
    for (const row of this.rows.values()) if (row.spaceId === spaceId) total += row.size;
    return total;
  }

  async attach(
    ids: readonly string[],
    messageId: string,
    owner: AttachOwner,
  ): Promise<Result<AttachmentRecord[]>> {
    if (hasDuplicates(ids)) return attachRejected();
    const rows: AttachmentRecord[] = [];
    for (const id of ids) {
      const row = this.rows.get(id);
      if (
        !row ||
        row.spaceId !== owner.spaceId ||
        row.uploaderId !== owner.uploaderId ||
        row.messageId !== null
      ) {
        return attachRejected();
      }
      rows.push(row);
    }
    for (const row of rows) row.messageId = messageId;
    return ok(rows.map((row) => ({ ...row })));
  }

  async listUnattachedBefore(
    cutoff: number,
    limit = DEFAULT_ORPHAN_LIST_LIMIT,
  ): Promise<AttachmentRecord[]> {
    return [...this.rows.values()]
      .filter(
        (row) =>
          row.messageId === null &&
          row.uploaderId !== DELETED_UPLOADER_ID &&
          row.createdAt < cutoff,
      )
      .sort(oldestFirst)
      .slice(0, limit)
      .map((row) => ({ ...row }));
  }

  async listByMessages(messageIds: readonly string[]): Promise<AttachmentRecord[]> {
    const wanted = new Set(messageIds);
    return [...this.rows.values()]
      .filter((row) => row.messageId !== null && wanted.has(row.messageId))
      .sort(oldestFirst)
      .map((row) => ({ ...row }));
  }

  async markDeleted(id: string, options: { onlyIfUnattached?: boolean } = {}): Promise<boolean> {
    const row = this.rows.get(id);
    if (!row) return false;
    if (options.onlyIfUnattached && row.messageId !== null) return false;
    row.messageId = null;
    row.uploaderId = DELETED_UPLOADER_ID;
    return true;
  }

  async listDeleted(limit = DEFAULT_ORPHAN_LIST_LIMIT): Promise<AttachmentRecord[]> {
    return [...this.rows.values()]
      .filter((row) => row.uploaderId === DELETED_UPLOADER_ID)
      .sort(oldestFirst)
      .slice(0, limit)
      .map((row) => ({ ...row }));
  }

  async delete(id: string): Promise<void> {
    this.rows.delete(id);
  }
}

interface AttachmentRow {
  id: string;
  spaceId: string;
  uploaderId: string;
  messageId: string | null;
  name: string;
  contentType: string;
  size: number;
  blobKey: string;
  createdAt: Date;
}

function toRecord(row: AttachmentRow): AttachmentRecord {
  return { ...row, createdAt: row.createdAt.getTime() };
}

/** Thrown inside the attach transaction to roll it back; never escapes `attach`. */
class AttachRollback extends Error {}

/** `AttachmentStore` over the `Attachment` table. */
export class PrismaAttachmentStore implements AttachmentStore {
  constructor(private readonly db: PrismaClient) {}

  async create(input: NewAttachment): Promise<AttachmentRecord> {
    const row = await this.db.attachment.create({
      data: {
        spaceId: input.spaceId,
        uploaderId: input.uploaderId,
        name: input.name,
        contentType: input.contentType,
        size: input.size,
        blobKey: input.blobKey,
      },
    });
    return toRecord(row);
  }

  async findById(id: string): Promise<AttachmentRecord | null> {
    const row = await this.db.attachment.findUnique({ where: { id } });
    return row ? toRecord(row) : null;
  }

  async totalBytes(spaceId: string): Promise<number> {
    const result = await this.db.attachment.aggregate({
      where: { spaceId },
      _sum: { size: true },
    });
    return result._sum.size ?? 0;
  }

  async attach(
    ids: readonly string[],
    messageId: string,
    owner: AttachOwner,
  ): Promise<Result<AttachmentRecord[]>> {
    if (hasDuplicates(ids)) return attachRejected();
    if (ids.length === 0) return ok([]);
    try {
      const rows = await this.db.$transaction(async (tx) => {
        // The `messageId: null` condition makes a concurrent attach of the same id
        // update fewer rows, which rolls this transaction back.
        const updated = await tx.attachment.updateMany({
          where: {
            id: { in: [...ids] },
            spaceId: owner.spaceId,
            uploaderId: owner.uploaderId,
            messageId: null,
          },
          data: { messageId },
        });
        if (updated.count !== ids.length) throw new AttachRollback();
        return tx.attachment.findMany({ where: { id: { in: [...ids] } } });
      });
      const byId = new Map(rows.map((row) => [row.id, toRecord(row)]));
      return ok(ids.map((id) => byId.get(id)).filter((r): r is AttachmentRecord => !!r));
    } catch (error) {
      if (error instanceof AttachRollback) return attachRejected();
      throw error;
    }
  }

  async listUnattachedBefore(
    cutoff: number,
    limit = DEFAULT_ORPHAN_LIST_LIMIT,
  ): Promise<AttachmentRecord[]> {
    const rows = await this.db.attachment.findMany({
      where: {
        messageId: null,
        uploaderId: { not: DELETED_UPLOADER_ID },
        createdAt: { lt: new Date(cutoff) },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: limit,
    });
    return rows.map(toRecord);
  }

  async listByMessages(messageIds: readonly string[]): Promise<AttachmentRecord[]> {
    if (messageIds.length === 0) return [];
    const rows = await this.db.attachment.findMany({
      where: { messageId: { in: [...messageIds] } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map(toRecord);
  }

  async markDeleted(id: string, options: { onlyIfUnattached?: boolean } = {}): Promise<boolean> {
    const updated = await this.db.attachment.updateMany({
      where: options.onlyIfUnattached ? { id, messageId: null } : { id },
      data: { messageId: null, uploaderId: DELETED_UPLOADER_ID },
    });
    return updated.count === 1;
  }

  async listDeleted(limit = DEFAULT_ORPHAN_LIST_LIMIT): Promise<AttachmentRecord[]> {
    const rows = await this.db.attachment.findMany({
      where: { uploaderId: DELETED_UPLOADER_ID },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: limit,
    });
    return rows.map(toRecord);
  }

  async delete(id: string): Promise<void> {
    await this.db.attachment.deleteMany({ where: { id } });
  }
}
