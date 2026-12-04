/**
 * Movement_Controller for the local Avatar (Req 8.6, 9, 10).
 *
 * A time-driven state machine with no Phaser or DOM dependency: callers pass
 * explicit `now` timestamps (ms) with every input and call `tick(now)` once per
 * frame to read the Avatar's interpolated position, facing, and animation.
 *
 * Rules:
 * - Every Tile step takes `STEP_MS` (250 ms, 4 Tiles per second), for keys and
 *   click-to-move alike (Req 9.2, 10.2). Chained steps start exactly when the
 *   previous one ends, so held-key movement does not drift with the frame rate.
 * - A step always finishes once started (Req 9.3, 9.6, 10.7). Decisions about
 *   the next step are made at the Tile where the current step ends.
 * - A step into a Collision_Tile or out of bounds is never started: the Avatar
 *   turns to face it and stays idle, and no step is reported (Req 8.6, 9.9).
 * - `onStep` fires once per started step. It is the hook that sends movement
 *   requests to the World_Server.
 * - `reconcile` snaps the Avatar to the World_Server's authoritative Tile and cancels
 *   any route (Req 9.8, 10.8).
 */
import {
  EMPTY_HELD_KEYS,
  findPath,
  inBounds,
  pressKey,
  releaseKey,
  resolveDirection,
  stepDirection,
  TILE_SIZE,
  toMovementKey,
  validateMove,
  type CardinalDirection,
  type GameMap,
  type HeldKeys,
  type Tile,
} from '@hollowmere/shared';

/** Duration of one Tile step (Req 9.2). */
export const STEP_MS = 250;
/** How long the invalid-target marker stays on a clicked Tile (Req 10.3). */
export const INVALID_MARKER_MS = 1000;

export type AvatarAnimation = 'idle' | 'walk';

/** A step the local Avatar has started; sent to the World_Server as a movement request. */
export interface StepEvent {
  from: Tile;
  to: Tile;
  direction: CardinalDirection;
  /** Nominal start time of the step, in the controller's clock. */
  at: number;
}

/** What the World_Renderer draws for the local Avatar at a given time. */
export interface MovementView {
  /** Interpolated position in Tile units (column, row); fractional while stepping. */
  x: number;
  y: number;
  facing: CardinalDirection;
  animation: AvatarAnimation;
  /** Progress of the current step from 0 to 1; 0 while idle. */
  stepProgress: number;
  /** Tile showing the invalid-target marker, or null when no marker is visible. */
  marker: Tile | null;
}

/** Result of a click, mainly for tests and debugging. */
export type ClickOutcome =
  /** A route was found and the first step started. */
  | 'route'
  /** The Avatar is between Tiles; the route starts when the current step ends. */
  | 'pending'
  /** The click was on the Avatar's own Tile; any route was cancelled. */
  | 'cancelled'
  /** Collision_Tile or unreachable Tile; the marker is shown and any route is kept. */
  | 'invalid'
  /** Outside the Map; nothing changes. */
  | 'ignored';

export interface MovementControllerOptions {
  facing?: CardinalDirection;
  onStep?: (step: StepEvent) => void;
}

interface ActiveStep {
  from: Tile;
  to: Tile;
  direction: CardinalDirection;
  startedAt: number;
}

const DELTAS: Readonly<Record<CardinalDirection, Tile>> = {
  north: { col: 0, row: -1 },
  south: { col: 0, row: 1 },
  west: { col: -1, row: 0 },
  east: { col: 1, row: 0 },
};

const sameTile = (a: Tile, b: Tile): boolean => a.col === b.col && a.row === b.row;

/** Converts a world-space pixel point (camera scroll already applied) to the Tile under it. */
export function pointerToTile(worldX: number, worldY: number): Tile {
  return { col: Math.floor(worldX / TILE_SIZE), row: Math.floor(worldY / TILE_SIZE) };
}

