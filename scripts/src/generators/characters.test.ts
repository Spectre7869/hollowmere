import { beforeAll, describe, expect, it } from 'vitest';
import { HOLLOWMERE_PALETTE, VOID_BLACK } from '@hollowmere/shared';
import {
  AURAS,
  BODY_TYPES,
  CANDLE_FLAME_EFFECT,
  PART_KINDS,
  auraEffectPath,
  bodyDir,
  spawnEffectPath,
  SPAWN_EFFECTS,
} from '../asset-inventory';
import { captureGenerator, type CapturedAssets } from '../capture';
import { checkInventory } from '../check-assets';
import { pixelHex } from '../draw';
import { encodePng, type PixelImage } from '../png';
import { PART_CATALOG_PATH, charactersGenerator } from './characters';
import { FOOT_SHADOW, FLOAT_SHADOW, SHADOW_ALPHA, frameKeys, makeRig } from './character-rig';
import { effectsGenerator } from './effects';

let chars: CapturedAssets;
let fx: CapturedAssets;

beforeAll(async () => {
  chars = await captureGenerator(charactersGenerator);
  fx = await captureGenerator(effectsGenerator);
}, 60_000);

const familyOf = new Map(HOLLOWMERE_PALETTE.map((e) => [e.hex, e.family]));

function colorsOf(img: PixelImage): Set<string> {
  const out = new Set<string>();
  for (let y = 0; y < img.height; y++)
    for (let x = 0; x < img.width; x++) {
      const hex = pixelHex(img, x, y);
      if (hex !== null) out.add(hex);
    }
  return out;
}

/** Rows that hold at least one opaque pixel. */
function opaqueRows(img: PixelImage): number[] {
  const rows: number[] = [];
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      if (img.getPixel(x, y)[3] > 0) {
        rows.push(y);
        break;
      }
    }
  }
  return rows;
}

const frame = (path: string): PixelImage => {
  const img = chars.images.get(path);
  if (!img) throw new Error(`missing ${path}`);
  return img;
};

