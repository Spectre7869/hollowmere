import {
  WB_ACK_MESSAGE,
  WB_REJECTED_MESSAGE,
  WB_SYNC_MESSAGE,
  WB_UPDATE_MESSAGE,
  type WbAck,
  type WbRejection,
  type WbRelayedUpdate,
  type WbSync,
} from '@hollowmere/shared';
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { WhiteboardHub } from './whiteboard-hub';

interface Sent {
  to: string;
  type: string;
  payload: unknown;
}

function setup(options: { maxUpdateBytes?: number; maxDocBytes?: number } = {}) {
  const sent: Sent[] = [];
  const logs: string[] = [];
  const hub = new WhiteboardHub({
    chalkboardIds: ['board', 'other-board'],
    send: (to, type, payload) => sent.push({ to, type, payload }),
    log: (m) => logs.push(m),
    ...options,
  });
  const of = <T>(to: string, type: string): T[] =>
    sent.filter((s) => s.to === to && s.type === type).map((s) => s.payload as T);
  return { hub, sent, logs, of };
}

/** A client replica whose local edits are captured as updates. */
function replica() {
  const doc = new Y.Doc();
  const updates: Uint8Array[] = [];
  doc.on('update', (u: Uint8Array, origin: unknown) => {
    if (origin !== 'remote') updates.push(u);
  });
  const addText = (text: string): Uint8Array => {
    doc.transact(() => {
      const item = new Y.Map<unknown>();
      item.set('id', `t${updates.length}`);
      item.set('text', text);
      doc.getArray('texts').push([item]);
    });
    return updates[updates.length - 1]!;
  };
  const addStroke = (points: number[]): Uint8Array => {
    doc.transact(() => {
      const stroke = new Y.Map<unknown>();
      stroke.set('points', points);
      doc.getArray('strokes').push([stroke]);
    });
    return updates[updates.length - 1]!;
  };
  const strokeCount = (): number => doc.getArray('strokes').length;
  return { doc, addText, addStroke, strokeCount };
}

