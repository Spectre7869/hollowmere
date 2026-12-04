/**
 * Pathfinder for click-to-move (Req 10.1, 10.4, 10.5).
 *
 * `findPath` runs A* with the Manhattan heuristic over 4-directional moves.
 * The heuristic is consistent for unit-cost grid steps, so the route is a
 * shortest one. `bfsPathLength` is a plain breadth-first search used as the
 * model oracle in tests.
 *
 * Routes exclude the start Tile and end on the goal Tile, so a route of
 * length n takes n steps. When start equals goal the route is empty.
 */
import { inBounds, isWalkable, type GameMap, type Tile } from './map';

/** Neighbor offsets in a fixed order (north, south, west, east) for deterministic routes. */
const OFFSETS: readonly (readonly [number, number])[] = [
  [0, -1],
  [0, 1],
  [-1, 0],
  [1, 0],
];

function walkableAt(map: GameMap, col: number, row: number): boolean {
  return (
    col >= 0 &&
    row >= 0 &&
    col < map.width &&
    row < map.height &&
    map.layers.walls[row * map.width + col] === 0
  );
}

/** Both endpoints must be inside the Map, and the goal must be walkable. */
function endpointsValid(map: GameMap, start: Tile, goal: Tile): boolean {
  return inBounds(map, start) && isWalkable(map, goal);
}

/** Binary min-heap of Tile indices ordered by (f, h), smallest first. */
class OpenHeap {
  private readonly items: number[] = [];
  constructor(
    private readonly f: Float64Array,
    private readonly h: Float64Array,
  ) {}

  get size(): number {
    return this.items.length;
  }

  private less(a: number, b: number): boolean {
    const fa = this.f[a]!;
    const fb = this.f[b]!;
    return fa < fb || (fa === fb && this.h[a]! < this.h[b]!);
  }

  push(node: number): void {
    const items = this.items;
    items.push(node);
    let i = items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!this.less(items[i]!, items[parent]!)) break;
      [items[i], items[parent]] = [items[parent]!, items[i]!];
      i = parent;
    }
  }

  pop(): number {
    const items = this.items;
    const top = items[0]!;
    const last = items.pop()!;
    if (items.length > 0) {
      items[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < items.length && this.less(items[l]!, items[m]!)) m = l;
        if (r < items.length && this.less(items[r]!, items[m]!)) m = r;
        if (m === i) break;
        [items[i], items[m]] = [items[m]!, items[i]!];
        i = m;
      }
    }
    return top;
  }
}

/**
 * Shortest 4-directional route from `start` to `goal` through walkable Tiles,
 * or `null` when the goal is a Collision_Tile, either endpoint is outside the
 * Map, or the goal is unreachable.
 */
export function findPath(map: GameMap, start: Tile, goal: Tile): Tile[] | null {
  if (!endpointsValid(map, start, goal)) return null;
  const w = map.width;
  const startIdx = start.row * w + start.col;
  const goalIdx = goal.row * w + goal.col;
  if (startIdx === goalIdx) return [];

  const n = w * map.height;
  const g = new Float64Array(n).fill(Infinity);
  const f = new Float64Array(n);
  const h = new Float64Array(n);
  const cameFrom = new Int32Array(n).fill(-1);
  const closed = new Uint8Array(n);
  const open = new OpenHeap(f, h);

  const heuristic = (idx: number): number =>
    Math.abs((idx % w) - goal.col) + Math.abs(Math.floor(idx / w) - goal.row);

  g[startIdx] = 0;
  h[startIdx] = heuristic(startIdx);
  f[startIdx] = h[startIdx]!;
  open.push(startIdx);

  while (open.size > 0) {
    const cur = open.pop();
    if (closed[cur]) continue; // stale duplicate entry
    if (cur === goalIdx) return reconstruct(cameFrom, startIdx, goalIdx, w);
    closed[cur] = 1;
    const col = cur % w;
    const row = (cur - col) / w;
    const nextG = g[cur]! + 1;
    for (const [dc, dr] of OFFSETS) {
      const nc = col + dc;
      const nr = row + dr;
      if (!walkableAt(map, nc, nr)) continue;
      const next = nr * w + nc;
      if (closed[next] || nextG >= g[next]!) continue;
      g[next] = nextG;
      h[next] = heuristic(next);
      f[next] = nextG + h[next]!;
      cameFrom[next] = cur;
      open.push(next);
    }
  }
  return null;
}

function reconstruct(cameFrom: Int32Array, startIdx: number, goalIdx: number, w: number): Tile[] {
  const route: Tile[] = [];
  for (let idx = goalIdx; idx !== startIdx; idx = cameFrom[idx]!) {
    route.push({ col: idx % w, row: Math.floor(idx / w) });
  }
  return route.reverse();
}

/**
 * Shortest route length in steps by breadth-first search, with the same
 * endpoint rules as `findPath`; `null` when there is no route. Model oracle
 * for Property tests of `findPath` (Req 10.5).
 */
export function bfsPathLength(map: GameMap, start: Tile, goal: Tile): number | null {
  if (!endpointsValid(map, start, goal)) return null;
  const w = map.width;
  const startIdx = start.row * w + start.col;
  const goalIdx = goal.row * w + goal.col;
  const dist = new Int32Array(w * map.height).fill(-1);
  dist[startIdx] = 0;
  const queue: number[] = [startIdx];
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head]!;
    if (cur === goalIdx) return dist[cur]!;
    const col = cur % w;
    const row = (cur - col) / w;
    for (const [dc, dr] of OFFSETS) {
      const nc = col + dc;
      const nr = row + dr;
      if (!walkableAt(map, nc, nr)) continue;
      const next = nr * w + nc;
      if (dist[next] !== -1) continue;
      dist[next] = dist[cur]! + 1;
      queue.push(next);
    }
  }
  return null;
}