export class MovementController {
  private tile: Tile;
  private facing: CardinalDirection;
  private step: ActiveStep | null = null;
  private held: HeldKeys = EMPTY_HELD_KEYS;
  /** Remaining click-to-move route after the current step. */
  private route: Tile[] = [];
  /** Latest click made while between Tiles; routed from the step's end Tile (Req 10.7). */
  private pendingTarget: Tile | null = null;
  private suppressed = false;
  private marker: { tile: Tile; until: number } | null = null;
  /** After a reconcile, held keys start the next step at this time (null when not waiting). */
  private resumeAt: number | null = null;
  private readonly onStep: ((step: StepEvent) => void) | undefined;

  constructor(
    private readonly map: GameMap,
    start: Tile,
    options: MovementControllerOptions = {},
  ) {
    this.tile = { col: start.col, row: start.row };
    this.facing = options.facing ?? 'south';
    this.onStep = options.onStep;
  }

  /** The Tile the Avatar stands on, or is leaving while a step is in progress. */
  get currentTile(): Tile {
    return { ...this.tile };
  }

  /** The Tile the Avatar will stand on once the current step (if any) ends. */
  get destinationTile(): Tile {
    return { ...(this.step?.to ?? this.tile) };
  }

  get isStepping(): boolean {
    return this.step !== null;
  }

  get facingDirection(): CardinalDirection {
    return this.facing;
  }

  /** True while a click-to-move route has steps left or is waiting to start. */
  get hasRoute(): boolean {
    return this.route.length > 0 || this.pendingTarget !== null;
  }

  get inputSuppressed(): boolean {
    return this.suppressed;
  }

  /**
   * Handles a key press. Returns true when the key is a movement key the
   * controller acted on (the caller may then prevent the browser default).
   * While input is suppressed, movement keys are ignored (Req 9.5).
   */
  keyDown(key: string, now: number): boolean {
    this.advance(now);
    if (this.suppressed || toMovementKey(key) === null) return false;
    const before = this.held;
    this.held = pressKey(this.held, key);
    if (this.held === before) return true; // auto-repeat of a held key
    // A new key press cancels click-to-move after the current step (Req 9.6).
    this.route = [];
    this.pendingTarget = null;
    // Start at once when idle (Req 9.7); otherwise the next step uses the new direction.
    if (this.step === null) {
      this.resumeAt = null;
      this.beginNext(now);
    }
    return true;
  }

  /**
   * Moves the Avatar onto the World_Server's authoritative Tile (Req 9.8, 10.8). The
   * Avatar snaps there at once, faces `facing`, and stops: any step in progress, any
   * click-to-move route, and any route waiting to start are cancelled, and no step is
   * reported for the snap. Keys still held resume walking one step duration later
   * rather than at once, so a rate-limited server is not sent a burst of requests.
   */
  reconcile(tile: Tile, facing: CardinalDirection, now: number): void {
    this.advance(now);
    this.tile = { col: tile.col, row: tile.row };
    this.facing = facing;
    this.step = null;
    this.route = [];
    this.pendingTarget = null;
    this.resumeAt = now + STEP_MS;
  }

  /** Handles a key release. The current step still finishes (Req 9.3). */
  keyUp(key: string, now: number): boolean {
    this.advance(now);
    if (toMovementKey(key) === null) return false;
    this.held = releaseKey(this.held, key);
    return true;
  }

  /** Releases every held key, for example when the window loses focus. */
  releaseAll(now: number): void {
    this.advance(now);
    this.held = EMPTY_HELD_KEYS;
  }

  /**
   * Sets whether a text input has focus. While suppressed, movement keys are
   * ignored and any held keys are released, so the Avatar stops on its Tile (Req 9.5).
   */
  setInputSuppressed(suppressed: boolean, now: number): void {
    this.advance(now);
    this.suppressed = suppressed;
    if (suppressed) this.held = EMPTY_HELD_KEYS;
  }

