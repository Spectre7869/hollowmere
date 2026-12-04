import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  doorTiles,
  parseMapFile,
  privateAreaIdAt,
  type GameMap,
  type Tile,
} from '@hollowmere/shared';
import { MovementController, STEP_MS } from './movement-controller';
import { chooseRingGoal, ringGoMessage, type RingGoOutcome } from './ring-go';

/** 12×5 open map; `blocked` are single wall Tiles. */
function mapWith(blocked: [number, number][] = []): GameMap {
  const width = 12;
  const height = 5;
  const zero = () => new Array<number>(width * height).fill(0);
  const walls = zero();
  for (const [col, row] of blocked) walls[row * width + col] = 1;
  return {
    width,
    height,
    tileSize: 32,
    layers: { floor: zero(), walls, objects: zero(), aboveAvatar: zero(), effects: zero() },
    objects: [],
    areas: [],
  };
}

const tile = (col: number, row = 2): Tile => ({ col, row });

function goal(o: RingGoOutcome): Extract<RingGoOutcome, { ok: true }> {
  if (!o.ok) throw new Error(`expected a goal, got ${o.reason}`);
  return o;
}

describe('chooseRingGoal', () => {
  it('routes to the free 4-directional neighbor with the shortest route', () => {
    const o = goal(chooseRingGoal(mapWith(), tile(0), tile(8)));
    expect(o.goal).toEqual(tile(7));
    expect(o.route).toHaveLength(7);
    expect(o.route.at(-1)).toEqual(tile(7));
  });

  it('breaks a tie in row-major order (north before south)', () => {
    // The west neighbor is a wall, so north (8,1) and south (8,3) are both 9 steps away.
    const o = goal(chooseRingGoal(mapWith([[7, 2]]), tile(0), tile(8)));
    expect(o.route).toHaveLength(9);
    expect(o.goal).toEqual(tile(8, 1));
  });

  it('reports gone when the ringer left the Space', () => {
    expect(chooseRingGoal(mapWith(), tile(0), null)).toEqual({ ok: false, reason: 'gone' });
  });

  it('reports no-route when every neighbor is a wall', () => {
    const walled = mapWith([
      [8, 1],
      [7, 2],
      [9, 2],
      [8, 3],
    ]);
    expect(chooseRingGoal(walled, tile(0), tile(8))).toEqual({ ok: false, reason: 'no-route' });
  });

  it('states that the way cannot be found', () => {
    expect(ringGoMessage('no-route', 'Ada')).toBe('Cannot find a way to Ada.');
    expect(ringGoMessage('gone', 'Ada')).toBe('Cannot find a way to Ada: they left the Space.');
  });
});

describe('chooseRingGoal on the office map (Req 46.7)', () => {
  const text = readFileSync(
    new URL('../../../assets/maps/hollowmere-office.json', import.meta.url),
    'utf8',
  );
  const parsed = parseMapFile(text, 'hollowmere-office.json');
  if (!parsed.ok) throw new Error(parsed.error.message);
  const office = parsed.value;
  const library = office.areas.find((a) => a.name === 'The Library');
  if (library === undefined) throw new Error('The office map has no Library');
  const door = doorTiles(office, library)[0];
  if (door === undefined) throw new Error('The Library has no Door_Tile');
  const steps = [tile(1, 0), tile(-1, 0), tile(0, 1), tile(0, -1)];
  const step = steps.find(
    (d) =>
      privateAreaIdAt(office, { col: door.col + d.col, row: door.row + d.row }) === 'The Library',
  );
  if (step === undefined) throw new Error('The Library door does not open into the room');
  // The ringer stands just inside the door; the visitor is 2 Tiles outside it.
  const ringer = { col: door.col + step.col, row: door.row + step.row };
  const visitor = { col: door.col - 2 * step.col, row: door.row - 2 * step.row };

  it('routes into the room, not to the nearer Door_Tile outside it', () => {
    expect(privateAreaIdAt(office, ringer)).toBe('The Library');
    expect(privateAreaIdAt(office, door)).toBeNull();
    const o = goal(chooseRingGoal(office, visitor, ringer));
    expect(o.goal).not.toEqual(door);
    expect(privateAreaIdAt(office, o.goal)).toBe('The Library');
    expect(Math.abs(o.goal.col - ringer.col) + Math.abs(o.goal.row - ringer.row)).toBe(1);
    expect(o.route).toContainEqual(door);
  });
});

describe('Ring Go with the Movement_Controller', () => {
  const map = mapWith();

  it('walks the route once and stops next to the ringer', () => {
    const mc = new MovementController(map, tile(0));
    const o = goal(chooseRingGoal(map, mc.destinationTile, tile(8)));
    expect(mc.click(o.goal, 0)).toBe('route');
    for (let t = 0; t <= STEP_MS * 9; t += 50) mc.tick(t);
    expect(mc.currentTile).toEqual(tile(7));
    expect(mc.hasRoute || mc.isStepping).toBe(false);
  });

  it('a movement key cancels the route', () => {
    const mc = new MovementController(map, tile(0));
    const o = goal(chooseRingGoal(map, mc.destinationTile, tile(8)));
    mc.click(o.goal, 0);
    expect(mc.hasRoute).toBe(true);
    expect(mc.keyDown('ArrowDown', 100)).toBe(true);
    expect(mc.hasRoute).toBe(false);
  });
});
