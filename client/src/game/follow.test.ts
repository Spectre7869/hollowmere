import { describe, expect, it } from 'vitest';
import type { GameMap } from '@hollowmere/shared';
import {
  chooseDoorGoal,
  chooseFollowGoal,
  chooseNearestReachable,
  FOLLOW_MIN_INTERVAL_MS,
  FOLLOW_REROUTE_MS,
  followStopMessage,
  isFollowNoticeReason,
  startFollow,
  updateFollow,
  type FollowInput,
  type FollowOutcome,
  type FollowState,
} from './follow';
import { tileDistance } from './locate';
import { MovementController, STEP_MS } from './movement-controller';

/** 12×5 open map; `wallCols` are full-height walls, `blocked` are single wall Tiles. */
function mapWith(wallCols: number[] = [], blocked: [number, number][] = []): GameMap {
  const width = 12;
  const height = 5;
  const zero = () => new Array<number>(width * height).fill(0);
  const walls = zero();
  for (const col of wallCols) for (let row = 0; row < height; row++) walls[row * width + col] = 1;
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

const tile = (col: number, row = 2) => ({ col, row });
const map = mapWith();

function input(over: Partial<FollowInput>): FollowInput {
  return {
    map,
    local: tile(0),
    target: tile(8),
    targetInPrivateArea: false,
    moving: false,
    now: 0,
    ...over,
  };
}

function route(o: FollowOutcome): Extract<FollowOutcome, { type: 'route' }> {
  if (o.type !== 'route') throw new Error(`expected route, got ${o.type}`);
  return o;
}

describe('chooseFollowGoal', () => {
  it('picks a walkable Tile within 2 Tiles with the shortest route', () => {
    const choice = chooseFollowGoal(map, tile(0), tile(8));
    expect(choice).not.toBeNull();
    expect(choice!.goal).toEqual(tile(6));
    expect(choice!.route).toHaveLength(6);
    expect(tileDistance(choice!.goal, tile(8))).toBeLessThanOrEqual(2);
  });

  it('picks the shortest route along the target row', () => {
    const choice = chooseFollowGoal(map, tile(0, 0), tile(8, 0))!;
    expect(choice.goal).toEqual(tile(6, 0));
  });

  it('skips Collision_Tiles and unreachable Tiles', () => {
    // Wall columns 6 and 7 cover every Tile within 2 on the near side and cut off the rest.
    expect(chooseFollowGoal(mapWith([6, 7]), tile(0), tile(8))).toBeNull();
    const open = chooseFollowGoal(mapWith([], [[6, 2]]), tile(0), tile(8))!;
    expect(open.goal).not.toEqual(tile(6));
    expect(tileDistance(open.goal, tile(8))).toBeLessThanOrEqual(2);
  });
});

describe('updateFollow', () => {
  it('routes on the first frame to a Tile within 2 of the target', () => {
    const o = route(updateFollow(startFollow('b'), input({}), 'Bo'));
    expect(tileDistance(o.goal, tile(8))).toBeLessThanOrEqual(2);
    expect(o.state.routed).toBe(true);
  });

  it('re-routes within 200 ms after the target changes Tile, and not before the throttle', () => {
    expect(FOLLOW_MIN_INTERVAL_MS).toBeLessThanOrEqual(FOLLOW_REROUTE_MS);
    let s: FollowState = route(updateFollow(startFollow('b'), input({ now: 1000 }), 'Bo')).state;
    const moved = input({ target: tile(9), moving: true });
    expect(updateFollow(s, { ...moved, now: 1000 + FOLLOW_MIN_INTERVAL_MS - 1 }, 'Bo').type).toBe(
      'unchanged',
    );
    const o = route(updateFollow(s, { ...moved, now: 1000 + FOLLOW_MIN_INTERVAL_MS }, 'Bo'));
    expect(o.goal).toEqual(tile(7));
    s = o.state;
    expect(s.computedFor).toEqual(tile(9));
  });

  it('does not recompute while the target stays on its Tile', () => {
    const s = route(updateFollow(startFollow('b'), input({}), 'Bo')).state;
    const o = updateFollow(s, input({ now: 5000, moving: true }), 'Bo');
    expect(o.type).toBe('unchanged');
  });

  it('routes again when the Avatar stalled far from the target', () => {
    const s = route(updateFollow(startFollow('b'), input({}), 'Bo')).state;
    const o = updateFollow(s, input({ now: 5000, moving: false, local: tile(3) }), 'Bo');
    expect(o.type).toBe('route');
  });

  it('holds when within 2 Tiles and drops a route it fed, then stays quiet', () => {
    const s = route(updateFollow(startFollow('b'), input({}), 'Bo')).state;
    const close = input({ local: tile(6), target: tile(8), moving: true, now: 300 });
    const held = updateFollow(s, close, 'Bo');
    expect(held.type).toBe('hold');
    if (held.type !== 'hold') return;
    expect(held.state.routed).toBe(false);
    expect(updateFollow(held.state, { ...close, now: 400 }, 'Bo').type).toBe('unchanged');
  });

  it('keeps Follow active after holding and routes again when the target walks away', () => {
    const held = updateFollow(
      { ...startFollow('b'), routed: true, computedFor: tile(8) },
      input({ local: tile(7) }),
      'Bo',
    );
    if (held.type !== 'hold') throw new Error('expected hold');
    const o = updateFollow(
      held.state,
      input({ local: tile(7), target: tile(11), now: 1000 }),
      'Bo',
    );
    expect(o.type).toBe('route');
  });

  it.each([
    ['cancelled', { cancel: true }, 'Follow cancelled.'],
    ['target-left', { target: null }, 'Follow stopped: Bo left the Space.'],
    ['private-area', { targetInPrivateArea: true }, 'Follow stopped: Bo entered a private room.'],
  ] as const)('stops with reason %s', (reason, over, message) => {
    const o = updateFollow(startFollow('b'), input(over), 'Bo');
    expect(o).toEqual({ type: 'stopped', reason, message });
    expect(followStopMessage(reason, 'Bo')).toBe(message);
  });

  it('cancel wins over the other stop reasons', () => {
    const o = updateFollow(startFollow('b'), input({ cancel: true, target: null }), 'Bo');
    expect(o).toMatchObject({ type: 'stopped', reason: 'cancelled' });
  });

  it('tells the User about every stop except one they chose', () => {
    expect(isFollowNoticeReason('cancelled')).toBe(false);
    expect(isFollowNoticeReason('target-left')).toBe(true);
    expect(isFollowNoticeReason('private-area')).toBe(true);
    expect(isFollowNoticeReason('no-route')).toBe(true);
  });
});

/** Ticks the controller every 50 ms like frames do; one tick over a long span skips steps. */
function walk(mc: MovementController, from: number, to: number): void {
  for (let t = from; t <= to; t += 50) mc.tick(t);
  mc.tick(to);
}

describe('Follow with the Movement_Controller', () => {
  it('walks a fed route to the goal, then holds in place', () => {
    const mc = new MovementController(map, tile(0));
    let s = startFollow('b');
    const first = route(updateFollow(s, input({ now: 0 }), 'Bo'));
    s = first.state;
    expect(mc.click(first.goal, 0)).toBe('route');
    expect(mc.isStepping).toBe(true);
    walk(mc, 0, STEP_MS * 6);
    expect(mc.currentTile).toEqual(first.goal);
    const held = updateFollow(
      s,
      input({ local: mc.destinationTile, now: STEP_MS * 6, moving: mc.hasRoute }),
      'Bo',
    );
    expect(held.type).toBe('hold');
    mc.cancelRoute(STEP_MS * 6);
    walk(mc, STEP_MS * 6, STEP_MS * 8);
    expect(mc.currentTile).toEqual(first.goal);
    expect(mc.isStepping).toBe(false);
  });

  it('replaces the route at the next Tile boundary when the target moves', () => {
    const mc = new MovementController(map, tile(0));
    const first = route(updateFollow(startFollow('b'), input({ now: 0 }), 'Bo'));
    mc.click(first.goal, 0);
    // Mid-step: the current step finishes, then the route toward the new goal starts.
    const second = route(
      updateFollow(
        first.state,
        input({ target: tile(8, 4), local: mc.destinationTile, now: 150, moving: true }),
        'Bo',
      ),
    );
    expect(mc.click(second.goal, 150)).toBe('pending');
    walk(mc, 150, STEP_MS);
    expect(mc.currentTile).toEqual(tile(1));
    expect(mc.hasRoute || mc.isStepping).toBe(true);
    walk(mc, STEP_MS, STEP_MS * 20);
    expect(mc.currentTile).toEqual(second.goal);
  });

  it('a movement key cancels the fed route, and cancelRoute stops after the current step', () => {
    const mc = new MovementController(map, tile(0));
    const first = route(updateFollow(startFollow('b'), input({ now: 0 }), 'Bo'));
    mc.click(first.goal, 0);
    expect(mc.keyDown('ArrowDown', 100)).toBe(true);
    expect(mc.hasRoute).toBe(false);
    mc.keyUp('ArrowDown', 120);

    const mc2 = new MovementController(map, tile(0));
    mc2.click(first.goal, 0);
    mc2.cancelRoute(100);
    expect(mc2.hasRoute).toBe(false);
    walk(mc2, 100, STEP_MS * 3);
    expect(mc2.currentTile).toEqual(tile(1));
    expect(mc2.isStepping).toBe(false);
  });
});

describe('Follow to the nearest reachable Tile (Req 58.9)', () => {
  // Wall columns 6 and 7 cut the target at column 8 off from the local Avatar.
  const walled = mapWith([6, 7]);

  it('walks to the reachable Tile nearest the target instead of stopping', () => {
    const o = route(updateFollow(startFollow('b'), input({ map: walled }), 'Bo'));
    expect(o.goal).toEqual(tile(5));
    expect(o.route.at(-1)).toEqual(tile(5));
    expect(o.state.routed).toBe(true);
  });

  it('holds, still Following, once it is as close as the Map allows', () => {
    const o = updateFollow(
      { ...startFollow('b'), routed: true, computedFor: tile(8) },
      input({ map: walled, local: tile(5) }),
      'Bo',
    );
    expect(o.type).toBe('hold');
    if (o.type === 'hold') {
      expect(o.state.routed).toBe(false);
      expect(o.state.computedFor).toEqual(tile(8));
    }
  });

  it('finds the nearest reachable Tile, preferring the shorter route on ties', () => {
    expect(chooseNearestReachable(walled, tile(0), tile(8)).goal).toEqual(tile(5));
    // Already there: an empty route.
    expect(chooseNearestReachable(walled, tile(5), tile(8))).toEqual({ goal: tile(5), route: [] });
    // Open map: the target Tile itself.
    expect(chooseNearestReachable(map, tile(0), tile(8)).goal).toEqual(tile(8));
  });
});

describe('Follow to a Private_Area door (Req 58.10)', () => {
  const withRoom = (walls: number[] = []): GameMap => ({
    ...mapWith(walls),
    areas: [{ name: 'Focus Room', type: 'private', col: 9, row: 0, w: 3, h: 5 }],
  });

  it('ends Follow with a walk to the nearest reachable Door_Tile', () => {
    const o = updateFollow(
      startFollow('b'),
      input({
        map: withRoom(),
        target: tile(10),
        targetInPrivateArea: true,
        targetAreaId: 'Focus Room',
      }),
      'Bo',
    );
    expect(o.type).toBe('door');
    if (o.type === 'door') {
      expect(o.areaId).toBe('Focus Room');
      expect(o.goal).toEqual(tile(8));
      expect(o.route.at(-1)).toEqual(tile(8));
    }
  });

  it('gives an empty route when already on the door', () => {
    expect(chooseDoorGoal(withRoom(), tile(8), 'Focus Room')).toEqual({
      goal: tile(8),
      route: [],
    });
  });

  it('stops as before when no door can be reached or the Area is unknown', () => {
    const blocked = updateFollow(
      startFollow('b'),
      input({
        map: withRoom([6, 7]),
        target: tile(10),
        targetInPrivateArea: true,
        targetAreaId: 'Focus Room',
      }),
      'Bo',
    );
    expect(blocked).toMatchObject({ type: 'stopped', reason: 'private-area' });
    expect(chooseDoorGoal(withRoom(), tile(0), 'Nowhere')).toBeNull();
  });
});
