/**
 * Rate-limit correction coalescing (Req 8.8, 8.9).
 *
 * When the World_Server rejects movement requests because they arrive faster
 * than one accepted step per 200 ms, it does not echo the authoritative
 * position once per rejected request. Instead it sends at most one combined
 * correction per `windowMs` (150 ms) window per User:
 *
 * - the first rate-limit rejection after a quiet window sends a correction at once;
 * - later rejections inside the same window only mark the state pending and
 *   record the latest authoritative Tile;
 * - a timer fired at `lastSentAt + windowMs` (a `tick`) sends one combined
 *   correction covering every rejection of that window.
 *
 * The reducer is pure: the server owns the clock and the timer and feeds it
 * explicit timestamps. A rejection with a timestamp before `lastSentAt` (a clock
 * that ran backwards) counts as inside the window, so it is never sent twice.
 */
import type { Tile } from './map';

/** Length of one correction window, in ms (Req 8.9). */
export const CORRECTION_WINDOW_MS = 150;

export interface CorrectionState {
  /** When the last correction was sent, or null when none was sent yet. */
  lastSentAt: number | null;
  /** True when at least one rejection is waiting for the next combined correction. */
  pending: boolean;
  /** The latest authoritative Tile seen in a rejection, or null before the first one. */
  latest: Tile | null;
}

export type CorrectionEvent =
  /** A movement request was rejected under the rate limit; `authoritative` is the Avatar's current Tile. */
  | { type: 'rejected'; at: number; authoritative: Tile }
  /** The per-User correction timer fired. */
  | { type: 'tick'; at: number };

export interface CorrectionStep {
  state: CorrectionState;
  /** The correction to send now, or null when nothing is sent. */
  send: Tile | null;
}

export const INITIAL_CORRECTION_STATE: CorrectionState = Object.freeze({
  lastSentAt: null,
  pending: false,
  latest: null,
});

function windowOpen(state: CorrectionState, at: number, windowMs: number): boolean {
  return state.lastSentAt === null || at - state.lastSentAt >= windowMs;
}

/** Applies one event to a User's correction state and says whether to send a correction now. */
export function coalesceCorrection(
  state: CorrectionState,
  event: CorrectionEvent,
  windowMs: number = CORRECTION_WINDOW_MS,
): CorrectionStep {
  if (event.type === 'rejected') {
    const latest = { col: event.authoritative.col, row: event.authoritative.row };
    if (windowOpen(state, event.at, windowMs)) {
      return { state: { lastSentAt: event.at, pending: false, latest }, send: { ...latest } };
    }
    return { state: { lastSentAt: state.lastSentAt, pending: true, latest }, send: null };
  }
  if (state.pending && state.latest !== null && windowOpen(state, event.at, windowMs)) {
    return {
      state: { lastSentAt: event.at, pending: false, latest: state.latest },
      send: { ...state.latest },
    };
  }
  return { state, send: null };
}

/**
 * When the server should fire the next `tick` for this state, or null when no
 * correction is pending. Never earlier than `lastSentAt + windowMs`.
 */
export function nextCorrectionAt(
  state: CorrectionState,
  windowMs: number = CORRECTION_WINDOW_MS,
): number | null {
  if (!state.pending || state.lastSentAt === null) return null;
  return state.lastSentAt + windowMs;
}
