import { describe, expect, it } from 'vitest';
import { WB_RESEND_MS, WB_STALL_MS, WhiteboardSyncState } from './whiteboard-sync';

const bytes = (n: number): Uint8Array => new Uint8Array([n]);
const pending = (updateId: string, clockEnd: number) => ({ updateId, clientId: 7, clockEnd });
const ids = (out: { updateId: string }[]): string[] => out.map((o) => o.updateId);

describe('WhiteboardSyncState', () => {
  it('sends local edits while connected and never shows the indicator on a prompt ack', () => {
    const s = new WhiteboardSyncState(true);
    expect(ids(s.local(pending('a', 2), bytes(1), 0))).toEqual(['a']);
    expect(s.notSyncing).toBe(false);
    s.confirm({ '7': 2 });
    expect(s.pendingIds()).toEqual([]);
    expect(s.notSyncing).toBe(false);
  });

  it('shows the indicator on disconnect and keeps unsent edits pending (Req 25.8)', () => {
    const s = new WhiteboardSyncState(true);
    s.local(pending('a', 2), bytes(1), 0);
    s.connection(false, 100);
    expect(s.notSyncing).toBe(true);
    expect(s.local(pending('b', 4), bytes(2), 200)).toEqual([]);
    expect(s.tick(6000)).toEqual([]);
    expect(s.pendingIds()).toEqual(['a', 'b']);
  });

  it('resends every pending edit on reconnect and keeps the indicator until covered (Req 25.9–25.11)', () => {
    const s = new WhiteboardSyncState(true);
    s.local(pending('a', 2), bytes(1), 0);
    s.connection(false, 100);
    s.local(pending('b', 4), bytes(2), 200);
    expect(ids(s.connection(true, 1000))).toEqual(['a', 'b']);
    expect(s.notSyncing).toBe(true);
    // An ack covering only `a` keeps the indicator.
    s.confirm({ '7': 3 });
    expect(s.pendingIds()).toEqual(['b']);
    expect(s.notSyncing).toBe(true);
    // An ack for another client covers nothing.
    s.confirm({ '8': 99 });
    expect(s.notSyncing).toBe(true);
    s.confirm({ '7': 4 });
    expect(s.pendingIds()).toEqual([]);
    expect(s.notSyncing).toBe(false);
  });

  it('clears after a reconnect with nothing pending once the server answers', () => {
    const s = new WhiteboardSyncState(true);
    s.connection(false, 0);
    s.connection(true, 500);
    expect(s.notSyncing).toBe(true);
    s.confirm({});
    expect(s.notSyncing).toBe(false);
  });

  it('resends unconfirmed edits every 5 s and shows the indicator (Req 25.12)', () => {
    const s = new WhiteboardSyncState(true);
    s.local(pending('a', 2), bytes(1), 0);
    expect(s.tick(WB_STALL_MS - 1)).toEqual([]);
    expect(s.notSyncing).toBe(false);
    expect(s.tick(WB_STALL_MS)).toEqual([]);
    expect(s.notSyncing).toBe(true);
    expect(s.tick(WB_RESEND_MS - 1)).toEqual([]);
    expect(ids(s.tick(WB_RESEND_MS))).toEqual(['a']);
    expect(s.tick(WB_RESEND_MS * 2 - 1)).toEqual([]);
    expect(ids(s.tick(WB_RESEND_MS * 2))).toEqual(['a']);
    s.confirm({ '7': 2 });
    expect(s.notSyncing).toBe(false);
    expect(s.tick(WB_RESEND_MS * 4)).toEqual([]);
  });

  it('drops a refused edit without retrying it', () => {
    const s = new WhiteboardSyncState(true);
    s.local(pending('a', 2), bytes(1), 0);
    s.tick(WB_STALL_MS);
    expect(s.reject('a')).toBe(true);
    expect(s.reject('a')).toBe(false);
    expect(s.notSyncing).toBe(false);
    expect(s.tick(WB_RESEND_MS * 2)).toEqual([]);
  });

  it('starts disconnected when the board opens while the connection is down', () => {
    const s = new WhiteboardSyncState(false);
    expect(s.notSyncing).toBe(true);
    expect(s.local(pending('a', 1), bytes(1), 0)).toEqual([]);
    expect(ids(s.connection(true, 10))).toEqual(['a']);
  });
});
