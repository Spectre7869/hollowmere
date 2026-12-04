/**
 * Keyboard direction resolver (Req 9.1, 9.10).
 *
 * Pure, immutable held-key stack. The client feeds it key identifiers from
 * `KeyboardEvent.key` or `KeyboardEvent.code` (for example `ArrowUp`, `w`,
 * `W`, `KeyW`); it has no DOM dependency.
 */

/** A 4-directional movement direction. There are no diagonals. */
export type CardinalDirection = 'north' | 'south' | 'west' | 'east';

/** Canonical name of a physical movement key. */
export type MovementKey =
  'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight' | 'W' | 'A' | 'S' | 'D';

/** Movement keys still held, oldest press first, most recent press last. */
export type HeldKeys = readonly MovementKey[];

export const EMPTY_HELD_KEYS: HeldKeys = Object.freeze([]);

/** Direction mapped to each movement key (Req 9.1). */
export const KEY_DIRECTIONS: Readonly<Record<MovementKey, CardinalDirection>> = Object.freeze({
  ArrowUp: 'north',
  W: 'north',
  ArrowDown: 'south',
  S: 'south',
  ArrowLeft: 'west',
  A: 'west',
  ArrowRight: 'east',
  D: 'east',
});

const KEY_ALIASES: Readonly<Record<string, MovementKey>> = Object.freeze({
  ArrowUp: 'ArrowUp',
  ArrowDown: 'ArrowDown',
  ArrowLeft: 'ArrowLeft',
  ArrowRight: 'ArrowRight',
  // Legacy KeyboardEvent.key values from older browsers.
  Up: 'ArrowUp',
  Down: 'ArrowDown',
  Left: 'ArrowLeft',
  Right: 'ArrowRight',
  w: 'W',
  W: 'W',
  KeyW: 'W',
  a: 'A',
  A: 'A',
  KeyA: 'A',
  s: 'S',
  S: 'S',
  KeyS: 'S',
  d: 'D',
  D: 'D',
  KeyD: 'D',
});

/**
 * Normalizes a key identifier to its movement key, or `null` when the key is
 * not a movement key. `w`, `W`, and `KeyW` all map to `W`, so a key pressed
 * with Shift and released without it still matches.
 */
export function toMovementKey(key: string): MovementKey | null {
  return Object.prototype.hasOwnProperty.call(KEY_ALIASES, key) ? KEY_ALIASES[key]! : null;
}

/** Direction for a key identifier, or `null` when it is not a movement key. */
export function directionForKey(key: string): CardinalDirection | null {
  const movementKey = toMovementKey(key);
  return movementKey === null ? null : KEY_DIRECTIONS[movementKey];
}

/**
 * Records a key press. Non-movement keys and repeats of a key already held
 * (keyboard auto-repeat) return the same state unchanged.
 */
export function pressKey(held: HeldKeys, key: string): HeldKeys {
  const movementKey = toMovementKey(key);
  if (movementKey === null || held.includes(movementKey)) return held;
  return Object.freeze([...held, movementKey]);
}

/** Records a key release. Keys that are not held return the same state. */
export function releaseKey(held: HeldKeys, key: string): HeldKeys {
  const movementKey = toMovementKey(key);
  if (movementKey === null || !held.includes(movementKey)) return held;
  return Object.freeze(held.filter((k) => k !== movementKey));
}

/**
 * The movement direction: the direction of the most recently pressed key that
 * is still held (Req 9.10), or `null` when no movement key is held.
 */
export function resolveDirection(held: HeldKeys): CardinalDirection | null {
  const last = held[held.length - 1];
  return last === undefined ? null : KEY_DIRECTIONS[last];
}