describe('characters generator', () => {
  it('writes every Body_Type and part frame at 32x32 so the inventory check passes', () => {
    const listing = new Map<string, { width: number; height: number }>();
    for (const [path, img] of [...chars.images, ...fx.images]) {
      listing.set(path, { width: img.width, height: img.height });
    }
    const issues = checkInventory(listing).filter(
      (i) => i.file.startsWith('characters/') || i.file.startsWith('effects/'),
    );
    expect(issues).toEqual([]);
    for (const [path, img] of chars.images) {
      expect([path, img.width, img.height]).toEqual([path, 32, 32]);
    }
  });

  it('gives every Body_Type frame a void-black foot shadow at alpha 64-96', () => {
    for (const body of BODY_TYPES) {
      const floating = body === 'bedsheet';
      const shadow = floating ? FLOAT_SHADOW : FOOT_SHADOW;
      for (const key of frameKeys()) {
        const img = frame(`${bodyDir(body)}/${key.direction}-${key.animation}-${key.frame}.png`);
        // the bottom shadow row is never covered by the character
        const [y, x0, x1] = shadow[shadow.length - 1] as readonly [number, number, number];
        for (let x = x0; x <= x1; x++) {
          expect(img.getPixel(x, y)[3]).toBe(SHADOW_ALPHA);
          expect(pixelHex(img, x, y)).toBe(VOID_BLACK);
        }
        expect(SHADOW_ALPHA).toBeGreaterThanOrEqual(64);
        expect(SHADOW_ALPHA).toBeLessThanOrEqual(96);
      }
    }
  });

  it('keeps parts on the body frame origin: headwear on the head, outfits below it', () => {
    for (const kind of ['outfits', 'headwear'] as const) {
      for (const entry of (chars.json.get(PART_CATALOG_PATH) as Catalog)[kind]) {
        for (const body of BODY_TYPES) {
          for (const key of frameKeys()) {
            const rig = makeRig(key);
            const img = frame(
              `${entry.path}/${bodyDir(body).split('/').pop()}/${key.direction}-${key.animation}-${key.frame}.png`,
            );
            const rows = opaqueRows(img);
            expect(rows.length).toBeGreaterThan(0);
            if (kind === 'headwear') {
              expect(Math.max(...rows)).toBeLessThanOrEqual(rig.head.y + rig.head.h);
            } else {
              expect(Math.min(...rows)).toBeGreaterThanOrEqual(rig.torso.y - 4);
              expect(Math.max(...rows)).toBeLessThanOrEqual(rig.ground + 1);
            }
          }
        }
      }
    }
  });

  it('moves a part with the body bob, pixel for pixel', () => {
    // walk frame 1 lifts the head and torso by one pixel against walk frame 0
    for (const body of BODY_TYPES) {
      const seg = bodyDir(body).split('/').pop();
      // compare bottom rows: tall hats may clip at the top edge of the frame
      const bottom = (path: string): number => Math.max(...opaqueRows(frame(path)));
      const hat = (f: number): string => `characters/headwear/top-hat/${seg}/down-walk-${f}.png`;
      expect(bottom(hat(1))).toBe(bottom(hat(0)) - 1);
      const shirt = (f: number): string => `characters/outfits/hoodie/${seg}/down-walk-${f}.png`;
      expect(Math.min(...opaqueRows(frame(shirt(1))))).toBe(
        Math.min(...opaqueRows(frame(shirt(0)))) - 1,
      );
      const head0 = makeRig({ direction: 'down', animation: 'walk', frame: 0 }).head.y;
      const head1 = makeRig({ direction: 'down', animation: 'walk', frame: 1 }).head.y;
      expect(head1).toBe(head0 - 1);
    }
  });

  it('lists every part on disk in the catalog, with at least 6 per kind and 6+ tints', () => {
    const catalog = chars.json.get(PART_CATALOG_PATH) as Catalog;
    expect(catalog.bodies.map((b) => b.id)).toEqual([...BODY_TYPES]);
    for (const kind of PART_KINDS) {
      const onDisk = new Set(
        [...chars.images.keys()]
          .filter((p) => p.startsWith(`characters/${kind}/`))
          .map((p) => p.split('/')[2]),
      );
      const listed = catalog[kind].map((p) => p.id);
      expect(new Set(listed)).toEqual(onDisk);
      expect(listed.length).toBeGreaterThanOrEqual(6);
      for (const p of catalog[kind]) expect(p.path).toBe(`characters/${kind}/${p.id}`);
    }
    expect(catalog.tints.length).toBeGreaterThanOrEqual(6);
    for (const t of catalog.tints) {
      expect(familyOf.has(t.hex)).toBe(true);
      const families = new Set(t.ramp.map((h) => familyOf.get(h)));
      expect(families.size).toBe(1);
    }
    expect(catalog.auras.map((a) => a.id)).toEqual([...AURAS]);
    expect(catalog.effects.map((e) => e.id)).toEqual([...SPAWN_EFFECTS]);
  });

  it('describes each effect sheet as a strip of 32x32 frames matching the file', () => {
    const catalog = chars.json.get(PART_CATALOG_PATH) as Catalog;
    for (const sheet of [...catalog.auras, ...catalog.effects]) {
      const img = fx.images.get(sheet.path);
      expect(img, sheet.path).toBeDefined();
      expect([img?.width, img?.height]).toEqual([sheet.frames * 32, 32]);
    }
    expect(catalog.auras.find((a) => a.id === 'none')?.path).toBe(auraEffectPath('none'));
    expect(colorsOf(fx.images.get(auraEffectPath('none')) as PixelImage).size).toBe(0);
    for (const e of SPAWN_EFFECTS) {
      const sheet = catalog.effects.find((s) => s.id === e);
      expect(sheet?.path).toBe(spawnEffectPath(e));
      expect(sheet?.durationMs).toBeGreaterThan(0);
    }
  });

  it('keeps reserved meaning colors out: candle orange only on the Active_Speaker flame, ghostly cyan only on spirits', () => {
    const spiritAllowed = (path: string): boolean =>
      path.startsWith('characters/bodies/headless-gentleman/') ||
      path === auraEffectPath('wisps') ||
      path === auraEffectPath('coldMist');
    for (const [path, img] of [...chars.images, ...fx.images]) {
      if (path === CANDLE_FLAME_EFFECT) continue; // checked in effects.test.ts
      for (const hex of colorsOf(img)) {
        const family = familyOf.get(hex);
        expect([path, family === 'candle']).toEqual([path, false]);
        if (!spiritAllowed(path)) expect([path, family === 'spirit']).toEqual([path, false]);
      }
    }
  });

  it('is deterministic: two runs produce byte-identical files', async () => {
    const again = await captureGenerator(charactersGenerator);
    const fxAgain = await captureGenerator(effectsGenerator);
    const bytes = (m: Map<string, PixelImage>): Map<string, string> =>
      new Map(
        [...m].map(([p, img]) => {
          const png = encodePng(img);
          return [p, png.ok ? png.value.toString('base64') : 'bad'];
        }),
      );
    expect(bytes(again.images)).toEqual(bytes(chars.images));
    expect(bytes(fxAgain.images)).toEqual(bytes(fx.images));
    expect(again.json).toEqual(chars.json);
  }, 60_000);
});

interface Catalog {
  bodies: Array<{ id: string; path: string }>;
  outfits: Array<{ id: string; path: string }>;
  headwear: Array<{ id: string; path: string }>;
  accessories: Array<{ id: string; path: string }>;
  tints: Array<{ id: string; hex: string; ramp: string[] }>;
  auras: Array<{ id: string; path: string; frames: number }>;
  effects: Array<{ id: string; path: string; frames: number; durationMs?: number }>;
}