describe('WhiteboardHub', () => {
  it('answers wb:open with the current doc state of that Chalkboard only (Req 25.1)', () => {
    const { hub, of } = setup();
    const a = replica();
    hub.open('a', { chalkboardId: 'board' });
    hub.update('a', { chalkboardId: 'board', update: a.addStroke([1, 2, 3, 4]), updateId: 'u1' });

    hub.open('b', { chalkboardId: 'board' });
    const sync = of<WbSync>('b', WB_SYNC_MESSAGE)[0]!;
    const b = new Y.Doc();
    Y.applyUpdate(b, sync.update);
    expect(b.getArray('strokes').length).toBe(1);
    expect(sync.stateVector[String(a.doc.clientID)]).toBeGreaterThan(0);

    hub.open('c', { chalkboardId: 'other-board' });
    const other = new Y.Doc();
    Y.applyUpdate(other, of<WbSync>('c', WB_SYNC_MESSAGE)[0]!.update);
    expect(other.getArray('strokes').length).toBe(0);
  });

  it('sends only what the opener is missing when it gives a state vector', () => {
    const { hub, of } = setup();
    const a = replica();
    hub.open('a', { chalkboardId: 'board' });
    hub.update('a', { chalkboardId: 'board', update: a.addStroke([1, 2]), updateId: 'u1' });
    hub.open('a', { chalkboardId: 'board', stateVector: Y.encodeStateVector(a.doc) });
    const resync = of<WbSync>('a', WB_SYNC_MESSAGE)[1]!;
    const full = Y.encodeStateAsUpdate(hub.docOf('board')!);
    expect(resync.update.byteLength).toBeLessThan(full.byteLength);
  });

  it('relays an update to the other viewers only and acks the originator (Req 25.2, 25.10)', () => {
    const { hub, of, sent } = setup();
    const a = replica();
    hub.open('a', { chalkboardId: 'board' });
    hub.open('b', { chalkboardId: 'board' });
    hub.open('c', { chalkboardId: 'other-board' });
    sent.length = 0;
    const update = a.addStroke([5, 5, 9, 9]);
    hub.update('a', { chalkboardId: 'board', update, updateId: 'u1' });

    expect(of<WbRelayedUpdate>('b', WB_UPDATE_MESSAGE)).toEqual([
      { chalkboardId: 'board', update },
    ]);
    expect(of('a', WB_UPDATE_MESSAGE)).toEqual([]);
    expect(sent.filter((s) => s.to === 'c')).toEqual([]);
    const ack = of<WbAck>('a', WB_ACK_MESSAGE)[0]!;
    expect(ack.updateId).toBe('u1');
    expect(ack.stateVector).toEqual({
      [String(a.doc.clientID)]: Y.decodeStateVector(Y.encodeStateVector(a.doc)).get(a.doc.clientID),
    });
  });

  it('keeps the doc after the last viewer closes (Req 25.5)', () => {
    const { hub, of } = setup();
    const a = replica();
    hub.open('a', { chalkboardId: 'board' });
    hub.update('a', { chalkboardId: 'board', update: a.addStroke([1, 1]), updateId: 'u1' });
    const atClose = Y.encodeStateAsUpdate(hub.docOf('board')!);
    hub.close('a', { chalkboardId: 'board' });
    hub.leave('a');
    expect(hub.viewersOf('board')).toEqual([]);

    hub.open('z', { chalkboardId: 'board' });
    const reopened = new Y.Doc();
    Y.applyUpdate(reopened, of<WbSync>('z', WB_SYNC_MESSAGE)[0]!.update);
    const before = new Y.Doc();
    Y.applyUpdate(before, atClose);
    expect(reopened.getArray('strokes').toJSON()).toEqual(before.getArray('strokes').toJSON());
    expect(reopened.getArray('strokes').length).toBe(1);
  });

  it('ignores unknown Chalkboard ids and refuses updates from non-viewers', () => {
    const { hub, of, sent } = setup();
    hub.open('a', { chalkboardId: 'nope' });
    hub.open('a', null);
    expect(sent).toEqual([]);
    const a = replica();
    hub.update('a', { chalkboardId: 'nope', update: a.addStroke([1, 1]), updateId: 'u1' });
    hub.update('a', { chalkboardId: 'board', update: a.addStroke([2, 2]), updateId: 'u2' });
    expect(of<WbRejection>('a', WB_REJECTED_MESSAGE).map((r) => [r.updateId, r.field])).toEqual([
      ['u1', 'chalkboardId'],
      ['u2', 'chalkboardId'],
    ]);
    expect(hub.docOf('nope')).toBeNull();
    expect(hub.docOf('board')).toBeNull();
  });

  it('rejects oversized, corrupt, and invalid-text updates without changing the doc', () => {
    const { hub, of } = setup({ maxUpdateBytes: 1024 });
    const a = replica();
    hub.open('a', { chalkboardId: 'board' });
    hub.open('b', { chalkboardId: 'board' });
    const big = a.addStroke(Array.from({ length: 600 }, (_, i) => i * 1000));
    hub.update('a', { chalkboardId: 'board', update: big, updateId: 'big' });
    hub.update('a', {
      chalkboardId: 'board',
      update: new Uint8Array([255, 255, 255, 1, 2, 3]),
      updateId: 'corrupt',
    });
    hub.update('a', { chalkboardId: 'board', update: 'not binary', updateId: 'str' });

    const empty = replica();
    hub.update('a', { chalkboardId: 'board', update: empty.addText('   '), updateId: 'blank' });
    const long = replica();
    hub.update('a', {
      chalkboardId: 'board',
      update: long.addText('x'.repeat(501)),
      updateId: 'long',
    });

    expect(of<WbRejection>('a', WB_REJECTED_MESSAGE).map((r) => [r.updateId, r.field])).toEqual([
      ['big', 'size'],
      ['corrupt', 'update'],
      ['str', 'update'],
      ['blank', 'text'],
      ['long', 'text'],
    ]);
    expect(of('b', WB_UPDATE_MESSAGE)).toEqual([]);
    expect(of('a', WB_ACK_MESSAGE)).toEqual([]);
    const doc = hub.docOf('board')!;
    expect(doc.getArray('strokes').length).toBe(0);
    expect(doc.getArray('texts').length).toBe(0);

    // The room still works afterwards.
    const ok = replica();
    hub.update('a', { chalkboardId: 'board', update: ok.addText('boo'), updateId: 'ok' });
    expect(of<WbAck>('a', WB_ACK_MESSAGE).map((x) => x.updateId)).toEqual(['ok']);
    expect(doc.getArray('texts').length).toBe(1);
  });

  it('refuses an update that would grow the doc past the size cap', () => {
    const { hub, of } = setup({ maxDocBytes: 300 });
    const a = replica();
    hub.open('a', { chalkboardId: 'board' });
    hub.update('a', {
      chalkboardId: 'board',
      update: a.addStroke(Array(40).fill(7)),
      updateId: 'u1',
    });
    hub.update('a', {
      chalkboardId: 'board',
      update: a.addStroke(Array(150).fill(7)),
      updateId: 'u2',
    });
    expect(of<WbAck>('a', WB_ACK_MESSAGE).map((x) => x.updateId)).toEqual(['u1']);
    expect(of<WbRejection>('a', WB_REJECTED_MESSAGE).map((r) => r.field)).toEqual(['size']);
  });

  it('brings two concurrently editing clients to the same state (Req 25.3, 25.4)', () => {
    const { hub, sent } = setup();
    const a = replica();
    const b = replica();
    hub.open('a', { chalkboardId: 'board' });
    hub.open('b', { chalkboardId: 'board' });
    // Concurrent: both edit before seeing the other's change.
    const ua = a.addStroke([1, 1, 2, 2]);
    const ub = b.addStroke([8, 8, 9, 9]);
    const ub2 = b.addText('hello');
    hub.update('b', { chalkboardId: 'board', update: ub, updateId: 'b1' });
    hub.update('a', { chalkboardId: 'board', update: ua, updateId: 'a1' });
    hub.update('b', { chalkboardId: 'board', update: ub2, updateId: 'b2' });
    // A resend is harmless.
    hub.update('a', { chalkboardId: 'board', update: ua, updateId: 'a1' });
    for (const s of sent) {
      if (s.type !== WB_UPDATE_MESSAGE) continue;
      const target = s.to === 'a' ? a.doc : b.doc;
      Y.applyUpdate(target, (s.payload as WbRelayedUpdate).update, 'remote');
    }
    const server = hub.docOf('board')!;
    expect(a.strokeCount()).toBe(2);
    expect(a.doc.getArray('strokes').toJSON()).toEqual(b.doc.getArray('strokes').toJSON());
    expect(a.doc.getArray('texts').toJSON()).toEqual(b.doc.getArray('texts').toJSON());
    expect(server.getArray('strokes').toJSON()).toEqual(a.doc.getArray('strokes').toJSON());
  });
});
