/**
 * Follow (Req 22.8–22.11). Pure and independent of Phaser: the scene calls `updateFollow`
 * every frame with the Tiles and the time, and feeds the returned goal to the
 * Movement_Controller.
 *
 * Distance is the straight-line distance between the two Avatar centers in Tiles, the same
 * rule Locate uses: Euclidean over Tile coordinates, and 2 Tiles or less means close enough.
 * The goal is the walkable Tile within that distance of the target that has the shortest
 * Pathfinder route from the local Avatar.
 */
import { findPath, isWalkable, type GameMap, type Tile } from '@hollowmere/shared';
import { tileDistance } from './locate';

/** Follow holds in place at this distance, in Tiles, or closer (Req 22.9). */
export const FOLLOW_HOLD_TILES = 2;
/** A target move produces a new route within this long (Req 22.8). */
export const FOLLOW_REROUTE_MS = 200;
/** At most one route computation per this long, so a fast mover costs bounded work. */
export const FOLLOW_MIN_INTERVAL_MS = 100;

export type FollowStopReason = 'cancelled' | 'target-left' | 'private-area' | 'no-route';

export interface FollowState {
  readonly targetId: string;
  /** The target Tile the current route was computed for; null before the first route. */
  readonly computedFor: Tile | null;
  /** When a route was last computed (ms), or null before the first. */
  readonly computedAt: number | null;
  /** True while the controller is walking a route this Follow fed it. */
  readonly routed: boolean;
}

/** Starts Following `targetId`. */
export function startFollow(targetId: string): FollowState {
  return { targetId, computedFor: null, computedAt: null, routed: false };
}

export interface FollowInput {
  map: GameMap;
  /** The local Avatar's Tile (the Tile its current step ends on). */
  local: Tile;
  /** The followed User's Tile, or null when that User is no longer in the Space. */
  target: Tile | null;
  /** True while the followed User is inside a Private_Area. */
  targetInPrivateArea: boolean;
  /** True while the controller has a route or a step in progress. */
  moving: boolean;
  now: number;
  /** True when the User pressed a movement key, Escape, or Stop following. */
  cancel?: boolean;
}

export type FollowOutcome =
  /** Nothing to change. */
  | { type: 'unchanged'; state: FollowState }
  /** Close enough: keep Follow active and drop any route this Follow fed (Req 22.9). */
  | { type: 'hold'; state: FollowState }
  /** Walk this route; `goal` is its last Tile. A new route replaces the old one. */
  | { type: 'route'; state: FollowState; goal: Tile; route: Tile[] }
  /** End Follow and stop on the current Tile; `message` says why (empty when the User chose). */
  | { type: 'stopped'; reason: FollowStopReason; message: string };

/** The text for each stop reason; `name` is the followed User's name. */
export function followStopMessage(reason: FollowStopReason, name: string): string {
  switch (reason) {
    case 'cancelled':
      return 'Follow cancelled.';
    case 'target-left':
      return `Follow stopped: ${name} left the Space.`;
    case 'private-area':
      return `Follow stopped: ${name} entered a private room.`;
    case 'no-route':
      return `Follow stopped: there is no route to a Tile next to ${name}.`;
  }
}

/** Reasons the User did not cause and should be told about (Req 22.11). */
export function isFollowNoticeReason(reason: FollowStopReason): boolean {
  return reason !== 'cancelled';
}

/**
 * Chooses the walkable Tile within `FOLLOW_HOLD_TILES` of `target` with the shortest route
 * from `from`; ties go to the Tile nearer the target, then to the lower row and column.
 * Returns null when no such Tile can be reached.
 */
export function chooseFollowGoal(
  map: GameMap,
  from: Tile,
  target: Tile,
): { goal: Tile; route: Tile[] } | null {
  let best: { goal: Tile; route: Tile[]; dist: number } | null = null;
  const reach = Math.floor(FOLLOW_HOLD_TILES);
  for (let row = target.row - reach; row <= target.row + reach; row++) {
    for (let col = target.col - reach; col <= target.col + reach; col++) {
      const goal = { col, row };
      const dist = tileDistance(goal, target);
      if (dist > FOLLOW_HOLD_TILES || !isWalkable(map, goal)) continue;
      const route = findPath(map, from, goal);
      if (route === null) continue;
      if (
        best === null ||
        route.length < best.route.length ||
        (route.length === best.route.length && dist < best.dist)
      ) {
        best = { goal, route, dist };
      }
    }
  }
  return best === null ? null : { goal: best.goal, route: best.route };
}

const sameTile = (a: Tile, b: Tile): boolean => a.col === b.col && a.row === b.row;

/**
 * Advances Follow by one frame. Stop conditions are checked on every call, in order:
 * cancel, target left, target in a Private_Area, then (when more than 2 Tiles away) no
 * reachable goal. A route is computed on the first call, whenever the target's Tile
 * changed, and when the Avatar went idle while still far away (for example after a
 * reconcile), at most once per `FOLLOW_MIN_INTERVAL_MS`, so a target move produces a new
 * route within 200 ms.
 */
export function updateFollow(state: FollowState, input: FollowInput, name: string): FollowOutcome {
  const stop = (reason: FollowStopReason): FollowOutcome => ({
    type: 'stopped',
    reason,
    message: followStopMessage(reason, name),
  });
  if (input.cancel === true) return stop('cancelled');
  if (input.target === null) return stop('target-left');
  if (input.targetInPrivateArea) return stop('private-area');

  if (tileDistance(input.local, input.target) <= FOLLOW_HOLD_TILES) {
    return state.routed
      ? { type: 'hold', state: { ...state, routed: false } }
      : { type: 'unchanged', state };
  }

  const targetMoved = state.computedFor === null || !sameTile(state.computedFor, input.target);
  const stalled = state.routed && !input.moving;
  if (!targetMoved && !stalled) return { type: 'unchanged', state };
  if (state.computedAt !== null && input.now - state.computedAt < FOLLOW_MIN_INTERVAL_MS) {
    return { type: 'unchanged', state };
  }

  const choice = chooseFollowGoal(input.map, input.local, input.target);
  if (choice === null) return stop('no-route');
  return {
    type: 'route',
    goal: choice.goal,
    route: choice.route,
    state: {
      targetId: state.targetId,
      computedFor: { col: input.target.col, row: input.target.row },
      computedAt: input.now,
      routed: true,
    },
  };
}
