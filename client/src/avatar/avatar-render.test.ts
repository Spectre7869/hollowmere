import catalogText from '../../../assets/characters/part-catalog.json?raw';
import { describe, expect, it } from 'vitest';
import type { AvatarConfig } from '@hollowmere/shared';
import { customizerReducer, initialCustomizerState } from '../arrival/customizer-state';
import { parseAvatarRenderCatalog } from './avatar-catalog';
import {
  applyTintSwap,
  buildLayerPlan,
  drawLayerPlan,
  idleImagePaths,
  idleSelection,
  loopFrameAt,
  neighborImagePaths,
  rgbKey,
  tintSwapFor,
  type DrawTarget,
  type LayerDraw,
} from './avatar-render';
import { realCatalog } from './test-catalog';

const catalog = realCatalog();

const LOOK: AvatarConfig = {
  body: 'plagueDoctor',
  outfit: 'hoodie',
  head: 'top-hat',
  accessory: 'scarf',
  tint: 'magenta',
  aura: 'wisps',
};

const idle0 = { direction: 'down', animation: 'idle', frame: 0, auraFrame: 0 } as const;

describe('parseAvatarRenderCatalog', () => {
  it('reads the generated catalog with the counts the customizer offers (Req 3.2)', () => {
    expect(catalog.bodies).toHaveLength(8);
    expect(catalog.outfits.length).toBeGreaterThanOrEqual(6);
    expect(catalog.headwear.length).toBeGreaterThanOrEqual(6);
    expect(catalog.accessories.length).toBeGreaterThanOrEqual(6);
    expect(catalog.tints.length).toBeGreaterThanOrEqual(6);
    expect(catalog.auras.map((a) => a.id)).toEqual([
      'none',
      'wisps',
      'embers',
      'coldMist',
      'greenGlow',
      'bats',
    ]);
  });

  it('rejects a catalog with a malformed layer order, tint ramp, or aura', () => {
    const raw = JSON.parse(catalogText) as Record<string, unknown> & { tints: object[] };
    expect(parseAvatarRenderCatalog(raw).ok).toBe(true);
    expect(parseAvatarRenderCatalog({ ...raw, layerOrder: ['body'] }).ok).toBe(false);
    const badTints = raw.tints.map((t) => ({ ...t, ramp: ['#000000'] }));
    expect(parseAvatarRenderCatalog({ ...raw, tints: badTints }).ok).toBe(false);
    expect(parseAvatarRenderCatalog({ ...raw, auras: [{ id: 'bats' }] }).ok).toBe(false);
  });
});

describe('buildLayerPlan', () => {
  it('draws aura-under, body, outfit, accessory, headwear, aura-over in catalog order', () => {
    const plan = buildLayerPlan(LOOK, catalog, idle0);
    expect(plan.map((d) => [d.layer, d.path, d.tint])).toEqual([
      ['body', 'characters/bodies/plague-doctor/down-idle-0.png', null],
      ['outfit', 'characters/outfits/hoodie/plague-doctor/down-idle-0.png', 'magenta'],
      ['accessory', 'characters/accessories/scarf/plague-doctor/down-idle-0.png', null],
      ['headwear', 'characters/headwear/top-hat/plague-doctor/down-idle-0.png', null],
      ['aura-over', 'effects/auras/wisps.png', null],
    ]);
  });

  it('puts green glow under the body and picks the aura sheet frame', () => {
    const plan = buildLayerPlan({ ...LOOK, aura: 'greenGlow' }, catalog, {
      ...idle0,
      auraFrame: 3,
    });
    expect(plan[0]).toMatchObject({ layer: 'aura-under', path: 'effects/auras/green-glow.png' });
    expect(plan[0]).toMatchObject({ sx: 96, sy: 0, sw: 32, sh: 32 });
  });

  it('limits thumbnails to the requested layers', () => {
    const plan = buildLayerPlan(LOOK, catalog, idle0, ['body', 'head']);
    expect(plan.map((d) => d.layer)).toEqual(['body', 'headwear']);
  });

  it('follows a selection change straight into the plan (Req 3.1, 3.3)', () => {
    const parts = catalog.parts;
    let state = initialCustomizerState({ displayName: 'Mort', avatarConfig: LOOK }, parts, {
      next: () => 0,
    });
    state = customizerReducer(parts, state, { type: 'select', part: 'body', id: 'witch' });
    state = customizerReducer(parts, state, { type: 'select', part: 'outfit', id: 'cape' });
    state = customizerReducer(parts, state, { type: 'select', part: 'tint', id: 'dusk-blue' });
    const plan = buildLayerPlan(state.config, catalog, idleSelection(catalog, state.config, 600));
    // Idle runs at 2 fps, so 600 ms is frame 1; wisps run at 8 fps, so frame 4.
    expect(plan.map((d) => d.path)).toEqual([
      'characters/bodies/witch/down-idle-1.png',
      'characters/outfits/cape/witch/down-idle-1.png',
      'characters/accessories/scarf/witch/down-idle-1.png',
      'characters/headwear/top-hat/witch/down-idle-1.png',
      'effects/auras/wisps.png',
    ]);
    expect(plan[1]?.tint).toBe('dusk-blue');
    expect(plan[4]?.sx).toBe(4 * 32);
  });
});

