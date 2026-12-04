/**
 * The World_Server side of the Chalkboard Whiteboard (Req 25), independent of Colyseus.
 * `SpaceRoom` creates one hub per Space room and forwards `wb:*` messages here.
 *
 * - One Yjs doc per Chalkboard id of the Space's Map, created on first open and kept in
 *   memory after the last viewer closes, for the lifetime of the room (Req 25.5). The
 *   requirement asks for "the lifetime of the World_Server process"; a SpaceRoom lives
 *   while anyone is in the Space, so a board is kept as long as the room is. Nothing is
 *   written to the database (P0).
 * - `open` adds the session as a viewer and answers `wb:sync` with the doc state the
 *   client is missing (diffed against the client's state vector when it sent a valid one)
 *   and the server's state vector (Req 25.1). Ids that are not Chalkboards of this Map are
 *   ignored, so no board's content ever reaches another board's viewer.
 * - `update` from a viewer: the update is size-checked (`WB_MAX_UPDATE_BYTES`, and the doc
 *   may not grow past `WB_MAX_DOC_BYTES`), fully decoded first so a malformed update is
 *   refused before it touches the doc, and every text item it adds must pass
 *   `validateWhiteboardText` (Req 25.7). An accepted update is applied, relayed to the
 *   other viewers of that Chalkboard only, and acked to the originator with the post-merge
 *   state vector (Req 25.2, 25.10). A refused update gets `wb:rejected` and changes nothing.
 *   `Y.applyUpdate` also runs in a try/catch, so a corrupt update never throws into the room.
 * - Resent updates are safe: Yjs ignores structs it already holds, and the ack's state
 *   vector still covers them.
 */
import {
  validateWhiteboardText,
  WB_ACK_MESSAGE,
  WB_MAX_DOC_BYTES,
  WB_MAX_UPDATE_BYTES,
  WB_REJECTED_MESSAGE,
  WB_SYNC_MESSAGE,
  WB_UPDATE_ID_MAX_LENGTH,
  WB_UPDATE_MESSAGE,
  type WbAck,
  type WbRejection,
  type WbRelayedUpdate,
  type WbSync,
} from '@hollowmere/shared';
import * as Y from 'yjs';

/** The Map key under which a text item's string is stored in its Y.Map (see the client). */
export const WB_TEXT_KEY = 'text';

export interface WhiteboardHubDeps {
  /** Ids of the Chalkboard MapObjects of this Space's Map. */
  chalkboardIds: Iterable<string>;
  /** Delivers one message to one session. */
  send: (sessionId: string, type: string, payload: unknown) => void;
  maxUpdateBytes?: number;
  maxDocBytes?: number;
  /** Error sink; receives no update content. */
  log?: (message: string) => void;
}

interface Board {
  doc: Y.Doc;
  viewers: Set<string>;
  /** Upper bound of the encoded doc size: last measured size plus bytes applied since. */
  approxBytes: number;
}

/** A binary payload: msgpack gives `Uint8Array` (a `Buffer` on Node). */
function asBytes(value: unknown): Uint8Array | null {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  return null;
}

function field(message: unknown, key: string): unknown {
  if (message === null || typeof message !== 'object') return undefined;
  return (message as Record<string, unknown>)[key];
}

/** The doc's state vector as plain data (`WhiteboardStateVector`). */
export function stateVectorOf(doc: Y.Doc): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [client, clock] of Y.decodeStateVector(Y.encodeStateVector(doc))) {
    out[String(client)] = clock;
  }
  return out;
}

/**
 * Checks a decoded update: every map value stored under `WB_TEXT_KEY` must be a valid
 * text item. Returns the failing field, or null when the update is acceptable.
 */
function checkTextItems(structs: ReadonlyArray<unknown>): 'text' | null {
  for (const struct of structs) {
    if (!(struct instanceof Y.Item) || struct.parentSub !== WB_TEXT_KEY) continue;
    const content = struct.content;
    if (content instanceof Y.ContentDeleted) continue;
    if (!(content instanceof Y.ContentAny)) return 'text';
    const values = content.getContent();
    for (const v of values) {
      if (typeof v !== 'string' || !validateWhiteboardText(v).ok) return 'text';
    }
  }
  return null;
}

export class WhiteboardHub {
  private readonly ids: ReadonlySet<string>;
  private readonly boards = new Map<string, Board>();
  private readonly maxUpdateBytes: number;
  private readonly maxDocBytes: number;
  private readonly log: (message: string) => void;

  constructor(private readonly deps: WhiteboardHubDeps) {
    this.ids = new Set(deps.chalkboardIds);
    this.maxUpdateBytes = deps.maxUpdateBytes ?? WB_MAX_UPDATE_BYTES;
    this.maxDocBytes = deps.maxDocBytes ?? WB_MAX_DOC_BYTES;
    this.log = deps.log ?? ((message) => console.error(message));
  }

