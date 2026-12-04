import {
  WB_ACK_MESSAGE,
  WB_OPEN_MESSAGE,
  WB_SYNC_MESSAGE,
  WB_UPDATE_MESSAGE,
  type WbOpenRequest,
  type WbUpdateRequest,
} from '@hollowmere/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { createEventBus, type ClientEvents, type EventBus } from '../bus';
import { WB_CHANGE_REFUSED_MESSAGE, WhiteboardClient } from './whiteboard-client';
import { WB_RESEND_MS } from './whiteboard-sync';

function stateVectorObject(doc: Y.Doc): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [client, clock] of Y.decodeStateVector(Y.encodeStateVector(doc))) {
    out[String(client)] = clock;
  }
  return out;
}

/**
 * A stand-in for the World_Server's side of one Chalkboard, reached over the bus the way
 * the SpaceConnection routes it. `online` false drops every message both ways; `acking`
 * false applies updates but holds back acks.
 */
function server(bus: EventBus<ClientEvents>) {
  const doc = new Y.Doc();
  const state = { online: true, acking: true, received: [] as string[], opens: 0 };
  const reply = (type: string, payload: unknown): void => {
    if (state.online) bus.emit('wb:message', { type, payload });
  };
  bus.on('wb:send', ({ type, payload }) => {
    if (!state.online) return;
    if (type === WB_OPEN_MESSAGE) {
      state.opens += 1;
      const open = payload as WbOpenRequest;
      const update = open.stateVector
        ? Y.encodeStateAsUpdate(doc, open.stateVector)
        : Y.encodeStateAsUpdate(doc);
      reply(WB_SYNC_MESSAGE, {
        chalkboardId: open.chalkboardId,
        update,
        stateVector: stateVectorObject(doc),
      });
    }
    if (type === WB_UPDATE_MESSAGE) {
      const u = payload as WbUpdateRequest;
      state.received.push(u.updateId);
      Y.applyUpdate(doc, u.update);
      if (state.acking) {
        reply(WB_ACK_MESSAGE, {
          chalkboardId: u.chalkboardId,
          updateId: u.updateId,
          stateVector: stateVectorObject(doc),
        });
      }
    }
  });
  return { doc, state };
}

describe('WhiteboardClient', () => {
  let bus: EventBus<ClientEvents>;
  let ids: number;
  beforeEach(() => {
    vi.useFakeTimers();
    bus = createEventBus<ClientEvents>();
    ids = 0;
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const start = (connected = true): WhiteboardClient => {
    const client = new WhiteboardClient({
      chalkboardId: 'board',
      bus,
      connected,
      newUpdateId: () => `u${++ids}`,
    });
    client.start();
    return client;
  };

  it('loads the shared drawing on open and ignores other Chalkboards (Req 25.1)', () => {
    const srv = server(bus);
    srv.doc.getArray('texts').push([new Y.Map()]);
    const client = start();
    expect(srv.state.opens).toBe(1);
    // The seeded item has no fields, so it is skipped as malformed, but it did arrive.
    expect(client.board.doc.getArray('texts').length).toBe(1);
    bus.emit('wb:message', {
      type: WB_UPDATE_MESSAGE,
      payload: { chalkboardId: 'other', update: Y.encodeStateAsUpdate(new Y.Doc()) },
    });
    expect(client.getView().notSyncing).toBe(false);
    client.stop();
  });

  it('confirms strokes, erases, and texts through the ack state vector', () => {
    const srv = server(bus);
    const client = start();
    client.board.addStroke('void-black', 4, [10, 10, 50, 50]);
    expect(client.board.eraseAt(30, 30, 4)).toBe(1);
    expect(client.board.addText(5, 5, 'wax-red', 'boo').ok).toBe(true);
    expect(srv.state.received).toEqual(['u1', 'u2', 'u3']);
    expect(client.pendingIds()).toEqual([]);
    expect(srv.doc.getArray('strokes').length).toBe(0);
    expect(srv.doc.getArray('texts').length).toBe(1);
    expect(client.getView().notSyncing).toBe(false);
    client.stop();
  });

  it('rejects an invalid text item without touching the shared state (Req 25.7)', () => {
    const srv = server(bus);
    const client = start();
    expect(client.board.addText(0, 0, 'void-black', '   ').ok).toBe(false);
    expect(client.board.addText(0, 0, 'void-black', 'x'.repeat(501)).ok).toBe(false);
    expect(srv.state.received).toEqual([]);
    expect(client.board.snapshot().texts).toEqual([]);
    client.stop();
  });

  it('shows not-syncing on disconnect, resends on reconnect, and clears on the covering ack (Req 25.8–25.11)', () => {
    const srv = server(bus);
    const client = start();
    bus.emit('net:connection', { state: 'reconnecting' });
    srv.state.online = false;
    expect(client.getView().notSyncing).toBe(true);

    client.board.addStroke('dusk-blue', 4, [1, 1, 2, 2]);
    client.board.addStroke('leaf', 4, [3, 3, 4, 4]);
    vi.advanceTimersByTime(WB_RESEND_MS * 2);
    // Unsent edits stay on this screen.
    expect(client.board.snapshot().strokes).toHaveLength(2);
    expect(client.pendingIds()).toEqual(['u1', 'u2']);

    // Reconnect: the acks are held back, so the indicator stays.
    srv.state.online = true;
    srv.state.acking = false;
    bus.emit('net:connection', { state: 'connected' });
    expect(srv.state.opens).toBe(2);
    expect(srv.state.received).toEqual(['u1', 'u2']);
    expect(client.getView().notSyncing).toBe(true);
    expect(client.pendingIds()).toEqual(['u1', 'u2']);

    // No ack within 5 s: both are resent; the next covering ack clears the indicator.
    srv.state.acking = true;
    const listener = vi.fn();
    client.subscribe(listener);
    vi.advanceTimersByTime(WB_RESEND_MS);
    expect(srv.state.received).toEqual(['u1', 'u2', 'u1', 'u2']);
    expect(client.pendingIds()).toEqual([]);
    expect(client.getView().notSyncing).toBe(false);
    expect(listener).toHaveBeenCalled();
    expect(srv.doc.getArray('strokes').length).toBe(2);
    client.stop();
  });

  it('counts edits the server already holds as confirmed by the reopen sync', () => {
    const srv = server(bus);
    const client = start();
    srv.state.acking = false;
    client.board.addStroke('void-black', 4, [1, 1]);
    // The server merged it, but the ack was lost with the connection.
    bus.emit('net:connection', { state: 'reconnecting' });
    srv.state.acking = true;
    bus.emit('net:connection', { state: 'connected' });
    expect(client.pendingIds()).toEqual([]);
    expect(client.getView().notSyncing).toBe(false);
    client.stop();
  });

  it('drops a refused update and shows a notice', () => {
    server(bus);
    const client = start();
    bus.emit('net:connection', { state: 'reconnecting' });
    client.board.addStroke('void-black', 4, [1, 1]);
    bus.emit('wb:message', {
      type: 'wb:rejected',
      payload: { chalkboardId: 'board', updateId: 'u1', field: 'size', message: 'too large' },
    });
    expect(client.pendingIds()).toEqual([]);
    expect(client.getView().notice).toBe(WB_CHANGE_REFUSED_MESSAGE);
    client.stop();
  });

  it('sends wb:close on stop and stops its timer', () => {
    server(bus);
    const sent: string[] = [];
    bus.on('wb:send', ({ type }) => sent.push(type));
    const client = start();
    client.stop();
    expect(sent).toEqual(['wb:open', 'wb:close']);
    expect(vi.getTimerCount()).toBe(0);
  });
});
