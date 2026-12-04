/**
 * Local-Avatar prediction bookkeeping (Req 9.7, 9.8, 10.8). Pure: callers pass explicit
 * timestamps (ms).
 *
 * The Movement_Controller moves the local Avatar at once and reports each started step;
 * the step's target Tile is recorded here as *pending* and sent to the World_Server as a
 * movement request. Authoritative positions then arrive in two ways:
 *
 * - **Patches** of the local Presence. A patch whose Tile is unchanged carries no
 *   movement (only a Status or other field changed). A patch whose Tile is a pending
 *   Tile confirms that step and every pending step before it. Any other Tile means the
 *   server placed the Avatar somewhere the client did not predict: reconcile.
 * - **Corrections**, sent only after the server rejected a request: reconcile, which
 *   also cancels any click-to-move route. A correction for the Tile the client already
 *   stands on with nothing pending changes nothing (for example a second correction
 *   for a request that was in flight when the first one arrived).
 *
 * A pending step that no authoritative position answers within `PENDING_TIMEOUT_MS` is
 * treated as lost and also reconciles, so the Avatar never stays on a guessed Tile.
 * Every reconcile clears the pending steps.
 */
import type { CardinalDirection, PositionCorrection, Tile } from '@hollowmere/shared';

/** How long a predicted step may stay unanswered before the client falls back. */
export const PENDING_TIMEOUT_MS = 1000;

export interface PendingStep {
  tile: Tile;
  /** When the step was sent. */
  at: number;
}

export interface PredictionState {
  /** Latest authoritative Tile and facing, or null before the local Presence arrives. */
  authoritative: { tile: Tile; direction: CardinalDirection } | null;
  /** Highest Presence `seq` seen for the local User; -1 before any. */
  seq: number;
  /** Predicted step targets sent to the server and not yet confirmed, oldest first. */
  pending: readonly PendingStep[];
}

/** Where to snap the local Avatar, or null when its predicted Tile stands. */
export type Reconcile = { tile: Tile; direction: CardinalDirection } | null;

export interface PredictionResult {
  state: PredictionState;
  reconcile: Reconcile;
}

/** An authoritative local position, from a patch or a correction. */
export type AuthoritativePosition = PositionCorrection;

export const INITIAL_PREDICTION: PredictionState = { authoritative: null, seq: -1, pending: [] };

const sameTile = (a: Tile, b: Tile): boolean => a.col === b.col && a.row === b.row;
const copyTile = (t: Tile): Tile => ({ col: t.col, row: t.row });

/** Starts tracking from the local Presence the server placed (spawn or saved Tile). */
export function startPrediction(position: AuthoritativePosition): PredictionState {
  return {
    authoritative: { tile: copyTile(position), direction: position.direction },
    seq: position.seq,
    pending: [],
  };
}

/** Records a step the Movement_Controller started and the client sent as a request. */
export function predictStep(state: PredictionState, to: Tile, at: number): PredictionState {
  return { ...state, pending: [...state.pending, { tile: copyTile(to), at }] };
}

function settle(state: PredictionState, position: AuthoritativePosition): PredictionState {
  return {
    authoritative: { tile: copyTile(position), direction: position.direction },
    seq: Math.max(state.seq, position.seq),
    pending: state.pending,
  };
}

function reconcileTo(state: PredictionState, position: AuthoritativePosition): PredictionResult {
  const next = { ...settle(state, position), pending: [] };
  return { state: next, reconcile: { tile: copyTile(position), direction: position.direction } };
}

/** Handles a patch of the local Presence. */
export function onAuthoritativePatch(
  state: PredictionState,
  position: AuthoritativePosition,
): PredictionResult {
  if (state.authoritative === null) return { state: startPrediction(position), reconcile: null };
  if (position.seq < state.seq) return { state, reconcile: null };
  if (sameTile(position, state.authoritative.tile)) {
    // No accepted step since the last patch: only another field changed.
    return { state: settle(state, position), reconcile: null };
  }
  const confirmed = state.pending.findIndex((p) => sameTile(p.tile, position));
  if (confirmed >= 0) {
    const next = settle(state, position);
    return { state: { ...next, pending: state.pending.slice(confirmed + 1) }, reconcile: null };
  }
  return reconcileTo(state, position);
}

/** Handles a `correction` message, which the server sends after rejecting a request. */
export function onCorrection(
  state: PredictionState,
  correction: AuthoritativePosition,
): PredictionResult {
  if (state.authoritative === null) return { state, reconcile: null };
  if (correction.seq < state.seq) return { state, reconcile: null };
  if (state.pending.length === 0 && sameTile(correction, state.authoritative.tile)) {
    return { state: settle(state, correction), reconcile: null };
  }
  return reconcileTo(state, correction);
}

/** Falls back to the authoritative Tile when the oldest pending step went unanswered. */
export function checkPending(state: PredictionState, now: number): PredictionResult {
  const oldest = state.pending[0];
  const authoritative = state.authoritative;
  if (oldest === undefined || authoritative === null || now - oldest.at < PENDING_TIMEOUT_MS) {
    return { state, reconcile: null };
  }
  return {
    state: { ...state, pending: [] },
    reconcile: { tile: copyTile(authoritative.tile), direction: authoritative.direction },
  };
}
