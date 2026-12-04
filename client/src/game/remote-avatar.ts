/**
 * Drawn motion of remote Avatars (Req 11.3, 11.4, 11.5, 11.8). Pure: callers pass
 * explicit timestamps and frame durations (ms), and positions are in Tile units.
 *
 * - A newly seen Avatar is drawn at its received Tile with no interpolation (Req 11.5).
 * - A received Tile at most 1 Tile from the last received one is queued as a waypoint;
 *   each frame the drawn position walks along the waypoints at the walking rate (one
 *   Tile per `STEP_MS`), faster when it falls behind, but never more than 1 Tile in one
 *   frame (Req 11.3).
 * - A received Tile more than 1 Tile away is a jump: the Avatar is placed there
 *   directly, without passing the Tiles in between (Req 11.8).
 * - The walk animation plays, facing the movement direction, while a new Tile was
 *   received within the last `REMOTE_IDLE_MS`; after that the Avatar idles facing the
 *   last movement direction (Req 11.4).
 */
import type { CardinalDirection, Tile } from '@hollowmere/shared';
import { STEP_MS, type AvatarAnimation } from './movement-controller';

/** With no position change for this long, a remote Avatar plays its idle animation. */
export const REMOTE_IDLE_MS = 200;
/** The furthest a remote Avatar's drawn position moves in one rendered frame, in Tiles. */
export const MAX_TILES_PER_FRAME = 1;

export interface RemotePosition {
  col: number;
  row: number;
  direction: CardinalDirection;
}

export interface RemoteAvatarState {
  /** Drawn position in Tile units; fractional while moving. */
  x: number;
  y: number;
  /** Received Tiles the drawn position has not reached yet, oldest first. */
  waypoints: readonly Tile[];
  /** The last received Tile. */
  received: Tile;
  facing: CardinalDirection;
  /** When the last new Tile was received; -Infinity when none since the Avatar appeared. */
  lastChangeAt: number;
  animation: AvatarAnimation;
}

/** A newly seen remote Avatar, drawn at its received Tile without interpolation. */
export function placeRemote(position: RemotePosition): RemoteAvatarState {
  return {
    x: position.col,
    y: position.row,
    waypoints: [],
    received: { col: position.col, row: position.row },
    facing: position.direction,
    lastChangeAt: Number.NEGATIVE_INFINITY,
    animation: 'idle',
  };
}

/** Takes in a received position for an Avatar that is already drawn. */
export function receiveRemote(
  state: RemoteAvatarState,
  position: RemotePosition,
  now: number,
): RemoteAvatarState {
  const tile = { col: position.col, row: position.row };
  const dc = tile.col - state.received.col;
  const dr = tile.row - state.received.row;
  if (dc === 0 && dr === 0) return { ...state, facing: position.direction };
  if (Math.hypot(dc, dr) > 1) {
    // A jump: place the Avatar directly, without interpolating through the Tiles between.
    return {
      ...state,
      x: tile.col,
      y: tile.row,
      waypoints: [],
      received: tile,
      facing: position.direction,
      lastChangeAt: now,
      animation: 'walk',
    };
  }
  return {
    ...state,
    waypoints: [...state.waypoints, tile],
    received: tile,
    facing: position.direction,
    lastChangeAt: now,
    animation: 'walk',
  };
}

/**
 * Advances the drawn position by one rendered frame that lasted `frameMs` and ended at
 * `now`. The drawn position moves along the waypoints by at most 1 Tile.
 */
export function interpolateRemote(
  state: RemoteAvatarState,
  now: number,
  frameMs: number,
): RemoteAvatarState {
  const waypoints = [...state.waypoints];
  // Catch up when several Tiles are queued, so remote Avatars do not lag further behind.
  const speed = Math.max(1, waypoints.length) / STEP_MS;
  let budget = Math.min(MAX_TILES_PER_FRAME, Math.max(0, frameMs) * speed);
  let { x, y } = state;
  while (budget > 0 && waypoints.length > 0) {
    const next = waypoints[0] as Tile;
    const dx = next.col - x;
    const dy = next.row - y;
    const distance = Math.hypot(dx, dy);
    if (distance <= budget) {
      x = next.col;
      y = next.row;
      budget -= distance;
      waypoints.shift();
      continue;
    }
    x += (dx / distance) * budget;
    y += (dy / distance) * budget;
    budget = 0;
  }
  const animation: AvatarAnimation = now - state.lastChangeAt < REMOTE_IDLE_MS ? 'walk' : 'idle';
  return { ...state, x, y, waypoints, animation };
}
