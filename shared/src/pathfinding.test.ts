import { describe, expect, it } from 'vitest';
import { isWalkable, type GameMap, type Tile } from './map';
import { isAdjacent4 } from './movement';
import { bfsPathLength, findPath } from './pathfinding';

/** Builds a map from rows where '#' is a Collision_Tile and '.' is floor. */
function mapFrom(rows: string[]): GameMap {
  const width = rows[0]!.length;
  const height = rows.length;
  const walls = rows.flatMap((r) => [...r].map((c) => (c === '#' ? 1 : 0)));
  const zeros = () => new Array<number>(width * height).fill(0);
  return {
    width,
    height,
    tileSize: 32,
    layers: { floor: zeros(), walls, objects: zeros(), aboveAvatar: zeros(), effects: zeros() },
    objects: [],
    areas: [],
  };
}

/** Checks the Req 10.4 route invariant. */
function expectValidRoute(map: GameMap, start: Tile, goal: Tile, route: Tile[]): void {
  let prev = start;
  for (const t of route) {
    expect(isAdjacent4(prev, t)).toBe(true);
    expect(isWalkable(map, t)).toBe(true);
    prev = t;
  }
  expect(prev).toEqual(goal);
}

// A wall with a single gap at the bottom forces a detour.
const maze = mapFrom([
  '.....', //
  '.###.',
  '.#...',
  '.#.#.',
  '...#.',
]);

describe('findPath', () => {
  it('returns a shortest valid route around walls', () => {
    const start = { col: 2, row: 3 };
    const goal = { col: 0, row: 0 };
    const route = findPath(maze, start, goal);
    expect(route).not.toBeNull();
    expectValidRoute(maze, start, goal, route!);
    expect(route!.length).toBe(bfsPathLength(maze, start, goal));
    expect(route!.length).toBe(7);
  });

  it('returns an empty route when start equals goal', () => {
    expect(findPath(maze, { col: 0, row: 0 }, { col: 0, row: 0 })).toEqual([]);
    expect(bfsPathLength(maze, { col: 0, row: 0 }, { col: 0, row: 0 })).toBe(0);
  });

  it('returns null for a Collision_Tile or out-of-bounds goal', () => {
    expect(findPath(maze, { col: 0, row: 0 }, { col: 1, row: 1 })).toBeNull();
    expect(findPath(maze, { col: 0, row: 0 }, { col: 5, row: 0 })).toBeNull();
    expect(findPath(maze, { col: -1, row: 0 }, { col: 0, row: 0 })).toBeNull();
    expect(bfsPathLength(maze, { col: 0, row: 0 }, { col: 1, row: 1 })).toBeNull();
  });

  it('returns null for an unreachable walkable goal', () => {
    const walled = mapFrom([
      '..#.', //
      '..#.',
    ]);
    expect(findPath(walled, { col: 0, row: 0 }, { col: 3, row: 1 })).toBeNull();
    expect(bfsPathLength(walled, { col: 0, row: 0 }, { col: 3, row: 1 })).toBeNull();
  });

  it('matches BFS length for every pair of Tiles on the maze', () => {
    for (let a = 0; a < 25; a++) {
      for (let b = 0; b < 25; b++) {
        const start = { col: a % 5, row: Math.floor(a / 5) };
        const goal = { col: b % 5, row: Math.floor(b / 5) };
        if (!isWalkable(maze, start)) continue;
        const route = findPath(maze, start, goal);
        const len = bfsPathLength(maze, start, goal);
        expect(route === null ? null : route.length).toBe(len);
        if (route !== null) expectValidRoute(maze, start, goal, route);
      }
    }
  });

  it('crosses a large open map', () => {
    const big = mapFrom(new Array<string>(200).fill('.'.repeat(200)));
    const route = findPath(big, { col: 0, row: 0 }, { col: 199, row: 199 });
    expect(route!.length).toBe(398);
  });
});
