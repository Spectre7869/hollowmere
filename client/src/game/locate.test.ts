import { describe, expect, it } from 'vitest';
import type { GameMap } from '@hollowmere/shared';
import {
  isLocateNoticeReason,
  LOCATE_MIN_INTERVAL_MS,
  LOCATE_RECOMPUTE_MS,
  locateStopMessage,
  startLocate,
  tileDistance,
  updateLocate,
  type LocateOutcome,
  type LocateState,
} from './locate';

/** 12×3 open map; `wallCols` are full-height walls. */
function mapWith(wallCols: number[] = []): GameMap {
  const width = 12;
  const height = 3;
  const zero = () => new Array<number>(width * height).fill(0);
  const walls = zero();
  for (const col of wallCols) for (let row = 0; row < height; row++) walls[row * width + col] = 1;
  return {
    width,
    height,
    tileSize: 32,
    layers: { floor: zero(), walls, objects: zero(), aboveAvatar: zero(), effects: zero() },
    objects: [],
    areas: [],
  };
}

const tile = (col: number, row = 1) => ({ col, row });
const map = mapWith();

function route(o: LocateOutcome): { state: LocateState; tiles: { col: number; row: number }[] } {
  if (o.type !== 'route') throw new Error(`expected route, got ${o.type}`);
  return { state: o.state, tiles: o.route };
}

describe('updateLocate', () => {
  it('draws a findPath route on the first frame', () => {
    const o = updateLocate(
      startLocate('b'),
      { map, local: tile(0), target: tile(6), now: 0 },
      'Bo',
    );
    const { tiles } = route(o);
    expect(tiles).toHaveLength(6);
    expect(tiles[5]).toEqual(tile(6));
  });

  it('stops as arrived at 2 Tiles or less, not at 3', () => {
    const s = startLocate('b');
    const at = (c: number) =>
      updateLocate(s, { map, local: tile(0), target: tile(c), now: 0 }, 'Bo');
    expect(at(2)).toMatchObject({ type: 'stopped', reason: 'arrived' });
    expect(at(3).type).toBe('route');
    // (1,2) apart is sqrt(5) > 2, (1,1) apart is sqrt(2).
    expect(tileDistance(tile(0, 0), { col: 1, row: 2 })).toBeGreaterThan(2);
    expect(tileDistance(tile(0, 0), { col: 1, row: 1 })).toBeLessThanOrEqual(2);
  });

  it('stops on cancel, even with a route available', () => {
    const o = updateLocate(
      startLocate('b'),
      { map, local: tile(0), target: tile(8), now: 0, cancel: true },
      'Bo',
    );
    expect(o).toMatchObject({ type: 'stopped', reason: 'cancelled' });
  });

  it('stops with no-route when a wall separates the Avatars', () => {
    const o = updateLocate(
      startLocate('b'),
      { map: mapWith([5]), local: tile(0), target: tile(9), now: 0 },
      'Bo',
    );
    expect(o).toMatchObject({ type: 'stopped', reason: 'no-route' });
    expect(o.type === 'stopped' && o.message).toBe('Locate stopped: there is no route to Bo.');
  });

  it('stops with target-left when the located User is gone', () => {
    const o = updateLocate(startLocate('b'), { map, local: tile(0), target: null, now: 0 }, 'Bo');
    expect(o).toMatchObject({ type: 'stopped', reason: 'target-left' });
    expect(o.type === 'stopped' && o.message).toBe('Locate stopped: Bo left the Space.');
  });

  it('leaves the path alone while neither Tile changes', () => {
    const first = route(
      updateLocate(startLocate('b'), { map, local: tile(0), target: tile(8), now: 0 }, 'Bo'),
    );
    const o = updateLocate(first.state, { map, local: tile(0), target: tile(8), now: 50 }, 'Bo');
    expect(o.type).toBe('unchanged');
  });

  it('recomputes after a move, within 200 ms, once per interval', () => {
    const first = route(
      updateLocate(startLocate('b'), { map, local: tile(0), target: tile(8), now: 0 }, 'Bo'),
    );
    // A move right away is held until the minimum interval has passed.
    const held = updateLocate(first.state, { map, local: tile(1), target: tile(8), now: 10 }, 'Bo');
    expect(held.type).toBe('unchanged');
    expect(LOCATE_MIN_INTERVAL_MS).toBeLessThan(LOCATE_RECOMPUTE_MS);
    const next = route(
      updateLocate(
        first.state,
        { map, local: tile(1), target: tile(8), now: LOCATE_MIN_INTERVAL_MS },
        'Bo',
      ),
    );
    expect(next.tiles).toHaveLength(7);
    // The target moving also recomputes.
    const again = updateLocate(
      next.state,
      { map, local: tile(1), target: tile(9), now: 2 * LOCATE_MIN_INTERVAL_MS },
      'Bo',
    );
    expect(route(again).tiles).toHaveLength(8);
  });

  it('stops immediately on arrival or cancel even inside the throttle interval', () => {
    const first = route(
      updateLocate(startLocate('b'), { map, local: tile(0), target: tile(8), now: 0 }, 'Bo'),
    );
    const o = updateLocate(first.state, { map, local: tile(6), target: tile(8), now: 5 }, 'Bo');
    expect(o).toMatchObject({ type: 'stopped', reason: 'arrived' });
  });

  it('a new Locate replaces the old one: fresh state computes for the new target', () => {
    const old = route(
      updateLocate(startLocate('b'), { map, local: tile(0), target: tile(8), now: 0 }, 'Bo'),
    );
    expect(old.state.targetId).toBe('b');
    const fresh = startLocate('c');
    const o = updateLocate(fresh, { map, local: tile(0), target: tile(5), now: 1 }, 'Cy');
    expect(route(o).state.targetId).toBe('c');
  });
});

describe('messages', () => {
  it('names every reason, and only no-route and target-left are announced', () => {
    for (const r of ['arrived', 'cancelled', 'no-route', 'target-left'] as const) {
      expect(locateStopMessage(r, 'Bo').length).toBeGreaterThan(0);
    }
    expect(isLocateNoticeReason('no-route')).toBe(true);
    expect(isLocateNoticeReason('target-left')).toBe(true);
    expect(isLocateNoticeReason('arrived')).toBe(false);
    expect(isLocateNoticeReason('cancelled')).toBe(false);
  });
});
