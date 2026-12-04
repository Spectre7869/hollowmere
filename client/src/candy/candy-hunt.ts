/**
 * Candy Hunt (Req 59.1–59.4), client only. One candy per named Area except the spawn Area,
 * on the walkable Tile nearest the Area's center, so every client and visit agrees. Found
 * candies and bonus candies (Trick or Treat, Req 59.8) are saved per Space in localStorage.
 * The store is shared by the World_Renderer (which draws the candies not yet found) and the
 * React chrome (which collects them and shows the chip).
 */
import { isWalkable, type GameMap, type Tile } from '@hollowmere/shared';
import type { SettingsStorage } from '../settings';

/** One candy: the Area it belongs to (its id) and its Tile. */
export interface CandySpot {
  areaName: string;
  tile: Tile;
}

/**
 * The candy of each named, non-spawn Area, in the Map's Area order: the walkable Tile
 * inside the Area nearest its center, ties to the lower row, then the lower column.
 */
export function candySpots(map: GameMap): CandySpot[] {
  const spots: CandySpot[] = [];
  const names = new Set<string>();
  for (const area of map.areas) {
    if (area.type === 'spawn' || area.name.trim() === '' || names.has(area.name)) continue;
    const cx = area.col + (area.w - 1) / 2;
    const cy = area.row + (area.h - 1) / 2;
    let best: { tile: Tile; d: number } | null = null;
    for (let row = area.row; row < area.row + area.h; row++) {
      for (let col = area.col; col < area.col + area.w; col++) {
        const tile = { col, row };
        if (!isWalkable(map, tile)) continue;
        const d = (col - cx) ** 2 + (row - cy) ** 2;
        // Row-major scan: a strictly smaller distance wins, so ties keep the earlier Tile.
        if (best === null || d < best.d) best = { tile, d };
      }
    }
    if (best === null) continue;
    names.add(area.name);
    spots.push({ areaName: area.name, tile: best.tile });
  }
  return spots;
}

export interface CandyProgress {
  /** Area names whose candy was found. */
  found: readonly string[];
  /** Bonus candies from treats (Req 59.8). */
  bonus: number;
}

export const EMPTY_PROGRESS: CandyProgress = { found: [], bonus: 0 };

/** The localStorage key of a Space's progress (Req 59.4). */
export function candyStorageKey(spaceId: string): string {
  return `hollowmere.candy.${spaceId}`;
}

/** The saved progress; anything missing, malformed, or unreadable is no progress. */
export function loadCandyProgress(storage: SettingsStorage | null, spaceId: string): CandyProgress {
  try {
    const raw = storage?.getItem(candyStorageKey(spaceId));
    if (!raw) return EMPTY_PROGRESS;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return EMPTY_PROGRESS;
    const p = parsed as Record<string, unknown>;
    const found = Array.isArray(p['found'])
      ? [...new Set(p['found'].filter((x): x is string => typeof x === 'string'))]
      : [];
    const bonus =
      Number.isSafeInteger(p['bonus']) && (p['bonus'] as number) > 0 ? (p['bonus'] as number) : 0;
    return { found, bonus };
  } catch {
    return EMPTY_PROGRESS;
  }
}

/** What the Hunt shows: the candies, which are found, and the bonus. */
export interface CandyHuntSnapshot {
  spots: readonly CandySpot[];
  /** Found Area names that still have a candy on this Map. */
  found: ReadonlySet<string>;
  bonus: number;
}

const EMPTY_SNAPSHOT: CandyHuntSnapshot = { spots: [], found: new Set(), bonus: 0 };

/** The result of stepping onto a Tile: the candy found there, if any, and the new count. */
export interface CandyFind {
  spot: CandySpot;
  found: number;
  total: number;
  /** This was the last candy (Req 59.3). */
  all: boolean;
}

/** The Hunt as an external store; `start` binds it to one Space and Map. */
export class CandyHunt {
  private snapshot: CandyHuntSnapshot = EMPTY_SNAPSHOT;
  private spaceId: string | null = null;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly storage: SettingsStorage | null = null) {}

  getSnapshot = (): CandyHuntSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Starts the Hunt for `spaceId` on `map`, restoring that Space's progress. */
  start(spaceId: string, map: GameMap): void {
    const spots = candySpots(map);
    const names = new Set(spots.map((s) => s.areaName));
    const saved = loadCandyProgress(this.storage, spaceId);
    this.spaceId = spaceId;
    this.set({
      spots,
      found: new Set(saved.found.filter((n) => names.has(n))),
      bonus: saved.bonus,
    });
  }

  /** Ends the Hunt (leaving the World); nothing is drawn or collected until `start`. */
  stop(): void {
    this.spaceId = null;
    this.set(EMPTY_SNAPSHOT);
  }

  /** The local Avatar is on `tile`: collects the candy there, if any is left. */
  visit(tile: Tile): CandyFind | null {
    const { spots, found } = this.snapshot;
    const spot = spots.find(
      (s) => s.tile.col === tile.col && s.tile.row === tile.row && !found.has(s.areaName),
    );
    if (spot === undefined) return null;
    const next = new Set(found).add(spot.areaName);
    this.set({ ...this.snapshot, found: next });
    this.save();
    return { spot, found: next.size, total: spots.length, all: next.size === spots.length };
  }

  /** Adds one bonus candy (a treat, Req 59.8). */
  addBonus(): void {
    if (this.spaceId === null) return;
    this.set({ ...this.snapshot, bonus: this.snapshot.bonus + 1 });
    this.save();
  }

  private save(): void {
    if (this.spaceId === null || this.storage === null) return;
    const progress: CandyProgress = { found: [...this.snapshot.found], bonus: this.snapshot.bonus };
    try {
      this.storage.setItem(candyStorageKey(this.spaceId), JSON.stringify(progress));
    } catch {
      // The session keeps the progress.
    }
  }

  private set(next: CandyHuntSnapshot): void {
    this.snapshot = next;
    for (const listener of [...this.listeners]) listener();
  }
}

/** The chip text next to the Space name (Req 59.3), with any bonus candies. */
export function candyChipText(found: number, total: number, bonus: number): string {
  return `🍬 ${found}/${total}${bonus > 0 ? ` +${bonus}` : ''}`;
}

/** The letter for a found candy (Req 59.3). */
export function candyFoundText(found: number, total: number): string {
  return `Candy found! ${found}/${total}`;
}

export const ALL_CANDY_TEXT = 'You found every candy in Hollowmere!';

function browserStorage(): SettingsStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** The application-wide Hunt. */
export const candyHunt = new CandyHunt(browserStorage());
