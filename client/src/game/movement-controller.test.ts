import { describe, expect, it } from 'vitest';
import type { GameMap } from '@hollowmere/shared';
import {
  INVALID_MARKER_MS,
  MovementController,
  pointerToTile,
  STEP_MS,
  type StepEvent,
} from './movement-controller';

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

// Column 4 is a wall except row 0; (7,4) is walkable but enclosed, so unreachable.
const map = mapFrom([
  '........', //
  '....#...',
  '....#...',
  '....#..#',
  '....#.#.',
]);

function setup(start = { col: 1, row: 1 }) {
  const steps: StepEvent[] = [];
  const mc = new MovementController(map, start, { onStep: (s) => steps.push(s) });
  return { mc, steps };
}

describe('MovementController keyboard', () => {
  it('starts a step at once on key press and lands after 250 ms', () => {
    const { mc, steps } = setup();
    mc.keyDown('ArrowRight', 0);
    expect(steps).toEqual([
      { from: { col: 1, row: 1 }, to: { col: 2, row: 1 }, direction: 'east', at: 0 },
    ]);
    const mid = mc.tick(STEP_MS / 2);
    expect(mid).toMatchObject({ x: 1.5, y: 1, facing: 'east', animation: 'walk' });
    mc.keyUp('ArrowRight', STEP_MS / 2);
    const end = mc.tick(STEP_MS);
    expect(end).toMatchObject({ x: 2, y: 1, facing: 'east', animation: 'idle' });
    expect(steps).toHaveLength(1);
  });

  it('keeps stepping at 4 Tiles per second while held, chained without drift', () => {
    const { mc, steps } = setup({ col: 0, row: 0 });
    mc.keyDown('d', 0);
    for (let t = 16; t <= 1000; t += 17) mc.tick(t);
    const view = mc.tick(1000);
    expect(steps.map((s) => s.at)).toEqual([0, 250, 500, 750, 1000]);
    expect(view).toMatchObject({ x: 4, y: 0, animation: 'walk' });
  });

  it('does not replay missed steps in a burst after a long frame stall', () => {
    const { mc, steps } = setup({ col: 0, row: 0 });
    mc.keyDown('d', 0);
    mc.tick(2000);
    expect(steps.map((s) => s.at)).toEqual([0, 2000]);
  });

  it('finishes the current step after release, then idles', () => {
    const { mc } = setup();
    mc.keyDown('S', 0);
    mc.keyUp('S', 10);
    expect(mc.tick(200).animation).toBe('walk');
    expect(mc.tick(STEP_MS)).toMatchObject({ x: 1, y: 2, facing: 'south', animation: 'idle' });
  });

  it('faces a Collision_Tile without moving or sending a step', () => {
    const { mc, steps } = setup({ col: 3, row: 1 });
    mc.keyDown('ArrowRight', 0);
    expect(steps).toEqual([]);
    expect(mc.tick(500)).toMatchObject({ x: 3, y: 1, facing: 'east', animation: 'idle' });
  });

  it('faces out of bounds without moving', () => {
    const { mc, steps } = setup({ col: 0, row: 0 });
    mc.keyDown('w', 0);
    expect(steps).toEqual([]);
    expect(mc.tick(300)).toMatchObject({ x: 0, y: 0, facing: 'north', animation: 'idle' });
  });

  it('stops at a wall reached while the key is held', () => {
    const { mc, steps } = setup({ col: 2, row: 1 });
    mc.keyDown('ArrowRight', 0);
    mc.tick(STEP_MS);
    expect(steps).toHaveLength(1);
    expect(mc.tick(1000)).toMatchObject({ x: 3, y: 1, facing: 'east', animation: 'idle' });
  });

  it('uses the most recently pressed held key for the next step', () => {
    const { mc, steps } = setup();
    mc.keyDown('ArrowRight', 0);
    mc.keyDown('ArrowDown', 100);
    mc.tick(STEP_MS);
    expect(steps.map((s) => s.direction)).toEqual(['east', 'south']);
    mc.keyUp('ArrowDown', 300);
    mc.tick(2 * STEP_MS);
    expect(steps.map((s) => s.direction)).toEqual(['east', 'south', 'east']);
  });

  it('ignores auto-repeat key presses', () => {
    const { mc, steps } = setup();
    mc.keyDown('a', 0);
    mc.keyDown('a', 30);
    mc.keyDown('a', 60);
    expect(steps).toHaveLength(1);
  });

  it('ignores movement keys while a text input has focus', () => {
    const { mc, steps } = setup();
    mc.setInputSuppressed(true, 0);
    expect(mc.keyDown('ArrowUp', 0)).toBe(false);
    expect(mc.tick(1000)).toMatchObject({ x: 1, y: 1, animation: 'idle' });
    expect(steps).toEqual([]);
  });

  it('releases held keys when a text input gains focus', () => {
    const { mc, steps } = setup({ col: 0, row: 0 });
    mc.keyDown('ArrowRight', 0);
    mc.setInputSuppressed(true, 100);
    expect(mc.tick(1000)).toMatchObject({ x: 1, y: 0, animation: 'idle' });
    expect(steps).toHaveLength(1);
  });

  it('does not report non-movement keys as handled', () => {
    const { mc } = setup();
    expect(mc.keyDown('x', 0)).toBe(false);
    expect(mc.keyDown('Enter', 0)).toBe(false);
  });
});

