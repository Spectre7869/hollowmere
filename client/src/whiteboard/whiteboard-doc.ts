/**
 * The thin Yjs layer of the Whiteboard: one `Y.Doc` replica per open Chalkboard.
 *
 * Doc layout (the World_Server checks text items by the `text` key, see whiteboard-hub.ts):
 * - `strokes`: `Y.Array` of `Y.Map { id, color, width, points }` (points is a flat number array)
 * - `texts`: `Y.Array` of `Y.Map { id, x, y, color, text }`
 * - `stamps`: `Y.Map` of Yjs client id → edit counter. Every local edit also bumps this
 *   client's stamp, so every local update adds a struct and advances this client's clock,
 *   erases included. That is what lets a server state vector confirm it (see `shared`
 *   whiteboard.ts).
 *
 * Each local edit is one transaction, so it becomes one Yjs update reported through
 * `onLocalUpdate` with its end clock.
 */
import {
  validateWhiteboardText,
  type Result,
  type WhiteboardPendingUpdate,
} from '@hollowmere/shared';
import * as Y from 'yjs';
import {
  readStroke,
  readTextItem,
  strokeHit,
  toBoardPoint,
  type BoardSnapshot,
  type PenColor,
  type Stroke,
  type TextItem,
} from './whiteboard-model';

/** Transaction origin of edits made on this screen. */
const LOCAL = Symbol('whiteboard-local');

/** A local update and what a server state vector must reach to cover it. */
export interface LocalUpdate {
  update: Uint8Array;
  coverage: Omit<WhiteboardPendingUpdate, 'updateId'>;
}

let idCounter = 0;
function newItemId(clientId: number): string {
  idCounter += 1;
  return `${clientId.toString(36)}-${Date.now().toString(36)}-${idCounter.toString(36)}`;
}

export class WhiteboardDoc {
  readonly doc: Y.Doc;
  private readonly strokes: Y.Array<Y.Map<unknown>>;
  private readonly texts: Y.Array<Y.Map<unknown>>;
  private readonly stamps: Y.Map<number>;
  private stamp = 0;

  constructor(doc: Y.Doc = new Y.Doc()) {
    this.doc = doc;
    this.strokes = doc.getArray('strokes');
    this.texts = doc.getArray('texts');
    this.stamps = doc.getMap('stamps');
  }

  get clientId(): number {
    return this.doc.clientID;
  }

  /** Calls `listener` with every local update; returns an unsubscribe. */
  onLocalUpdate(listener: (local: LocalUpdate) => void): () => void {
    const handler = (update: Uint8Array, origin: unknown): void => {
      if (origin !== LOCAL) return;
      const clockEnd = Y.decodeStateVector(Y.encodeStateVectorFromUpdate(update)).get(
        this.clientId,
      );
      listener({ update, coverage: { clientId: this.clientId, clockEnd: clockEnd ?? 0 } });
    };
    this.doc.on('update', handler);
    return () => this.doc.off('update', handler);
  }

  /** Calls `listener` after every change, local or remote; returns an unsubscribe. */
  onChange(listener: () => void): () => void {
    const handler = (): void => listener();
    this.doc.on('update', handler);
    return () => this.doc.off('update', handler);
  }

  /** Applies a server update. Returns false when it is malformed (the doc is unchanged). */
  applyRemote(update: Uint8Array): boolean {
    try {
      Y.applyUpdate(this.doc, update, 'remote');
      return true;
    } catch {
      return false;
    }
  }

  stateVector(): Uint8Array {
    return Y.encodeStateVector(this.doc);
  }

  /** Adds a finished freehand stroke (at least one point). */
  addStroke(color: PenColor, width: number, points: readonly number[]): void {
    if (points.length < 2) return;
    this.edit(() => {
      const stroke = new Y.Map<unknown>();
      stroke.set('id', newItemId(this.clientId));
      stroke.set('color', color);
      stroke.set('width', width);
      stroke.set('points', [...points]);
      this.strokes.push([stroke]);
    });
  }

  /** Removes every stroke the eraser at (x, y) touches; returns how many were removed. */
  eraseAt(x: number, y: number, radius: number): number {
    const hits: number[] = [];
    this.strokes.forEach((map, index) => {
      const stroke = readStroke(strokeFields(map));
      if (stroke !== null && strokeHit(stroke, x, y, radius)) hits.push(index);
    });
    if (hits.length === 0) return 0;
    this.edit(() => {
      // Back to front so earlier indexes stay valid.
      for (const index of hits.reverse()) this.strokes.delete(index, 1);
    });
    return hits.length;
  }

  /** Adds a text item after `validateWhiteboardText`; a rejected text changes nothing (Req 25.7). */
  addText(x: number, y: number, color: PenColor, text: string): Result<string> {
    const valid = validateWhiteboardText(text);
    if (!valid.ok) return valid;
    const [bx, by] = toBoardPoint(x, y);
    this.edit(() => {
      const item = new Y.Map<unknown>();
      item.set('id', newItemId(this.clientId));
      item.set('x', bx);
      item.set('y', by);
      item.set('color', color);
      item.set('text', valid.value);
      this.texts.push([item]);
    });
    return valid;
  }

  /** The drawing as plain data; malformed remote items are skipped. */
  snapshot(): BoardSnapshot {
    const strokes: Stroke[] = [];
    this.strokes.forEach((map) => {
      const stroke = readStroke(strokeFields(map));
      if (stroke !== null) strokes.push(stroke);
    });
    const texts: TextItem[] = [];
    this.texts.forEach((map) => {
      if (!(map instanceof Y.Map)) return;
      const item = readTextItem({
        id: map.get('id'),
        x: map.get('x'),
        y: map.get('y'),
        color: map.get('color'),
        text: map.get('text'),
      });
      if (item !== null) texts.push(item);
    });
    return { strokes, texts };
  }

  destroy(): void {
    this.doc.destroy();
  }

  private edit(change: () => void): void {
    this.doc.transact(() => {
      change();
      this.stamp += 1;
      this.stamps.set(String(this.clientId), this.stamp);
    }, LOCAL);
  }
}

function strokeFields(map: unknown): {
  id: unknown;
  color: unknown;
  width: unknown;
  points: unknown;
} {
  if (!(map instanceof Y.Map)) return { id: null, color: null, width: null, points: null };
  return {
    id: map.get('id'),
    color: map.get('color'),
    width: map.get('width'),
    points: map.get('points'),
  };
}
