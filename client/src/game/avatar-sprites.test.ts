import { describe, expect, it } from 'vitest';
import { serializeAvatar, type AvatarConfig } from '@hollowmere/shared';
import { DIRECTIONS } from '../avatar/avatar-catalog';
import type { DrawTarget } from '../avatar/avatar-render';
import { realCatalog } from '../avatar/test-catalog';
import {
  animationFrame,
  auraFor,
  defaultAvatarConfig,
  effectStripFrame,
  lookFromPresence,
  offsetTarget,
  sheetFrameName,
  sheetFramePlan,
  sheetImagePaths,
  sheetKey,
  sheetLayout,
  spriteDirection,
} from './avatar-sprites';

const catalog = realCatalog();

const LOOK: AvatarConfig = {
  body: 'vampire',
  outfit: 'button-shirt',
  head: 'witch-hat',
  accessory: 'coffee-mug',
  tint: catalog.parts.tints[2]!,
  aura: 'greenGlow',
};

describe('lookFromPresence', () => {
  it('reads the serialized Avatar_Config of a Presence', () => {
    expect(lookFromPresence(serializeAvatar(LOOK), catalog)).toEqual(LOOK);
  });

  it('shows the default look for an empty or invalid value', () => {
    const fallback = defaultAvatarConfig(catalog);
    expect(lookFromPresence('', catalog)).toEqual(fallback);
    expect(lookFromPresence('{"body":"nope"}', catalog)).toEqual(fallback);
    expect(lookFromPresence(serializeAvatar({ ...LOOK, outfit: 'nope' }), catalog)).toEqual(
      fallback,
    );
  });
});

describe('look sheets', () => {
  it('maps every Presence facing to a sprite direction', () => {
    expect(['north', 'south', 'west', 'east'].map((f) => spriteDirection(f as never))).toEqual([
      'up',
      'down',
      'left',
      'right',
    ]);
  });

  it('keys sheets by look without the Aura, so Aura changes reuse the sheet', () => {
    expect(sheetKey({ ...LOOK, aura: 'bats' })).toBe(sheetKey(LOOK));
    expect(sheetKey({ ...LOOK, tint: catalog.parts.tints[0]! })).not.toBe(sheetKey(LOOK));
  });

  it('lays out one non-overlapping 32×32 cell per direction × animation frame', () => {
    const layout = sheetLayout(catalog);
    const { idle, walk } = catalog.animations;
    expect(layout.frames).toHaveLength(DIRECTIONS.length * (idle.frames + walk.frames));
    const names = new Set(layout.frames.map((f) => f.name));
    const cells = new Set(layout.frames.map((f) => `${f.x},${f.y}`));
    expect(names.size).toBe(layout.frames.length);
    expect(cells.size).toBe(layout.frames.length);
    for (const f of layout.frames) {
      expect(f.name).toBe(sheetFrameName(f.direction, f.animation, f.frame));
      expect(f.x + catalog.frameSize).toBeLessThanOrEqual(layout.width);
      expect(f.y + catalog.frameSize).toBeLessThanOrEqual(layout.height);
    }
  });

  it('bakes body, outfit, accessory, and headwear into each frame, tinting the outfit, but not the Aura', () => {
    const plan = sheetFramePlan(catalog, LOOK, { direction: 'left', animation: 'walk', frame: 3 });
    expect(plan.map((d) => d.layer)).toEqual(['body', 'outfit', 'accessory', 'headwear']);
    expect(plan.every((d) => d.path.endsWith('left-walk-3.png'))).toBe(true);
    expect(plan.find((d) => d.layer === 'outfit')!.tint).toBe(LOOK.tint);
    const paths = sheetImagePaths(catalog, LOOK);
    expect(paths.some((p) => p.startsWith('effects/'))).toBe(false);
    expect(paths).toHaveLength(4 * DIRECTIONS.length * (2 + 4));
  });

  it('finds the Aura strip and its layer', () => {
    expect(auraFor(catalog, LOOK)).toMatchObject({ id: 'greenGlow', layer: 'under' });
    expect(auraFor(catalog, { ...LOOK, aura: 'bats' })).toMatchObject({ layer: 'over' });
  });

  it('loops walk and idle frames at the catalog rates', () => {
    expect(animationFrame(catalog, 'walk', 0)).toBe(0);
    expect(animationFrame(catalog, 'walk', 125)).toBe(1);
    expect(animationFrame(catalog, 'walk', 500)).toBe(0);
    expect(animationFrame(catalog, 'idle', 500)).toBe(1);
  });
});

describe('effectStripFrame', () => {
  it('shows frame min(frames - 1, floor(progress * frames))', () => {
    expect(effectStripFrame(0, 8)).toBe(0);
    expect(effectStripFrame(0.124, 8)).toBe(0);
    expect(effectStripFrame(0.125, 8)).toBe(1);
    expect(effectStripFrame(0.99, 8)).toBe(7);
    expect(effectStripFrame(1, 8)).toBe(7);
    expect(effectStripFrame(Number.NaN, 8)).toBe(0);
  });

  it('lists the 8-frame spawn and despawn strips in the catalog', () => {
    expect(catalog.effects.map((e) => [e.id, e.frames])).toEqual([
      ['rise-from-grave', 8],
      ['fade-in', 8],
      ['dissolve-into-mist', 8],
    ]);
  });
});

describe('offsetTarget', () => {
  it('shifts clears and draws into one sheet cell', () => {
    const calls: unknown[][] = [];
    const target: DrawTarget<string> = {
      imageSmoothingEnabled: true,
      clearRect: (...a) => calls.push(['clear', ...a]),
      drawImage: (...a) => calls.push(['draw', ...a]),
    };
    const shifted = offsetTarget(target, 64, 32);
    shifted.imageSmoothingEnabled = false;
    shifted.clearRect(0, 0, 32, 32);
    shifted.drawImage('img', 0, 0, 32, 32, 0, 0, 32, 32);
    expect(target.imageSmoothingEnabled).toBe(false);
    expect(calls).toEqual([
      ['clear', 64, 32, 32, 32],
      ['draw', 'img', 0, 0, 32, 32, 64, 32, 32, 32],
    ]);
  });
});
