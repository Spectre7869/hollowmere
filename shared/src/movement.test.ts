import { describe, expect, it } from 'vitest';
import type { GameMap } from './map';
import {
  INITIAL_STEP_RATE,
  MIN_STEP_INTERVAL_MS,
  checkStepRate,
  isAdjacent4,
  requestMove,
  stepDirection,
  validateMove,
} from './movement';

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

const map = mapFrom([
  '..#', //
  '...',
]);

describe('isAdjacent4', () => {
  it('accepts the four orthogonal neighbors', () => {
    const c = { col: 5, row: 5 };
    for (const t of [
      { col: 5, row: 4 },
      { col: 5, row: 6 },
      { col: 4, row: 5 },
      { col: 6, row: 5 },
    ]) {
      expect(isAdjacent4(c, t)).toBe(true);
    }
  });

  it('rejects the same Tile, diagonals, and two-Tile jumps', () => {
    const c = { col: 5, row: 5 };
    expect(isAdjacent4(c, c)).toBe(false);
    expect(isAdjacent4(c, { col: 6, row: 6 })).toBe(false);
    expect(isAdjacent4(c, { col: 7, row: 5 })).toBe(false);
  });
});

describe('stepDirection', () => {
  it('maps each step to its cardinal direction', () => {
    const c = { col: 1, row: 1 };
    expect(stepDirection(c, { col: 1, row: 0 })).toBe('north');
    expect(stepDirection(c, { col: 1, row: 2 })).toBe('south');
    expect(stepDirection(c, { col: 0, row: 1 })).toBe('west');
    expect(stepDirection(c, { col: 2, row: 1 })).toBe('east');
    expect(stepDirection(c, { col: 2, row: 2 })).toBeNull();
  });
});

describe('validateMove', () => {
  it('accepts an adjacent walkable in-bounds step with its direction', () => {
    expect(validateMove(map, { col: 0, row: 0 }, { col: 1, row: 0 })).toEqual({
      ok: true,
      value: { to: { col: 1, row: 0 }, direction: 'east' },
    });
  });

  it('rejects a Collision_Tile with reason collision', () => {
    const r = validateMove(map, { col: 1, row: 0 }, { col: 2, row: 0 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.field).toBe('collision');
  });

  it('rejects a Tile outside the Map with reason bounds', () => {
    for (const target of [
      { col: -1, row: 0 },
      { col: 0, row: -1 },
      { col: 3, row: 1 },
      { col: 0, row: 2 },
    ]) {
      const current = {
        col: Math.max(0, Math.min(2, target.col)),
        row: Math.max(0, Math.min(1, target.row)),
      };
      const r = validateMove(map, current, target);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.field).toBe('bounds');
    }
  });

  it('rejects non-adjacent targets with reason adjacency', () => {
    for (const target of [
      { col: 0, row: 0 },
      { col: 1, row: 1 },
      { col: 0, row: 1 + 0.5 },
    ]) {
      const r = validateMove(map, { col: 0, row: 0 }, target);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.field).toBe('adjacency');
    }
    const far = validateMove(map, { col: 0, row: 0 }, { col: 0, row: 2 });
    expect(far.ok).toBe(false);
    if (!far.ok) expect(far.error.field).toBe('adjacency');
  });
});

describe('checkStepRate', () => {
  it('accepts the first step and records its time', () => {
    expect(checkStepRate(INITIAL_STEP_RATE, 1000)).toEqual({
      ok: true,
      value: { lastAcceptedAt: 1000 },
    });
  });

  it('rejects steps less than 200 ms after the last accepted one', () => {
    const s = { lastAcceptedAt: 1000 };
    const r = checkStepRate(s, 1000 + MIN_STEP_INTERVAL_MS - 1);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.field).toBe('rate');
    expect(checkStepRate(s, 1000 + MIN_STEP_INTERVAL_MS)).toEqual({
      ok: true,
      value: { lastAcceptedAt: 1200 },
    });
  });

  it('treats a backwards clock and non-finite times as too fast', () => {
    expect(checkStepRate({ lastAcceptedAt: 1000 }, 500).ok).toBe(false);
    expect(checkStepRate(INITIAL_STEP_RATE, Number.NaN).ok).toBe(false);
  });
});

describe('requestMove', () => {
  it('accepts at most one step per 200 ms in a burst', () => {
    let rate = INITIAL_STEP_RATE;
    let pos = { col: 0, row: 1 };
    const accepted: number[] = [];
    for (const at of [0, 50, 100, 199, 200, 250, 399, 400]) {
      const target = { col: pos.col === 0 ? 1 : 0, row: 1 };
      const step = requestMove(map, pos, target, rate, at);
      rate = step.rate;
      if (step.result.ok) {
        pos = step.result.value.to;
        accepted.push(at);
      } else {
        expect(step.result.error.field).toBe('rate');
      }
    }
    expect(accepted).toEqual([0, 200, 400]);
  });

  it('does not consume the step budget on a geometry rejection', () => {
    const blocked = requestMove(map, { col: 1, row: 0 }, { col: 2, row: 0 }, INITIAL_STEP_RATE, 0);
    expect(blocked.result.ok).toBe(false);
    expect(blocked.rate).toBe(INITIAL_STEP_RATE);
    const next = requestMove(map, { col: 1, row: 0 }, { col: 0, row: 0 }, blocked.rate, 10);
    expect(next.result.ok).toBe(true);
    expect(next.rate).toEqual({ lastAcceptedAt: 10 });
  });
});
