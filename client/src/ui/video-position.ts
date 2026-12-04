/**
 * The movable Portrait_Bar (Req 60.7): pure drag and clamping rules and the saved offset.
 * The offset moves the bar from its place at the top center. A drag starts only after the
 * pointer moves more than 6 px, so a tap still enlarges a frame, and the bar always stays
 * inside the viewport.
 */
import type { SettingsStorage } from '../settings';

/** A press must move further than this, in CSS pixels, to start a drag (Req 60.7). */
export const DRAG_THRESHOLD_PX = 6;
export const VIDEO_POSITION_STORAGE_KEY = 'hollowmere.videoPosition';

export interface Offset {
  x: number;
  y: number;
}

export const ZERO_OFFSET: Offset = Object.freeze({ x: 0, y: 0 });

/** The bar's box at offset zero, in viewport pixels. */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Viewport {
  width: number;
  height: number;
}

function clampAxis(value: number, min: number, max: number): number {
  // A bar larger than the viewport keeps its start edge in view.
  if (max < min) return min;
  return Math.min(max, Math.max(min, value));
}

/** The offset nearest `offset` that keeps the bar (at `natural` when unmoved) on screen. */
export function clampOffset(offset: Offset, natural: Box, viewport: Viewport): Offset {
  const x = Number.isFinite(offset.x) ? offset.x : 0;
  const y = Number.isFinite(offset.y) ? offset.y : 0;
  return {
    x: clampAxis(x, -natural.left, viewport.width - natural.right),
    y: clampAxis(y, -natural.top, viewport.height - natural.bottom),
  };
}

/** The box at offset zero, from the box measured while `offset` is applied. */
export function naturalBox(measured: Box, offset: Offset): Box {
  return {
    left: measured.left - offset.x,
    top: measured.top - offset.y,
    right: measured.right - offset.x,
    bottom: measured.bottom - offset.y,
  };
}

export interface DragState {
  pointerId: number;
  startX: number;
  startY: number;
  /** The offset when the press began. */
  origin: Offset;
  /** True once the pointer moved past the threshold. */
  dragging: boolean;
}

export function startDrag(pointerId: number, x: number, y: number, origin: Offset): DragState {
  return { pointerId, startX: x, startY: y, origin, dragging: false };
}

/**
 * The pointer moved to (`x`, `y`): the new state, and the unclamped offset to apply, or null
 * while the press has not moved past the threshold.
 */
export function moveDrag(
  state: DragState,
  x: number,
  y: number,
): { state: DragState; offset: Offset | null } {
  const dx = x - state.startX;
  const dy = y - state.startY;
  const dragging = state.dragging || Math.hypot(dx, dy) > DRAG_THRESHOLD_PX;
  if (!dragging) return { state, offset: null };
  return {
    state: dragging === state.dragging ? state : { ...state, dragging },
    offset: { x: state.origin.x + dx, y: state.origin.y + dy },
  };
}

/** The saved offset; anything missing, malformed, or unreadable is the top center. */
export function loadVideoPosition(storage: SettingsStorage | null): Offset {
  try {
    const raw = storage?.getItem(VIDEO_POSITION_STORAGE_KEY);
    if (!raw) return ZERO_OFFSET;
    const p = JSON.parse(raw) as Record<string, unknown> | null;
    const x = p?.['x'];
    const y = p?.['y'];
    return typeof x === 'number' &&
      Number.isFinite(x) &&
      typeof y === 'number' &&
      Number.isFinite(y)
      ? { x, y }
      : ZERO_OFFSET;
  } catch {
    return ZERO_OFFSET;
  }
}

/** The bar's offset as an external store, saved in localStorage. */
export class VideoPositionStore {
  private value: Offset;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly storage: SettingsStorage | null = null) {
    this.value = loadVideoPosition(storage);
  }

  getSnapshot = (): Offset => this.value;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  set(next: Offset): void {
    if (next.x === this.value.x && next.y === this.value.y) return;
    this.value = { x: next.x, y: next.y };
    try {
      this.storage?.setItem(VIDEO_POSITION_STORAGE_KEY, JSON.stringify(this.value));
    } catch {
      // The session keeps the position.
    }
    for (const listener of [...this.listeners]) listener();
  }

  /** "Reset video position" (Req 60.7): back to the top center. */
  reset(): void {
    this.set(ZERO_OFFSET);
  }
}

function browserStorage(): SettingsStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** The application-wide Portrait_Bar position. */
export const videoPosition = new VideoPositionStore(browserStorage());