  /** Handles a click on a Tile (Req 10.1–10.3, 10.7, 10.9). */
  click(target: Tile, now: number): ClickOutcome {
    this.advance(now);
    if (!inBounds(this.map, target)) return 'ignored';
    const origin = this.step?.to ?? this.tile;
    if (sameTile(target, origin)) {
      this.route = [];
      this.pendingTarget = null;
      return 'cancelled';
    }
    // Reachability from the step's end Tile equals reachability from its start,
    // since both are walkable neighbors, so the check can run right away.
    const path = findPath(this.map, origin, target);
    if (path === null) {
      this.marker = { tile: { col: target.col, row: target.row }, until: now + INVALID_MARKER_MS };
      return 'invalid';
    }
    if (this.step !== null) {
      this.route = [];
      this.pendingTarget = { col: target.col, row: target.row };
      return 'pending';
    }
    this.route = path;
    this.beginNext(now);
    return 'route';
  }

  /**
   * Drops any route and any route waiting to start. The step in progress still finishes
   * (Req 10.7), so the Avatar stops on the Tile that step ends on (Req 22.9, 22.10).
   */
  cancelRoute(now: number): void {
    this.advance(now);
    this.route = [];
    this.pendingTarget = null;
  }

  /** Advances to `now` and returns what to draw. Call once per frame. */
  tick(now: number): MovementView {
    this.advance(now);
    const step = this.step;
    let x = this.tile.col;
    let y = this.tile.row;
    let stepProgress = 0;
    if (step !== null) {
      stepProgress = Math.min(1, Math.max(0, (now - step.startedAt) / STEP_MS));
      x = step.from.col + (step.to.col - step.from.col) * stepProgress;
      y = step.from.row + (step.to.row - step.from.row) * stepProgress;
    }
    if (this.marker !== null && now >= this.marker.until) this.marker = null;
    return {
      x,
      y,
      facing: this.facing,
      animation: step === null ? 'idle' : 'walk',
      stepProgress,
      marker: this.marker === null ? null : { ...this.marker.tile },
    };
  }

  /** Finishes every step that has ended by `now` and starts the next one, if any. */
  private advance(now: number): void {
    while (this.step !== null && now >= this.step.startedAt + STEP_MS) {
      const end = this.step.startedAt + STEP_MS;
      this.tile = this.step.to;
      this.step = null;
      // Chain from the exact end time; after a long stall (for example a hidden
      // tab) start from `now` instead, so missed steps are not replayed in a burst.
      this.beginNext(now - end < STEP_MS ? end : now);
    }
    if (this.step === null && this.resumeAt !== null && now >= this.resumeAt) {
      const at = this.resumeAt;
      this.resumeAt = null;
      this.beginNext(now - at < STEP_MS ? at : now);
    }
  }

  /** Starts the next step from `this.tile`: the click route first, then held keys. */
  private beginNext(at: number): void {
    if (this.pendingTarget !== null) {
      this.route = findPath(this.map, this.tile, this.pendingTarget) ?? [];
      this.pendingTarget = null;
    }
    const next = this.route.shift();
    if (next !== undefined) {
      const move = validateMove(this.map, this.tile, next);
      if (!move.ok) {
        // Cannot happen with a fresh route on a static Map; stop safely if it does.
        this.route = [];
        this.facing = stepDirection(this.tile, next) ?? this.facing;
        return;
      }
      this.startStep(move.value.to, move.value.direction, at);
      return;
    }
    const direction = resolveDirection(this.held);
    if (direction === null) return;
    const delta = DELTAS[direction];
    const target = { col: this.tile.col + delta.col, row: this.tile.row + delta.row };
    if (!validateMove(this.map, this.tile, target).ok) {
      // Blocked: face the input direction, stay idle, send nothing (Req 8.6, 9.9).
      this.facing = direction;
      return;
    }
    this.startStep(target, direction, at);
  }

  private startStep(to: Tile, direction: CardinalDirection, at: number): void {
    const from = { ...this.tile };
    this.facing = direction;
    this.step = { from, to, direction, startedAt: at };
    this.onStep?.({ from, to: { ...to }, direction, at });
  }
}
