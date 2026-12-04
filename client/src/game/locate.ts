/**
 * Locate and the Ghost_Path (Req 22.4–22.7). Pure and independent of Phaser: the scene
 * calls `updateLocate` every frame with the two Tiles and the time, and draws the route.
 *
 * Distance (Req 22.6) is the straight-line distance between the two Avatar centers in
 * Tiles. Both Tiles are Avatar Tiles, so it is the Euclidean distance between the Tile
 * coordinates; 2 Tiles or less means the located User is close enough.
 */
import { findPath, type GameMap, type Tile } from '@hollowmere/shared';

/** The Ghost_Path disappears at this distance, in Tiles, or closer. */
export const LOCATE_ARRIVE_TILES = 2;
/** A move shows in the drawn path within this long (Req 22.5). */
export const LOCATE_RECOMPUTE_MS = 200;
/** At most one recompute per this long, so a fast mover costs one `findPath` per interval. */
export const LOCATE_MIN_INTERVAL_MS = 100;

export type LocateStopReason = 'arrived' | 'cancelled' | 'no-route' | 'target-left';

export interface LocateState {
  readonly targetId: string;
  /** The Tiles the current route was computed for; null before the first route. */
  readonly computedFor: { readonly local: Tile; readonly target: Tile } | null;
  /** When the route was last computed (ms), or null before the first. */
  readonly computedAt: number | null;
}

/** Starts Locating `targetId`. Starting again simply replaces the previous state. */
export function startLocate(targetId: string): LocateState {
  return { targetId, computedFor: null, computedAt: null };
}

export interface LocateInput {
  map: GameMap;
  /** The local Avatar's Tile. */
  local: Tile;
  /** The located User's Tile, or null when that User is no longer in the Space. */
  target: Tile | null;
  now: number;
  /** True when the User pressed Escape or the cancel Locate control this frame. */
  cancel?: boolean;
}

export type LocateOutcome =
  /** Nothing to redraw: the path on screen is still right. */
  | { type: 'unchanged'; state: LocateState }
  /** Draw this route (the Tiles after the local Tile, ending on the target's Tile). */
  | { type: 'route'; state: LocateState; route: Tile[] }
  /** Remove the Ghost_Path; `message` says why Locate stopped. */
  | { type: 'stopped'; reason: LocateStopReason; message: string };

/** The text for each stop reason; `name` is the located User's name. */
export function locateStopMessage(reason: LocateStopReason, name: string): string {
  switch (reason) {
    case 'arrived':
      return `You are next to ${name}.`;
    case 'cancelled':
      return 'Locate cancelled.';
    case 'no-route':
      return `Locate stopped: there is no route to ${name}.`;
    case 'target-left':
      return `Locate stopped: ${name} left the Space.`;
  }
}

/** Reasons the User did not cause and should be told about (Req 22.7). */
export function isLocateNoticeReason(reason: LocateStopReason): boolean {
  return reason === 'no-route' || reason === 'target-left';
}

/** Distance between two Avatar centers in Tiles. */
export function tileDistance(a: Tile, b: Tile): number {
  return Math.hypot(a.col - b.col, a.row - b.row);
}

const sameTile = (a: Tile, b: Tile): boolean => a.col === b.col && a.row === b.row;

/**
 * Advances Locate by one frame. Removal conditions are checked on every call, in order:
 * cancel, target left, within 2 Tiles. The route is computed on the first call (so the
 * path shows on the first frame, well inside 500 ms) and again whenever either Tile
 * changed, at most once per `LOCATE_MIN_INTERVAL_MS`, so a move is drawn within 200 ms.
 */
export function updateLocate(state: LocateState, input: LocateInput, name: string): LocateOutcome {
  const stop = (reason: LocateStopReason): LocateOutcome => ({
    type: 'stopped',
    reason,
    message: locateStopMessage(reason, name),
  });
  if (input.cancel === true) return stop('cancelled');
  if (input.target === null) return stop('target-left');
  if (tileDistance(input.local, input.target) <= LOCATE_ARRIVE_TILES) return stop('arrived');

  const last = state.computedFor;
  const changed =
    last === null || !sameTile(last.local, input.local) || !sameTile(last.target, input.target);
  if (!changed) return { type: 'unchanged', state };
  if (state.computedAt !== null && input.now - state.computedAt < LOCATE_MIN_INTERVAL_MS) {
    return { type: 'unchanged', state };
  }

  const route = findPath(input.map, input.local, input.target);
  if (route === null) return stop('no-route');
  return {
    type: 'route',
    route,
    state: {
      targetId: state.targetId,
      computedFor: { local: input.local, target: input.target },
      computedAt: input.now,
    },
  };
}
