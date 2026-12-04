import { describe, expect, it } from 'vitest';
import { STEP_MS } from './movement-controller';
import {
  interpolateRemote,
  placeRemote,
  receiveRemote,
  REMOTE_IDLE_MS,
  type RemoteAvatarState,
} from './remote-avatar';

const FRAME = 16;

/** Runs frames of `FRAME` ms from `from` to `to`, returning the state and per-frame moves. */
function run(state: RemoteAvatarState, from: number, to: number) {
  const moves: number[] = [];
  let s = state;
  for (let t = from + FRAME; t <= to; t += FRAME) {
    const next = interpolateRemote(s, t, FRAME);
    moves.push(Math.hypot(next.x - s.x, next.y - s.y));
    s = next;
  }
  return { state: s, moves };
}

describe('remote Avatar interpolation', () => {
  it('draws a newly seen Avatar at its Tile without interpolating (Req 11.5)', () => {
    const state = placeRemote({ col: 4, row: 7, direction: 'west' });
    expect(state).toMatchObject({ x: 4, y: 7, facing: 'west', animation: 'idle' });
    expect(interpolateRemote(state, 0, FRAME)).toMatchObject({ x: 4, y: 7, animation: 'idle' });
  });

  it('walks to an adjacent received Tile over one step duration (Req 11.3, 11.4)', () => {
    let state = placeRemote({ col: 0, row: 0, direction: 'south' });
    state = receiveRemote(state, { col: 1, row: 0, direction: 'east' }, 0);
    const half = interpolateRemote(state, STEP_MS / 2, STEP_MS / 2);
    expect(half).toMatchObject({ x: 0.5, y: 0, facing: 'east', animation: 'walk' });
    const end = interpolateRemote(half, STEP_MS, STEP_MS / 2);
    expect(end).toMatchObject({ x: 1, y: 0 });
    expect(end.waypoints).toEqual([]);
  });

  it('plays idle facing the last direction after 200 ms without a change (Req 11.4)', () => {
    let state = placeRemote({ col: 0, row: 0, direction: 'south' });
    state = receiveRemote(state, { col: 0, row: 1, direction: 'south' }, 1000);
    expect(interpolateRemote(state, 1000 + REMOTE_IDLE_MS - 1, FRAME).animation).toBe('walk');
    const idle = interpolateRemote(state, 1000 + REMOTE_IDLE_MS, FRAME);
    expect(idle).toMatchObject({ animation: 'idle', facing: 'south' });
  });

  it('never moves more than 1 Tile in one frame, even after a long frame', () => {
    let state = placeRemote({ col: 0, row: 0, direction: 'east' });
    state = receiveRemote(state, { col: 1, row: 0, direction: 'east' }, 0);
    state = receiveRemote(state, { col: 2, row: 0, direction: 'east' }, 10);
    state = receiveRemote(state, { col: 2, row: 1, direction: 'south' }, 20);
    const next = interpolateRemote(state, 5000, 5000);
    expect(Math.hypot(next.x - state.x, next.y - state.y)).toBeLessThanOrEqual(1);
    const { moves, state: last } = run(next, 5000, 7000);
    expect(Math.max(...moves)).toBeLessThanOrEqual(1);
    expect(last).toMatchObject({ x: 2, y: 1 });
  });

  it('follows queued Tiles in order rather than cutting corners', () => {
    let state = placeRemote({ col: 0, row: 0, direction: 'east' });
    state = receiveRemote(state, { col: 1, row: 0, direction: 'east' }, 0);
    state = receiveRemote(state, { col: 1, row: 1, direction: 'south' }, 0);
    const { state: mid } = run(state, 0, 64);
    // Two queued Tiles double the speed; the first corner is reached before turning.
    expect(mid.y).toBe(0);
    expect(mid.x).toBeGreaterThan(0);
  });

  it('places the Avatar directly at a received Tile more than 1 Tile away (Req 11.8)', () => {
    let state = placeRemote({ col: 0, row: 0, direction: 'south' });
    state = receiveRemote(state, { col: 1, row: 0, direction: 'east' }, 0);
    state = interpolateRemote(state, 50, 50);
    const jumped = receiveRemote(state, { col: 6, row: 3, direction: 'north' }, 60);
    expect(jumped).toMatchObject({ x: 6, y: 3, facing: 'north', waypoints: [] });
  });

  it('treats a diagonal jump as more than 1 Tile', () => {
    const state = placeRemote({ col: 0, row: 0, direction: 'south' });
    expect(receiveRemote(state, { col: 1, row: 1, direction: 'south' }, 0)).toMatchObject({
      x: 1,
      y: 1,
    });
  });

  it('only turns the Avatar when the received Tile is unchanged', () => {
    const state = placeRemote({ col: 2, row: 2, direction: 'south' });
    const turned = receiveRemote(state, { col: 2, row: 2, direction: 'west' }, 0);
    expect(turned).toMatchObject({ x: 2, y: 2, facing: 'west', waypoints: [] });
    expect(turned.lastChangeAt).toBe(Number.NEGATIVE_INFINITY);
  });
});
