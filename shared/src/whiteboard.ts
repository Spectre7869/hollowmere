/**
 * Pure Whiteboard rules shared by the Hollowmere_Client and the World_Server (Req 25).
 * This module has no Yjs dependency: it works on plain numbers taken from Yjs ids and
 * state vectors, so `shared` stays dependency-free.
 *
 * Ack coverage. Every local Whiteboard edit is one Yjs update made by one Yjs client id.
 * The client records, per pending update, its own Yjs `clientId` and the clock just past
 * the last struct the update adds (`clockEnd`). The client wraps every edit, erases
 * included, in a transaction that also writes one small marker item, so every local
 * update advances that client's clock (a delete-only update would not). A `wb:ack` (or
 * `wb:sync`) carries the World_Server's post-merge state vector: for each Yjs client id,
 * the next clock it has not integrated. The server only advances a client's entry once
 * every earlier struct of that client is integrated, so `stateVector[clientId] >= clockEnd`
 * means the server holds that update, and the ones before it.
 */
import { err, ok, type Result } from './result';
import { codePointLength } from './validation';

export const WHITEBOARD_TEXT_MIN_LENGTH = 1;
export const WHITEBOARD_TEXT_MAX_LENGTH = 500;
/** The length rule shown to the User when a text item is rejected (Req 25.7). */
export const WHITEBOARD_TEXT_RULE_MESSAGE = 'Text must be 1 to 500 characters.';

/**
 * Validates a Whiteboard text item (Req 25.7). The text is trimmed with
 * `String.prototype.trim`, and the trimmed length, counted in Unicode code points like
 * display names, must be 1 to 500. Returns the trimmed text.
 */
export function validateWhiteboardText(text: string): Result<string> {
  if (typeof text !== 'string') return err('text', WHITEBOARD_TEXT_RULE_MESSAGE);
  const trimmed = text.trim();
  const len = codePointLength(trimmed);
  if (len < WHITEBOARD_TEXT_MIN_LENGTH || len > WHITEBOARD_TEXT_MAX_LENGTH) {
    return err('text', WHITEBOARD_TEXT_RULE_MESSAGE);
  }
  return ok(trimmed);
}

/** A Yjs state vector as plain data: Yjs client id (decimal string) → next clock. */
export type WhiteboardStateVector = Readonly<Record<string, number>>;

/** One local update the client sent (or must send) and the server has not confirmed. */
export interface WhiteboardPendingUpdate {
  updateId: string;
  /** The local Yjs client id that made the update. */
  clientId: number;
  /** One past the highest clock of the update's own structs from `clientId`. */
  clockEnd: number;
}

/** True when `stateVector` shows the server has integrated `update`. */
export function updateCoveredBy(
  update: WhiteboardPendingUpdate,
  stateVector: WhiteboardStateVector,
): boolean {
  const clock = stateVector[String(update.clientId)];
  return typeof clock === 'number' && clock >= update.clockEnd;
}

/** The `updateId`s among `pending` that `stateVector` covers. */
export function ackedUpdateIds(
  pending: Iterable<WhiteboardPendingUpdate>,
  stateVector: WhiteboardStateVector,
): Set<string> {
  const out = new Set<string>();
  for (const update of pending) {
    if (updateCoveredBy(update, stateVector)) out.add(update.updateId);
  }
  return out;
}

/**
 * The not-syncing decision (Req 25.9–25.12): true iff some pending `updateId` is not
 * covered by the latest ack. `ackedByLatest` is `ackedUpdateIds(pending, latestAck)`.
 */
export function whiteboardNotSyncing(pending: Set<string>, ackedByLatest: Set<string>): boolean {
  for (const id of pending) {
    if (!ackedByLatest.has(id)) return true;
  }
  return false;
}
