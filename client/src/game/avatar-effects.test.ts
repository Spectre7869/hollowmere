import { describe, expect, it } from 'vitest';
import { TILE_SIZE, type GameMap } from '@hollowmere/shared';
import {
  chooseSpawnEffect,
  EFFECT_DURATION_MS,
  effectFrame,
  MAX_DESPAWN_EFFECT_MS,
  MAX_SPAWN_EFFECT_MS,
  MIN_SPAWN_EFFECT_MS,
  shouldDissolve,
  spawnEffectForTile,
  SPAWN_POSE,
  type SpawnDecision,
} from './avatar-effects';

const empty = (n: number): number[] => new Array<number>(n).fill(0);

/** 20×10 Map: Pumpkin Patch (spawn) at cols 0–4, Lobby at cols 5–9, Open Office at 10–14. */
const map: GameMap = {
  width: 20,
  height: 10,
  tileSize: 32,
  layers: {
    floor: empty(200),
    walls: empty(200),
    objects: empty(200),
    aboveAvatar: empty(200),
    effects: empty(200),
  },
  objects: [],
  areas: [
    { name: 'Pumpkin Patch', type: 'spawn', col: 0, row: 0, w: 5, h: 10 },
    { name: 'Lobby', type: 'public', col: 5, row: 0, w: 5, h: 10 },
    { name: 'Open Office', type: 'public', col: 10, row: 0, w: 5, h: 10 },
  ],
};

/** A camera view covering cols 0–9 of every row. */
const view = { x: 0, y: 0, width: 10 * TILE_SIZE, height: 10 * TILE_SIZE };

const decision = (over: Partial<SpawnDecision> = {}): SpawnDecision => ({
  map,
  tile: { col: 2, row: 3 },
  local: false,
  spawnedAt: 1000,
  viewerSince: 500,
  view,
  ...over,
});

describe('spawnEffectForTile', () => {
  it('rises from a grave in the Pumpkin Patch and fades in in the Lobby', () => {
    expect(spawnEffectForTile(map, { col: 2, row: 3 })).toBe('rise-from-grave');
    expect(spawnEffectForTile(map, { col: 6, row: 3 })).toBe('fade-in');
  });

  it('has no effect in other Areas or outside every Area', () => {
    expect(spawnEffectForTile(map, { col: 12, row: 3 })).toBeNull();
    expect(spawnEffectForTile(map, { col: 17, row: 3 })).toBeNull();
  });
});

describe('chooseSpawnEffect', () => {
  it('plays for a remote entry seen live with the spawn Tile in view', () => {
    expect(chooseSpawnEffect(decision())).toBe('rise-from-grave');
    expect(chooseSpawnEffect(decision({ tile: { col: 7, row: 1 } }))).toBe('fade-in');
  });

  it('counts a Tile partly inside the view as in view', () => {
    const partial = { ...view, x: 2 * TILE_SIZE + 31 };
    expect(chooseSpawnEffect(decision({ view: partial }))).toBe('rise-from-grave');
  });

  it('skips when the spawn Tile is outside the viewport at spawn time', () => {
    const elsewhere = { ...view, x: 3 * TILE_SIZE };
    expect(chooseSpawnEffect(decision({ view: elsewhere }))).toBeNull();
  });

  it('skips for a late viewer whose World started after the entry', () => {
    expect(chooseSpawnEffect(decision({ spawnedAt: 400, viewerSince: 500 }))).toBeNull();
  });

  it('skips for Presences already present at join or kept through a reconnect', () => {
    expect(chooseSpawnEffect(decision({ spawnedAt: null }))).toBeNull();
  });

  it('always plays for the arriving local User, even when replayed to a new World', () => {
    const local = decision({
      local: true,
      spawnedAt: 100,
      viewerSince: 500,
      view: { ...view, x: 9999 },
    });
    expect(chooseSpawnEffect(local)).toBe('rise-from-grave');
    expect(chooseSpawnEffect({ ...local, spawnedAt: null })).toBeNull();
  });
});

describe('shouldDissolve', () => {
  const at = (x: number) => ({ x, y: 0, width: TILE_SIZE, height: TILE_SIZE });
  it('dissolves an Avatar with any part in view and removes others at once', () => {
    expect(shouldDissolve(at(0), view)).toBe(true);
    expect(shouldDissolve(at(view.width - 1), view)).toBe(true);
    expect(shouldDissolve(at(view.width), view)).toBe(false);
  });
});

describe('effectFrame', () => {
  it('uses spawn durations of 500–2000 ms and a despawn within 1.5 s', () => {
    for (const effect of ['rise-from-grave', 'fade-in'] as const) {
      expect(EFFECT_DURATION_MS[effect]).toBeGreaterThanOrEqual(MIN_SPAWN_EFFECT_MS);
      expect(EFFECT_DURATION_MS[effect]).toBeLessThanOrEqual(MAX_SPAWN_EFFECT_MS);
    }
    expect(EFFECT_DURATION_MS['dissolve-into-mist']).toBeLessThanOrEqual(MAX_DESPAWN_EFFECT_MS);
  });

  it('rises out of the ground, cropped at the Tile bottom, and ends fully drawn on the Tile', () => {
    const start = effectFrame('rise-from-grave', 0);
    expect(start).toMatchObject({ offsetY: TILE_SIZE, cropBottom: TILE_SIZE, done: false });
    const mid = effectFrame('rise-from-grave', EFFECT_DURATION_MS['rise-from-grave'] / 2);
    expect(mid.offsetY).toBeGreaterThan(0);
    expect(mid.offsetY).toBeLessThan(TILE_SIZE);
    expect(effectFrame('rise-from-grave', EFFECT_DURATION_MS['rise-from-grave'])).toEqual({
      progress: 1,
      alpha: 1,
      offsetY: 0,
      cropBottom: null,
      done: true,
    });
  });

  it('fades in from transparent to fully drawn', () => {
    expect(effectFrame('fade-in', 0).alpha).toBe(0);
    expect(effectFrame('fade-in', 400).alpha).toBeCloseTo(0.5);
    expect(effectFrame('fade-in', 5000)).toMatchObject({ alpha: 1, offsetY: 0, done: true });
  });

  it('dissolves to transparent while drifting up', () => {
    const end = effectFrame('dissolve-into-mist', EFFECT_DURATION_MS['dissolve-into-mist']);
    expect(end.alpha).toBe(0);
    expect(end.offsetY).toBeLessThan(0);
    expect(end.done).toBe(true);
    expect(effectFrame('dissolve-into-mist', 0)).toMatchObject({ alpha: 1, done: false });
  });

  it('clamps negative or invalid elapsed times', () => {
    expect(effectFrame('fade-in', -50).progress).toBe(0);
    expect(effectFrame('fade-in', Number.NaN).done).toBe(true);
  });

  it('ends spawns idle facing down', () => {
    expect(SPAWN_POSE).toEqual({ facing: 'south', animation: 'idle' });
  });
});