describe('MovementController click-to-move', () => {
  it('follows the route one Tile per 250 ms and stops on the clicked Tile', () => {
    const { mc, steps } = setup({ col: 0, row: 0 });
    expect(mc.click({ col: 2, row: 1 }, 0)).toBe('route');
    for (let t = 0; t <= 1000; t += 16) mc.tick(t);
    expect(steps).toHaveLength(3);
    expect(steps.map((s) => s.at)).toEqual([0, 250, 500]);
    expect(steps.at(-1)!.to).toEqual({ col: 2, row: 1 });
    expect(mc.tick(1000)).toMatchObject({ x: 2, y: 1, animation: 'idle' });
    expect(mc.hasRoute).toBe(false);
  });

  it('routes around walls', () => {
    const { mc, steps } = setup({ col: 3, row: 2 });
    mc.click({ col: 5, row: 1 }, 0);
    for (let t = 0; t <= 3000; t += 50) mc.tick(t);
    const last = steps.at(-1)!;
    expect(last.to).toEqual({ col: 5, row: 1 });
    // Shortest route goes up through row 0, the only gap in column 4.
    expect(steps).toHaveLength(5);
    expect(steps.some((s) => s.to.col === 4 && s.to.row !== 0)).toBe(false);
  });

  it('finishes the current step, then routes from its end Tile to the latest click only', () => {
    const { mc, steps } = setup({ col: 0, row: 0 });
    mc.click({ col: 3, row: 0 }, 0); // starts east toward (1,0)
    mc.tick(100);
    expect(mc.click({ col: 0, row: 3 }, 100)).toBe('pending');
    expect(mc.click({ col: 1, row: 2 }, 150)).toBe('pending');
    // Still mid-step toward (1,0).
    expect(mc.tick(200)).toMatchObject({ animation: 'walk', facing: 'east' });
    for (let t = 250; t <= 2000; t += 25) mc.tick(t);
    expect(steps[0]!.to).toEqual({ col: 1, row: 0 });
    expect(steps[1]).toMatchObject({ from: { col: 1, row: 0 }, at: 250 });
    expect(steps.at(-1)!.to).toEqual({ col: 1, row: 2 });
    expect(steps).toHaveLength(3);
  });

  it('cancels the route on a key press after the current step and applies the key', () => {
    const { mc, steps } = setup({ col: 0, row: 0 });
    mc.click({ col: 3, row: 0 }, 0);
    mc.keyDown('ArrowDown', 100);
    expect(mc.hasRoute).toBe(false);
    mc.keyUp('ArrowDown', 260);
    mc.tick(1000);
    expect(steps.map((s) => s.direction)).toEqual(['east', 'south']);
    expect(mc.tick(1000)).toMatchObject({ x: 1, y: 1, animation: 'idle' });
  });

  it("cancels the route when the Avatar's own Tile is clicked, without a marker", () => {
    const { mc, steps } = setup({ col: 0, row: 0 });
    mc.click({ col: 3, row: 0 }, 0);
    // Mid-step, the own Tile is the one the step ends on.
    expect(mc.click({ col: 1, row: 0 }, 100)).toBe('cancelled');
    const view = mc.tick(1000);
    expect(view).toMatchObject({ x: 1, y: 0, animation: 'idle', marker: null });
    expect(steps).toHaveLength(1);
  });

  it('clicking the own Tile while idle does nothing', () => {
    const { mc, steps } = setup();
    expect(mc.click({ col: 1, row: 1 }, 0)).toBe('cancelled');
    expect(mc.tick(10)).toMatchObject({ x: 1, y: 1, marker: null });
    expect(steps).toEqual([]);
  });

  it('shows the invalid-target marker for 1 s on a Collision_Tile and keeps the route', () => {
    const { mc, steps } = setup({ col: 0, row: 0 });
    mc.click({ col: 3, row: 0 }, 0);
    expect(mc.click({ col: 4, row: 2 }, 100)).toBe('invalid');
    expect(mc.tick(100).marker).toEqual({ col: 4, row: 2 });
    for (let t = 116; t < 100 + INVALID_MARKER_MS - 1; t += 16) mc.tick(t);
    expect(mc.tick(100 + INVALID_MARKER_MS - 1).marker).toEqual({ col: 4, row: 2 });
    expect(mc.tick(100 + INVALID_MARKER_MS).marker).toBeNull();
    expect(steps.at(-1)!.to).toEqual({ col: 3, row: 0 });
  });

  it('shows the marker on an unreachable walkable Tile and stays put', () => {
    const { mc, steps } = setup();
    expect(mc.click({ col: 7, row: 4 }, 0)).toBe('invalid');
    expect(mc.tick(500)).toMatchObject({
      x: 1,
      y: 1,
      animation: 'idle',
      marker: { col: 7, row: 4 },
    });
    expect(steps).toEqual([]);
  });

  it('ignores clicks outside the Map', () => {
    const { mc } = setup();
    expect(mc.click({ col: -1, row: 0 }, 0)).toBe('ignored');
    expect(mc.click({ col: 0, row: 5 }, 0)).toBe('ignored');
    expect(mc.tick(10).marker).toBeNull();
  });
});

