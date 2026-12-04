/**
 * Pending-update bookkeeping and the not-syncing indicator for one open Whiteboard
 * (Req 25.8–25.12). Pure: no Yjs, no timers; every call takes the time explicitly and
 * returns the updates to send, so the rules are tested with plain numbers.
 *
 * - Every local update is pending until a server state vector (`wb:ack`, or the `wb:sync`
 *   reply to an open) covers it (`ackedUpdateIds`). Pending edits stay in the local doc,
 *   so they stay visible whatever happens to the connection.
 * - The indicator shows while the connection is down (Req 25.8). Once it has shown, it
 *   stays through the reconnect (Req 25.9, 25.11) and clears only on a confirmation after
 *   which `whiteboardNotSyncing(pending, ackedByLatest)` is false (Req 25.10).
 * - On reconnect every pending update is resent. While connected, an update sent 5 s ago
 *   with no covering confirmation is resent and the indicator shows (Req 25.12).
 * - An update unconfirmed for 2 s also shows the indicator, so a connection that stalls
 *   without closing is flagged within the same 2 s as a closed one (Req 25.8). In normal
 *   use an ack arrives within one round trip, so the indicator never flashes.
 */
import {
  ackedUpdateIds,
  whiteboardNotSyncing,
  type WhiteboardPendingUpdate,
  type WhiteboardStateVector,
} from '@hollowmere/shared';

/** Resend interval for unconfirmed updates (Req 25.12). */
export const WB_RESEND_MS = 5000;
/** How long an update may stay unconfirmed before the indicator shows (Req 25.8). */
export const WB_STALL_MS = 2000;

/** An update to send now. */
export interface Outgoing {
  updateId: string;
  update: Uint8Array;
}

interface Entry {
  pending: WhiteboardPendingUpdate;
  update: Uint8Array;
  /** When this update was last sent; null while it has not been sent since it was made or the connection dropped. */
  sentAt: number | null;
  /** When it was first sent on the current connection; null when unsent. */
  firstSentAt: number | null;
}

export class WhiteboardSyncState {
  private readonly entries = new Map<string, Entry>();
  private connected: boolean;
  /** True from a disconnect or stall until a confirmation covers every pending update. */
  private degraded = false;

  constructor(connected: boolean) {
    this.connected = connected;
  }

  /** True when the not-syncing indicator shows. */
  get notSyncing(): boolean {
    return !this.connected || this.degraded;
  }

  get isConnected(): boolean {
    return this.connected;
  }

  /** Pending `updateId`s, oldest first. */
  pendingIds(): string[] {
    return [...this.entries.keys()];
  }

  /** A local edit was made; returns it to send now when connected. */
  local(pending: WhiteboardPendingUpdate, update: Uint8Array, now: number): Outgoing[] {
    const entry: Entry = { pending, update, sentAt: null, firstSentAt: null };
    this.entries.set(pending.updateId, entry);
    if (!this.connected) return [];
    entry.sentAt = now;
    entry.firstSentAt = now;
    return [{ updateId: pending.updateId, update }];
  }

  /**
   * The SpaceRoom connection went down or came back. On reconnect every pending update
   * is returned to resend (Req 25.9); the indicator stays shown.
   */
  connection(connected: boolean, now: number): Outgoing[] {
    if (connected === this.connected) return [];
    this.connected = connected;
    if (!connected) {
      this.degraded = true;
      for (const entry of this.entries.values()) {
        entry.sentAt = null;
        entry.firstSentAt = null;
      }
      return [];
    }
    return this.sendAll(now);
  }

  /**
   * A server state vector arrived (`wb:ack`, or `wb:sync`). Covered updates stop being
   * pending; when every pending update was covered, the indicator clears (Req 25.10).
   */
  confirm(stateVector: WhiteboardStateVector): void {
    const pendingIds = new Set(this.entries.keys());
    const acked = ackedUpdateIds(
      [...this.entries.values()].map((e) => e.pending),
      stateVector,
    );
    const stillNotSyncing = whiteboardNotSyncing(pendingIds, acked);
    for (const id of acked) this.entries.delete(id);
    if (!stillNotSyncing && this.connected) this.degraded = false;
  }

  /**
   * The server refused an update; it is never retried. With nothing else pending, the
   * server has answered everything, so the indicator clears.
   */
  reject(updateId: string): boolean {
    const removed = this.entries.delete(updateId);
    if (removed && this.entries.size === 0 && this.connected) this.degraded = false;
    return removed;
  }

  /**
   * Runs the resend timer (Req 25.12) and the stall check; call it often (every 250 ms).
   * Returns the updates to resend.
   */
  tick(now: number): Outgoing[] {
    if (!this.connected) return [];
    const out: Outgoing[] = [];
    for (const entry of this.entries.values()) {
      if (entry.sentAt === null) {
        entry.sentAt = now;
        entry.firstSentAt = now;
        out.push({ updateId: entry.pending.updateId, update: entry.update });
        continue;
      }
      if (entry.firstSentAt !== null && now - entry.firstSentAt >= WB_STALL_MS) {
        this.degraded = true;
      }
      if (now - entry.sentAt >= WB_RESEND_MS) {
        entry.sentAt = now;
        this.degraded = true;
        out.push({ updateId: entry.pending.updateId, update: entry.update });
      }
    }
    return out;
  }

  private sendAll(now: number): Outgoing[] {
    const out: Outgoing[] = [];
    for (const entry of this.entries.values()) {
      entry.sentAt = now;
      entry.firstSentAt = now;
      out.push({ updateId: entry.pending.updateId, update: entry.update });
    }
    return out;
  }
}
