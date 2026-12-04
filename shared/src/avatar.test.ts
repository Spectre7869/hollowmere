import { describe, expect, it } from 'vitest';
import {
  AURAS,
  AVATAR_PARTS,
  BODY_TYPES,
  deserializeAvatar,
  isAllowedTint,
  isValidAvatarConfig,
  parsePartCatalog,
  randomAvatarConfig,
  serializeAvatar,
  validateAvatarConfig,
  type AvatarConfig,
  type PartCatalog,
} from './avatar';
import type { RandomSource } from './spawn';

const catalog: PartCatalog = {
  bodies: BODY_TYPES,
  outfits: ['office-cardigan', 'hoodie', 'blazer', 'lab-coat', 'sweater-vest', 'overalls'],
  headwear: ['witch-hat', 'top-hat', 'beanie', 'headphones', 'pumpkin-cap', 'none'],
  accessories: ['lantern', 'coffee-mug', 'laptop', 'scarf', 'badge', 'none'],
  tints: ['moss-green', 'bruised-purple', 'water-blue', 'pumpkin', 'bone-white', 'ghostly-cyan'],
  auras: AURAS,
};

const config: AvatarConfig = {
  body: 'plagueDoctor',
  outfit: 'hoodie',
  head: 'top-hat',
  accessory: 'lantern',
  tint: 'moss-green',
  aura: 'coldMist',
};

const seq = (...values: number[]): RandomSource => {
  let i = 0;
  return { next: () => values[i++ % values.length] as number };
};

describe('serializeAvatar', () => {
  it('writes all six parts in canonical order', () => {
    expect(serializeAvatar(config)).toBe(
      '{"body":"plagueDoctor","outfit":"hoodie","head":"top-hat","accessory":"lantern","tint":"moss-green","aura":"coldMist"}',
    );
  });

  it('ignores input key order and extra properties', () => {
    const shuffled = {
      aura: 'coldMist',
      tint: 'moss-green',
      extra: 1,
      accessory: 'lantern',
      head: 'top-hat',
      outfit: 'hoodie',
      body: 'plagueDoctor',
    } as unknown as AvatarConfig;
    expect(serializeAvatar(shuffled)).toBe(serializeAvatar(config));
  });
});

describe('deserializeAvatar', () => {
  it('round-trips a valid config byte for byte', () => {
    const s = serializeAvatar(config);
    const r = deserializeAvatar(s, catalog);
    expect(r).toEqual({ ok: true, value: config });
    if (r.ok) expect(serializeAvatar(r.value)).toBe(s);
  });

  it('rejects invalid JSON', () => {
    expect(deserializeAvatar('{"body":', catalog)).toMatchObject({
      ok: false,
      error: { field: 'avatarConfig' },
    });
    expect(deserializeAvatar('', catalog).ok).toBe(false);
  });

  it.each(['null', '[]', '"bedsheet"', '42'])('rejects non-object JSON %s', (s) => {
    expect(deserializeAvatar(s, catalog)).toMatchObject({
      ok: false,
      error: { field: 'avatarConfig' },
    });
  });

  it.each(AVATAR_PARTS)('rejects a config missing %s, naming the part', (part) => {
    const partial: Record<string, unknown> = { ...config };
    delete partial[part];
    expect(deserializeAvatar(JSON.stringify(partial), catalog)).toMatchObject({
      ok: false,
      error: { field: part },
    });
  });

  it.each(AVATAR_PARTS)('rejects an unknown %s id, naming the part', (part) => {
    const bad = { ...config, [part]: 'no-such-part' };
    expect(deserializeAvatar(JSON.stringify(bad), catalog)).toMatchObject({
      ok: false,
      error: { field: part },
    });
  });

  it('rejects non-string part values', () => {
    const bad = { ...config, outfit: 3 };
    expect(deserializeAvatar(JSON.stringify(bad), catalog)).toMatchObject({
      ok: false,
      error: { field: 'outfit' },
    });
  });

  it('rejects unexpected extra fields', () => {
    const bad = { ...config, hat: 'top-hat' };
    expect(deserializeAvatar(JSON.stringify(bad), catalog)).toMatchObject({
      ok: false,
      error: { field: 'avatarConfig' },
    });
  });

  it('rejects ids that exist only for another part', () => {
    const bad = { ...config, outfit: 'lantern' };
    expect(deserializeAvatar(JSON.stringify(bad), catalog).ok).toBe(false);
  });

  it('rejects a reserved candle tint even if a hand-built catalog lists it', () => {
    const loose: PartCatalog = { ...catalog, tints: [...catalog.tints, 'candle-orange'] };
    const bad = { ...config, tint: 'candle-orange' };
    expect(deserializeAvatar(JSON.stringify(bad), loose)).toMatchObject({
      ok: false,
      error: { field: 'tint' },
    });
  });
});

