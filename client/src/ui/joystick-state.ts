/**
 * Pure model of the on-screen Joystick (Req 57.3, 57.4). A drag from the Joystick's center
 * holds the one arrow key nearest the drag direction, since movement has no diagonals
 * (Req 9.1). Inside the dead zone no key is held. The driver turns key changes into
 * press and release calls, so the Movement_Controller sees what a keyboard would send.
 */
import type { JoystickKey } from '../bus';

/** No key is held while the drag is shorter than this share of the radius (Req 57.3). */
export const JOYSTICK_DEAD_ZONE = 0.25;

/**
 * The arrow key for a drag of (`dx`, `dy`) CSS pixels from the center (y grows downward),
 * or null inside the dead zone or for a radius that is not positive. On an exact diagonal
 * the horizontal key wins, so the answer is always one key.
 */
export function joystickKey(dx: number, dy: number, radius: number): JoystickKey | null {
  if (!(radius > 0) || !Number.isFinite(dx) || !Number.isFinite(dy)) return null;
  if (Math.hypot(dx, dy) < radius * JOYSTICK_DEAD_ZONE) return null;
  if (Math.abs(dx) >= Math.abs(dy)) return dx < 0 ? 'ArrowLeft' : 'ArrowRight';
  return dy < 0 ? 'ArrowUp' : 'ArrowDown';
}

/** The knob's offset: the drag, clamped to the radius so the knob stays on the base. */
export function knobOffset(dx: number, dy: number, radius: number): { x: number; y: number } {
  if (!(radius > 0) || !Number.isFinite(dx) || !Number.isFinite(dy)) return { x: 0, y: 0 };
  const length = Math.hypot(dx, dy);
  if (length <= radius) return { x: dx, y: dy };
  const scale = radius / length;
  return { x: dx * scale, y: dy * scale };
}

/**
 * The floating Joystick's top-left corner for a touch at (`x`, `y`) (Req 62.1): the base is
 * centered under the finger.
 */
export function floatingBase(x: number, y: number, sizePx: number): { left: number; top: number } {
  return { left: Math.round(x - sizePx / 2), top: Math.round(y - sizePx / 2) };
}

/** Called with each key the Joystick presses (`true`) or releases (`false`). */
export type JoystickEmit = (key: JoystickKey, pressed: boolean) => void;

/**
 * Tracks the one held key and emits only changes: a new direction releases the old key
 * before it presses the new one, and `release` lets go of whatever is held (Req 57.4).
 */
export class JoystickDriver {
  private held: JoystickKey | null = null;

  constructor(private readonly emit: JoystickEmit) {}

  /** The key held now, or null. */
  get heldKey(): JoystickKey | null {
    return this.held;
  }

  /** The drag moved to (`dx`, `dy`) from the center. */
  move(dx: number, dy: number, radius: number): void {
    this.hold(joystickKey(dx, dy, radius));
  }

  /** The drag ended, was cancelled, or the Joystick went away. */
  release(): void {
    this.hold(null);
  }

  private hold(next: JoystickKey | null): void {
    if (next === this.held) return;
    const previous = this.held;
    this.held = next;
    if (previous !== null) this.emit(previous, false);
    if (next !== null) this.emit(next, true);
  }
}