  /** Handles `wb:open`. Unknown Chalkboard ids and malformed messages are ignored. */
  open(sessionId: string, message: unknown): void {
    const chalkboardId = this.chalkboardIdOf(message);
    if (chalkboardId === null) return;
    const board = this.boardOf(chalkboardId);
    board.viewers.add(sessionId);
    const sv = asBytes(field(message, 'stateVector'));
    let update: Uint8Array;
    try {
      update =
        sv === null ? Y.encodeStateAsUpdate(board.doc) : Y.encodeStateAsUpdate(board.doc, sv);
    } catch {
      // A malformed state vector: send the whole doc instead.
      update = Y.encodeStateAsUpdate(board.doc);
    }
    const sync: WbSync = { chalkboardId, update, stateVector: stateVectorOf(board.doc) };
    this.deps.send(sessionId, WB_SYNC_MESSAGE, sync);
  }

  /** Handles `wb:update` (Req 25.2, 25.10). */
  update(sessionId: string, message: unknown): void {
    const rawId = field(message, 'updateId');
    if (typeof rawId !== 'string' || rawId === '' || rawId.length > WB_UPDATE_ID_MAX_LENGTH) return;
    const updateId = rawId;
    const rawBoard = field(message, 'chalkboardId');
    const chalkboardIdText = typeof rawBoard === 'string' ? rawBoard : '';
    const reject = (f: string, text: string): void => {
      const rejection: WbRejection = {
        chalkboardId: chalkboardIdText,
        updateId,
        field: f,
        message: text,
      };
      this.deps.send(sessionId, WB_REJECTED_MESSAGE, rejection);
    };
    const chalkboardId = this.chalkboardIdOf(message);
    const board = chalkboardId === null ? undefined : this.boards.get(chalkboardId);
    if (chalkboardId === null || board === undefined || !board.viewers.has(sessionId)) {
      reject('chalkboardId', 'not viewing that Chalkboard');
      return;
    }
    const update = asBytes(field(message, 'update'));
    if (update === null || update.byteLength === 0) {
      reject('update', 'malformed update');
      return;
    }
    if (update.byteLength > this.maxUpdateBytes) {
      reject('size', 'update is too large');
      return;
    }
    let structs: ReadonlyArray<unknown>;
    try {
      structs = Y.decodeUpdate(update).structs;
    } catch {
      reject('update', 'malformed update');
      return;
    }
    if (checkTextItems(structs) !== null) {
      reject('text', 'invalid text item');
      return;
    }
    if (board.approxBytes + update.byteLength > this.maxDocBytes) {
      board.approxBytes = Y.encodeStateAsUpdate(board.doc).byteLength;
      if (board.approxBytes + update.byteLength > this.maxDocBytes) {
        reject('size', 'the Whiteboard is full');
        return;
      }
    }
    try {
      Y.applyUpdate(board.doc, update);
    } catch (error) {
      this.log(`whiteboard update failed: ${error instanceof Error ? error.name : 'error'}`);
      reject('update', 'malformed update');
      return;
    }
    board.approxBytes += update.byteLength;
    const relay: WbRelayedUpdate = { chalkboardId, update };
    for (const viewer of board.viewers) {
      if (viewer !== sessionId) this.deps.send(viewer, WB_UPDATE_MESSAGE, relay);
    }
    const ack: WbAck = { chalkboardId, updateId, stateVector: stateVectorOf(board.doc) };
    this.deps.send(sessionId, WB_ACK_MESSAGE, ack);
  }

  /** Handles `wb:close`: the session stops viewing; the doc stays (Req 25.5). */
  close(sessionId: string, message: unknown): void {
    const chalkboardId = this.chalkboardIdOf(message);
    if (chalkboardId === null) return;
    this.boards.get(chalkboardId)?.viewers.delete(sessionId);
  }

  /** The session left the room: it stops viewing every Chalkboard. */
  leave(sessionId: string): void {
    for (const board of this.boards.values()) board.viewers.delete(sessionId);
  }

  /** Sessions viewing `chalkboardId`. */
  viewersOf(chalkboardId: string): string[] {
    return [...(this.boards.get(chalkboardId)?.viewers ?? [])];
  }

  /** The Chalkboard's doc, or null when nobody opened it yet. */
  docOf(chalkboardId: string): Y.Doc | null {
    return this.boards.get(chalkboardId)?.doc ?? null;
  }

  /** Releases every doc; used when the room is disposed. */
  dispose(): void {
    for (const board of this.boards.values()) board.doc.destroy();
    this.boards.clear();
  }

  private chalkboardIdOf(message: unknown): string | null {
    const id = field(message, 'chalkboardId');
    return typeof id === 'string' && this.ids.has(id) ? id : null;
  }

  private boardOf(chalkboardId: string): Board {
    let board = this.boards.get(chalkboardId);
    if (board === undefined) {
      board = { doc: new Y.Doc(), viewers: new Set(), approxBytes: 0 };
      this.boards.set(chalkboardId, board);
    }
    return board;
  }
}
