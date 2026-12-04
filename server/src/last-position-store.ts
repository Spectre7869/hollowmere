/**
 * Storage interface for a User's saved last position in a Space (Req 5.2, 26.2,
 * 26.7), kept on the Space_Member record (`lastCol`, `lastRow`, `lastDir`). The
 * World_Server only talks to this interface, so it runs the same against
 * PostgreSQL (`PrismaLastPositionStore`) and the in-memory store used in tests
 * (`MemoryLastPositionStore`).
 */
import type { CardinalDirection } from '@hollowmere/shared';

export interface SavedPosition {
  col: number;
  row: number;
  /** Facing direction at the moment of leaving; null when none was stored or it is unrecognised. */
  direction: CardinalDirection | null;
}

export interface NewSavedPosition {
  col: number;
  row: number;
  direction: CardinalDirection;
}

export interface LastPositionStore {
  /** The saved last position, or null when the member has none (or does not exist). */
  findLastPosition(spaceId: string, userId: string): Promise<SavedPosition | null>;
  /**
   * Replaces the saved last position in one write. Rejects when the write fails
   * (including a missing member); a rejected save leaves the previous value in place.
   */
  saveLastPosition(spaceId: string, userId: string, position: NewSavedPosition): Promise<void>;
}

const DIRECTIONS: ReadonlySet<string> = new Set(['north', 'south', 'west', 'east']);

export function isCardinalDirection(value: unknown): value is CardinalDirection {
  return typeof value === 'string' && DIRECTIONS.has(value);
}

/** Builds a `SavedPosition` from stored columns, or null when the position is incomplete. */
export function toSavedPosition(
  col: number | null,
  row: number | null,
  dir: string | null,
): SavedPosition | null {
  if (col === null || row === null || !Number.isInteger(col) || !Number.isInteger(row)) return null;
  return { col, row, direction: isCardinalDirection(dir) ? dir : null };
}

export interface MemoryLastPositionStoreOptions {
  /** Return true to make that save reject without writing (failure injection). */
  failSave?: (spaceId: string, userId: string) => boolean;
}

function key(spaceId: string, userId: string): string {
  return `${spaceId}\u0000${userId}`;
}

/** In-process `LastPositionStore` for tests and local runs. */
export class MemoryLastPositionStore implements LastPositionStore {
  private readonly saved = new Map<string, SavedPosition>();

  constructor(private readonly options: MemoryLastPositionStoreOptions = {}) {}

  async findLastPosition(spaceId: string, userId: string): Promise<SavedPosition | null> {
    const found = this.saved.get(key(spaceId, userId));
    return found ? { ...found } : null;
  }

  async saveLastPosition(
    spaceId: string,
    userId: string,
    position: NewSavedPosition,
  ): Promise<void> {
    if (this.options.failSave?.(spaceId, userId)) throw new Error('injected save failure');
    this.saved.set(key(spaceId, userId), { ...position });
  }
}