describe('animation timing and preload sets', () => {
  it('loops frames at the given rate', () => {
    expect([0, 499, 500, 999, 1000].map((t) => loopFrameAt(t, 2, 2))).toEqual([0, 0, 1, 1, 0]);
    expect(loopFrameAt(5000, 1, 0)).toBe(0);
    expect(loopFrameAt(-1, 4, 8)).toBe(0);
  });

  it('lists each idle image once, and every one-change neighbor', () => {
    const own = idleImagePaths(catalog, LOOK);
    expect(own).toHaveLength(4 * 2 + 1);
    const near = neighborImagePaths(catalog, LOOK);
    for (const p of own) expect(near).toContain(p);
    expect(near).toContain('characters/bodies/bedsheet/down-idle-0.png');
    expect(near).toContain('characters/outfits/robe/plague-doctor/down-idle-1.png');
    expect(near).toContain('effects/auras/bats.png');
    expect(new Set(near).size).toBe(near.length);
  });
});

describe('tint swap', () => {
  it('maps the neutral ramp to the tint ramp and keeps alpha and other colors', () => {
    const swap = tintSwapFor(catalog, 'magenta');
    expect(swap).not.toBeNull();
    // slate (#444a5a) -> plum-deep (#4b1e52); bone-white untouched; transparent untouched.
    const px = new Uint8ClampedArray([
      0x44, 0x4a, 0x5a, 255, 0xfb, 0xf7, 0xec, 255, 0x44, 0x4a, 0x5a, 0, 0xc6, 0xcc, 0xd8, 80,
    ]);
    applyTintSwap(px, swap!);
    expect([...px]).toEqual([
      0x4b, 0x1e, 0x52, 255, 0xfb, 0xf7, 0xec, 255, 0x44, 0x4a, 0x5a, 0, 0xb4, 0x4a, 0xab, 80,
    ]);
  });

  it('needs no swap for the neutral tint or an unknown one', () => {
    expect(tintSwapFor(catalog, 'chrome')).toBeNull();
    expect(tintSwapFor(catalog, 'nope')).toBeNull();
    expect(rgbKey(1, 2, 3)).toBe(0x010203);
  });
});

describe('drawLayerPlan', () => {
  function target() {
    const calls: unknown[][] = [];
    const t: DrawTarget<string> & { calls: unknown[][] } = {
      imageSmoothingEnabled: true,
      calls,
      clearRect: (...a) => calls.push(['clear', ...a]),
      drawImage: (...a) => calls.push(['draw', ...a]),
    };
    return t;
  }
  const plan = buildLayerPlan(LOOK, catalog, idle0);
  const name = (d: LayerDraw) => `${d.path}|${d.tint ?? ''}`;

  it('draws every layer in order at an integer scale with smoothing off', () => {
    const t = target();
    expect(drawLayerPlan(t, plan, name, 32, 5)).toBe(true);
    expect(t.imageSmoothingEnabled).toBe(false);
    expect(t.calls[0]).toEqual(['clear', 0, 0, 160, 160]);
    expect(t.calls.slice(1).map((c) => c[1])).toEqual(plan.map(name));
    expect(t.calls[1]).toEqual(['draw', name(plan[0]!), 0, 0, 32, 32, 0, 0, 160, 160]);
  });

  it('draws nothing while any layer is still loading', () => {
    const t = target();
    const missing = (d: LayerDraw) => (d.layer === 'headwear' ? undefined : name(d));
    expect(drawLayerPlan(t, plan, missing, 32, 5)).toBe(false);
    expect(t.calls).toEqual([]);
  });
});
