/**
 * Server-authoritative movement rules (Req 8.1–8.3, 8.5, 8.8), shared so the
 * client's prediction applies the same checks as the World_Server.
 *
 * A step is valid when the target Tile is 4-directionally adjacent to the
 * current Tile, inside the Map bounds, and not a Collision_Tile. Accepted steps
 * are additionally rate limited to at most one per 200 ms per User.
 *
 * Rejections are returned as `Result` errors whose `field` is the
 * `MoveRejection` reason, so the server can choose between an immediate
 * correction (adjacency, bounds, collision) and a coalesced one (rate, Req 8.9).
 */
import type { CardinalDirection } from './input';
import { inBounds, isWalkable, type GameMap, type Tile } from './map';
import { err, ok, type Result } from './result';

/** Minimum time between two accepted steps of one User (Req 8.8). */
export const MIN_STEP_INTERVAL_MS = 200;

export type MoveRejection = 'adjacency' | 'bounds' | 'collision' | 'rate';

/** An accepted step: the new Tile and the direction the Avatar now faces (Req 8.5). */
export interface AcceptedMove {
  to: Tile;
  direction: CardinalDirection;
}

/** True when the Tiles differ by exactly 1 in column or row, but not both (Req 8.3). */
export function isAdjacent4(a: Tile, b: Tile): boolean {
  const dc = Math.abs(a.col - b.col);
  const dr = Math.abs(a.row - b.row);
  return (dc === 1 && dr === 0) || (dc === 0 && dr === 1);
}

/** Direction of a single 4-directional step from `from` to `to`, or null when not adjacent. */
export function stepDirection(from: Tile, to: Tile): CardinalDirection | null {
  if (!isAdjacent4(from, to)) return null;
  if (to.row < from.row) return 'north';
  if (to.row > from.row) return 'south';
  return to.col < from.col ? 'west' : 'east';
}

function reject<T>(reason: MoveRejection, message: string): Result<T> {
  return err<T>(reason, message);
}

/**
 * Validates one step against adjacency, bounds, and collision, in that order
 * (Req 8.1–8.3). Does not apply the rate limit; see `checkStepRate` and `requestMove`.
 */
export function validateMove(map: GameMap, current: Tile, target: Tile): Result<AcceptedMove> {
  const direction = stepDirection(current, target);
  if (direction === null) {
    return reject('adjacency', 'target Tile is not 4-directionally adjacent to the current Tile');
  }
  if (!inBounds(map, target)) return reject('bounds', 'target Tile is outside the Map bounds');
  if (!isWalkable(map, target)) return reject('collision', 'target Tile is a Collision_Tile');
  return ok({ to: { col: target.col, row: target.row }, direction });
}

/** Per-User rate limiter state: the time of the last accepted step, in ms. */
export interface StepRateState {
  lastAcceptedAt: number | null;
}

export const INITIAL_STEP_RATE: StepRateState = Object.freeze({ lastAcceptedAt: null });

/**
 * Pure step rate limiter over explicit timestamps (Req 8.8). Accepts a step at
 * `at` when no step was accepted yet or at least `minIntervalMs` have passed
 * since the last accepted one, returning the updated state. A clock that runs
 * backwards or a non-finite timestamp is treated as too fast.
 */
export function checkStepRate(
  state: StepRateState,
  at: number,
  minIntervalMs: number = MIN_STEP_INTERVAL_MS,
): Result<StepRateState> {
  if (!Number.isFinite(at)) return reject('rate', 'request timestamp is not a finite number');
  const last = state.lastAcceptedAt;
  if (last !== null && !(at - last >= minIntervalMs)) {
    return reject('rate', `steps must be at least ${minIntervalMs} ms apart`);
  }
  return ok({ lastAcceptedAt: at });
}

/**
 * Full server check for one movement request: geometry first, then the rate
 * limit. Only an accepted step advances the limiter, so rejected requests
 * never consume the User's step budget.
 */
export function requestMove(
  map: GameMap,
  current: Tile,
  target: Tile,
  rate: StepRateState,
  at: number,
  minIntervalMs: number = MIN_STEP_INTERVAL_MS,
): { result: Result<AcceptedMove>; rate: StepRateState } {
  const move = validateMove(map, current, target);
  if (!move.ok) return { result: move, rate };
  const next = checkStepRate(rate, at, minIntervalMs);
  if (!next.ok) return { result: next, rate };
  return { result: move, rate: next.value };
}
