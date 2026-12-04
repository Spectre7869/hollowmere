/**
 * Storage interface for Everyone and Direct_Message history (Req 19.5, 19.8). Nearby
 * messages are never stored. The Chat_Service only talks to this interface, so it runs
 * the same against PostgreSQL (`PrismaChatStore`) and the in-memory store used in tests
 * and local runs (`MemoryChatStore`).
 */

/** Stored Channels. The database column holds 'everyone' or 'direct' (design.md, ChatMessage). */
export type StoredChatChannel = 'everyone' | 'dm';

export interface ChatRecord {
  id: string;
  spaceId: string;
  channel: StoredChatChannel;
  senderId: string;
  /** Recipient User id for a Direct_Message; '' for Everyone (Req 19.5). */
  recipientId: string;
  body: string;
  /** Epoch milliseconds. */
  createdAt: number;
}

/** The sender's name and look at the time of sending. */
export interface ChatSender {
  name: string;
  /** Serialized Avatar_Config JSON, or ''. */
  avatarConfig: string;
}

export interface ChatHistoryRecord extends ChatRecord {
  senderName: string;
  senderAvatarConfig: string;
}

export interface ChatStore {
  /** Stores one message. Rejects when the write fails; a rejected insert stores nothing. */
  insert(record: ChatRecord, sender: ChatSender): Promise<void>;
  /** The latest `limit` Everyone messages of a Space, in any order. */
  recentEveryone(spaceId: string, limit: number): Promise<ChatHistoryRecord[]>;
  /** The latest `limit` Direct_Messages between `a` and `b` (either direction), in any order. */
  recentDirect(spaceId: string, a: string, b: string, limit: number): Promise<ChatHistoryRecord[]>;
  /** One stored message, or null. Used by the Attachment read check (Req 54.5). */
  findById(id: string): Promise<ChatRecord | null>;
  /**
   * Removes one stored message; a missing id is not an error. Used to undo an insert whose
   * Attachments could not be attached (Req 54.7).
   */
  delete(id: string): Promise<void>;
}

/** A stored Avatar_Config (JSON column or string) as serialized JSON, or ''. */
export function serializeStoredLook(value: unknown): string {
  if (value === null || value === undefined) return '';
  return typeof value === 'string' ? value : JSON.stringify(value);
}

/** Newest first by createdAt, then id descending: the reverse of `sortByCreatedAt`. */
function newestFirst(a: ChatRecord, b: ChatRecord): number {
  if (a.createdAt !== b.createdAt) return b.createdAt - a.createdAt;
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}

export interface MemoryChatStoreOptions {
  /** Return true to make that insert reject without writing (failure injection). */
  failInsert?: (record: ChatRecord) => boolean;
  /** Return true to make history reads reject (failure injection). */
  failRead?: () => boolean;
}

/**
 * In-process `ChatStore`. It keeps the sender's name and look as they were when the
 * message was stored; `PrismaChatStore` reads the sender's current User record instead.
 */
export class MemoryChatStore implements ChatStore {
  private readonly records: ChatHistoryRecord[] = [];

  constructor(private readonly options: MemoryChatStoreOptions = {}) {}

  async insert(record: ChatRecord, sender: ChatSender): Promise<void> {
    if (this.options.failInsert?.(record)) throw new Error('injected chat insert failure');
    if (this.records.some((r) => r.id === record.id)) throw new Error('duplicate chat id');
    this.records.push({
      ...record,
      senderName: sender.name,
      senderAvatarConfig: sender.avatarConfig,
    });
  }

  async recentEveryone(spaceId: string, limit: number): Promise<ChatHistoryRecord[]> {
    return this.latest((r) => r.spaceId === spaceId && r.channel === 'everyone', limit);
  }

  async recentDirect(
    spaceId: string,
    a: string,
    b: string,
    limit: number,
  ): Promise<ChatHistoryRecord[]> {
    return this.latest(
      (r) =>
        r.spaceId === spaceId &&
        r.channel === 'dm' &&
        ((r.senderId === a && r.recipientId === b) || (r.senderId === b && r.recipientId === a)),
      limit,
    );
  }

  async findById(id: string): Promise<ChatRecord | null> {
    const found = this.records.find((r) => r.id === id);
    if (!found) return null;
    // Only the ChatRecord fields, like PrismaChatStore.
    return {
      id: found.id,
      spaceId: found.spaceId,
      channel: found.channel,
      senderId: found.senderId,
      recipientId: found.recipientId,
      body: found.body,
      createdAt: found.createdAt,
    };
  }

  async delete(id: string): Promise<void> {
    const index = this.records.findIndex((r) => r.id === id);
    if (index >= 0) this.records.splice(index, 1);
  }

  /** Every stored record (copies), for tests. */
  all(): ChatHistoryRecord[] {
    return this.records.map((r) => ({ ...r }));
  }

  private latest(match: (r: ChatHistoryRecord) => boolean, limit: number): ChatHistoryRecord[] {
    if (this.options.failRead?.()) throw new Error('injected chat read failure');
    return this.records
      .filter(match)
      .sort(newestFirst)
      .slice(0, limit)
      .map((r) => ({ ...r }));
  }
}