describe('isValidAvatarConfig', () => {
  it('accepts a valid config and rejects invalid values', () => {
    expect(isValidAvatarConfig(config, catalog)).toBe(true);
    expect(isValidAvatarConfig({ ...config, aura: 'fire' }, catalog)).toBe(false);
    expect(isValidAvatarConfig(null, catalog)).toBe(false);
    expect(isValidAvatarConfig('x', catalog)).toBe(false);
  });

  it('agrees with validateAvatarConfig', () => {
    expect(validateAvatarConfig(config, catalog)).toEqual({ ok: true, value: config });
  });
});

describe('isAllowedTint', () => {
  it('allows palette ids outside the candle family', () => {
    expect(isAllowedTint('moss-green')).toBe(true);
    expect(isAllowedTint('ghostly-cyan')).toBe(true);
  });

  it('rejects candle-family ids, hex values, and unknown ids', () => {
    for (const id of ['candle-orange', 'candle-amber', 'flame-yellow', 'ember-red']) {
      expect(isAllowedTint(id)).toBe(false);
    }
    expect(isAllowedTint('#5a9a3e')).toBe(false);
    expect(isAllowedTint('MOSS_GREEN')).toBe(false);
    expect(isAllowedTint(7)).toBe(false);
  });
});

describe('parsePartCatalog', () => {
  const json = {
    version: 1,
    bodies: BODY_TYPES.map((id) => ({ id, frames: 8 })),
    outfits: catalog.outfits,
    headwear: catalog.headwear.map((id) => ({ id })),
    accessories: catalog.accessories,
    tints: catalog.tints,
    auras: [...AURAS],
  };

  it('accepts id strings or { id } entries and ignores other keys', () => {
    const r = parsePartCatalog(json);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.bodies).toEqual([...BODY_TYPES]);
      expect(r.value.headwear).toEqual(catalog.headwear);
      expect(Object.keys(r.value)).toEqual([
        'bodies',
        'outfits',
        'headwear',
        'accessories',
        'tints',
        'auras',
      ]);
    }
  });

  it('round-trips through JSON text', () => {
    const r = parsePartCatalog(JSON.parse(JSON.stringify(json)));
    expect(r.ok).toBe(true);
  });

  it('rejects a non-object catalog', () => {
    expect(parsePartCatalog(null)).toMatchObject({ ok: false, error: { field: 'catalog' } });
    expect(parsePartCatalog([])).toMatchObject({ ok: false, error: { field: 'catalog' } });
  });

  it.each([
    ['missing list', { ...json, outfits: undefined }, 'outfits'],
    ['empty list', { ...json, accessories: [] }, 'accessories'],
    ['duplicate id', { ...json, outfits: ['hoodie', 'hoodie'] }, 'outfits'],
    ['empty id', { ...json, headwear: [''] }, 'headwear'],
    ['unknown body', { ...json, bodies: ['mummy'] }, 'bodies'],
    ['unknown aura', { ...json, auras: ['fire'] }, 'auras'],
    ['non-palette tint', { ...json, tints: ['#ffffff'] }, 'tints'],
    ['reserved tint', { ...json, tints: ['candle-orange'] }, 'tints'],
  ])('rejects a %s', (_label, value, field) => {
    expect(parsePartCatalog(value)).toMatchObject({ ok: false, error: { field } });
  });
});

describe('randomAvatarConfig', () => {
  it('produces a valid config for a range of rng values', () => {
    for (const v of [0, 0.1, 0.5, 0.999999]) {
      const c = randomAvatarConfig(seq(v), catalog);
      expect(isValidAvatarConfig(c, catalog)).toBe(true);
    }
  });

  it('draws one value per part in canonical order', () => {
    const c = randomAvatarConfig(seq(0, 0.99, 0, 0.99, 0, 0.99), catalog);
    expect(c).toEqual({
      body: 'bedsheet',
      outfit: 'overalls',
      head: 'witch-hat',
      accessory: 'none',
      tint: 'moss-green',
      aura: 'bats',
    });
  });

  it('clamps out-of-contract rng values to a valid index', () => {
    for (const v of [1, -0.5, Number.NaN, Infinity]) {
      expect(isValidAvatarConfig(randomAvatarConfig(seq(v), catalog), catalog)).toBe(true);
    }
  });

  it('throws on an empty catalog list', () => {
    expect(() => randomAvatarConfig(seq(0), { ...catalog, outfits: [] })).toThrow(RangeError);
  });
});
