/**
 * Wisp, the front-desk ghost (Req 63.1, 63.2): a client-only character in the Lobby. Pure
 * placement, look, and Interactive_Object, and the "first talk" store. The World_Renderer
 * draws her like a fixed Avatar; her dialogue lives in `ui/WispPanel.tsx`.
 */
import {
  inBounds,
  isWalkable,
  serializeAvatar,
  type AvatarConfig,
  type GameMap,
  type MapObject,
  type Tile,
} from '@hollowmere/shared';
import type { SettingsStorage } from '../settings';

export const WISP_ID = 'npc:wisp';
export const WISP_NAME_PLATE = 'Wisp · Hollowmere Front Desk';
export const WISP_AREA_NAME = 'Lobby';
export const WISP_BUBBLE_TEXT = 'Psst! Come say hi.';
/** Object tiles whose name starts with this are the front desk. */
export const FRONT_DESK_PREFIX = 'reception-counter';

/**
 * Wisp's look (Req 63.1): the bedsheet ghost body, a robe in a fixed teal tint, front-desk
 * headphones and lanyard, and no aura. Every part exists in the generated catalog.
 */
export const WISP_LOOK: AvatarConfig = Object.freeze({
  body: 'bedsheet',
  outfit: 'robe',
  head: 'headphones',
  accessory: 'lanyard',
  tint: 'teal-carpet-light',
  aura: 'none',
});

export const WISP_LOOK_SERIALIZED = serializeAvatar(WISP_LOOK);

const NEIGHBORS: readonly Tile[] = [
  { col: 0, row: -1 },
  { col: 1, row: 0 },
  { col: 0, row: 1 },
  { col: -1, row: 0 },
];

const dist2 = (t: Tile, cx: number, cy: number): number => (t.col - cx) ** 2 + (t.row - cy) ** 2;

/** Nearest (`cx`, `cy`) first; ties nearest (`tx`, `ty`), then the lower row and column. */
const byDistanceTo =
  (cx: number, cy: number, tx = cx, ty = cy) =>
  (a: Tile, b: Tile): number =>
    dist2(a, cx, cy) - dist2(b, cx, cy) ||
    dist2(a, tx, ty) - dist2(b, tx, ty) ||
    a.row - b.row ||
    a.col - b.col;

/**
 * Wisp's Tile (Req 63.1): the walkable Tile next to the Lobby's reception counter nearest
 * the counter's middle (ties: the one nearest the Lobby's center, so she stands in front of
 * the desk), or the walkable Tile nearest the Lobby's center when the Lobby has no counter. `tileName` names an object-layer tile id. Null without a Lobby.
 */
export function wispTile(map: GameMap, tileName: (id: number) => string | null): Tile | null {
  const lobby = map.areas.find((a) => a.name === WISP_AREA_NAME);
  if (lobby === undefined) return null;
  const inside: Tile[] = [];
  const desk: Tile[] = [];
  for (let row = lobby.row; row < lobby.row + lobby.h; row++) {
    for (let col = lobby.col; col < lobby.col + lobby.w; col++) {
      const t = { col, row };
      if (!inBounds(map, t)) continue;
      inside.push(t);
      const id = map.layers.objects[row * map.width + col] ?? 0;
      if (id > 0 && tileName(id)?.startsWith(FRONT_DESK_PREFIX) === true) desk.push(t);
    }
  }
  const lobbyX = lobby.col + (lobby.w - 1) / 2;
  const lobbyY = lobby.row + (lobby.h - 1) / 2;
  if (desk.length > 0) {
    const cx = desk.reduce((s, t) => s + t.col, 0) / desk.length;
    const cy = desk.reduce((s, t) => s + t.row, 0) / desk.length;
    const isDesk = (t: Tile) => desk.some((d) => d.col === t.col && d.row === t.row);
    const next = desk
      .flatMap((d) => NEIGHBORS.map((n) => ({ col: d.col + n.col, row: d.row + n.row })))
      .filter((t) => inBounds(map, t) && !isDesk(t) && isWalkable(map, t));
    // In front of the desk, on the Lobby's side, where visitors walk up to her.
    if (next.length > 0) return [...next].sort(byDistanceTo(cx, cy, lobbyX, lobbyY))[0]!;
  }
  const walkable = inside.filter((t) => isWalkable(map, t));
  if (walkable.length === 0) return null;
  return [...walkable].sort(byDistanceTo(lobbyX, lobbyY))[0]!;
}

/** Wisp as an Interactive_Object on her Tile (Req 63.2). */
export function wispObject(tile: Tile): MapObject {
  return { id: WISP_ID, type: 'wisp', col: tile.col, row: tile.row, w: 1, h: 1, props: {} };
}

/** The speech bubble's vertical offset in whole pixels: a slow 1 px bob, none in Lights_On_Mode. */
export function wispBubbleBob(now: number, lightsOn: boolean): number {
  if (lightsOn || !Number.isFinite(now)) return 0;
  return now % 1400 < 700 ? -1 : 0;
}

export const WISP_STORAGE_KEY = 'hollowmere.wisp';

/** Whether the local User has talked to Wisp before (Req 63.2, 63.3), as an external store. */
export class WispStore {
  private visited: boolean;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly storage: SettingsStorage | null = null) {
    let visited = false;
    try {
      const raw = storage?.getItem(WISP_STORAGE_KEY);
      visited = raw !== null && raw !== undefined && JSON.parse(raw)?.visited === true;
    } catch {
      visited = false;
    }
    this.visited = visited;
  }

  getSnapshot = (): boolean => this.visited;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** The first talk happened: later talks get the "Welcome back" line, and no bubble. */
  markVisited(): void {
    if (this.visited) return;
    this.visited = true;
    try {
      this.storage?.setItem(WISP_STORAGE_KEY, JSON.stringify({ visited: true }));
    } catch {
      // The session keeps it.
    }
    for (const listener of [...this.listeners]) listener();
  }
}

function browserStorage(): SettingsStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** The application-wide Wisp memory. */
export const wispMemory = new WispStore(browserStorage());