describe('pointerToTile', () => {
  it('maps world pixels to Tiles, flooring partial Tiles', () => {
    expect(pointerToTile(0, 0)).toEqual({ col: 0, row: 0 });
    expect(pointerToTile(31.9, 32)).toEqual({ col: 0, row: 1 });
    expect(pointerToTile(-1, 65)).toEqual({ col: -1, row: 2 });
  });
});

describe('MovementController reconcile', () => {
  it('snaps a stepping Avatar to the authoritative Tile, faces the given way, and reports no step', () => {
    const { mc, steps } = setup({ col: 0, row: 0 });
    mc.keyDown('ArrowRight', 0);
    mc.tick(100);
    mc.reconcile({ col: 0, row: 2 }, 'north', 120);
    const view = mc.tick(120);
    expect(view).toMatchObject({ x: 0, y: 2, facing: 'north', animation: 'idle' });
    expect(mc.currentTile).toEqual({ col: 0, row: 2 });
    expect(mc.isStepping).toBe(false);
    expect(steps).toHaveLength(1);
  });

  it('cancels an active click-to-move route (Req 10.8)', () => {
    const { mc, steps } = setup({ col: 0, row: 0 });
    expect(mc.click({ col: 3, row: 0 }, 0)).toBe('route');
    mc.reconcile({ col: 0, row: 0 }, 'east', 100);
    expect(mc.hasRoute).toBe(false);
    mc.tick(2000);
    expect(mc.currentTile).toEqual({ col: 0, row: 0 });
    expect(steps).toHaveLength(1);
  });

  it('cancels a click that was waiting for the current step to end', () => {
    const { mc } = setup({ col: 0, row: 0 });
    mc.keyDown('ArrowRight', 0);
    mc.keyUp('ArrowRight', 10);
    expect(mc.click({ col: 3, row: 0 }, 50)).toBe('pending');
    mc.reconcile({ col: 0, row: 0 }, 'east', 60);
    mc.tick(2000);
    expect(mc.hasRoute).toBe(false);
    expect(mc.currentTile).toEqual({ col: 0, row: 0 });
  });

  it('resumes a held key one step duration after the snap', () => {
    const { mc, steps } = setup({ col: 0, row: 0 });
    mc.keyDown('ArrowDown', 0);
    mc.reconcile({ col: 0, row: 0 }, 'south', 100);
    mc.tick(100 + STEP_MS - 1);
    expect(steps).toHaveLength(1);
    mc.tick(100 + STEP_MS);
    expect(steps).toHaveLength(2);
    expect(steps[1]).toEqual({
      from: { col: 0, row: 0 },
      to: { col: 0, row: 1 },
      direction: 'south',
      at: 100 + STEP_MS,
    });
  });

  it('starts at once when a new key is pressed after the snap (Req 9.7)', () => {
    const { mc, steps } = setup({ col: 1, row: 1 });
    mc.reconcile({ col: 1, row: 1 }, 'south', 0);
    mc.keyDown('ArrowLeft', 10);
    expect(steps).toEqual([
      { from: { col: 1, row: 1 }, to: { col: 0, row: 1 }, direction: 'west', at: 10 },
    ]);
  });
});
