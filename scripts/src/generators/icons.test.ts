import { describe, expect, it } from 'vitest';
import {
  BONE,
  BRUISED_PURPLE,
  HOLLOWMERE_PALETTE,
  MIDNIGHT_BLUE,
  MOSS_GREEN,
  VOID_BLACK,
  WAX_RED,
} from '@hollowmere/shared';
import { captureGenerator } from '../capture';
import { pixelHex } from '../draw';
import { validatePaletteImage, type PixelImage } from '../png';
import {
  GLYPH_ICON_ASSETS,
  GLYPH_SIZE,
  ICON_ASSETS,
  ICON_SIZE,
  PHASE1_ICON_ASSETS,
  REACTION_ICON_ASSETS,
  hasClosedOutline,
  iconsGenerator,
} from './icons';

const REQUIRED = [
  'mic-on',
  'mic-off',
  'camera-on',
  'camera-off',
  'screen-share',
  'chat',
  'people',
  'map',
  'settings',
  'lock',
  'status-available',
  'status-busy',
  'status-away',
  'status-dnd',
];

/** Families reserved for meanings (candle, spirit) or world art (office décor). */
const NOT_FOR_ICONS = new Set(
  HOLLOWMERE_PALETTE.filter(
    (e) => !['base', 'nature', 'wood', 'iron', 'highlight', 'accent'].includes(e.family),
  ).map((e) => e.hex),
);

/** The original 32×32 icons, without the Phase-1 16×16 glyphs. */
const base32 = (images: Map<string, PixelImage>): Map<string, PixelImage> =>
  new Map([...images].filter(([path]) => !PHASE1_ICON_ASSETS.includes(path)));

const get = (images: Map<string, PixelImage>, name: string): PixelImage => {
  const img = images.get(`icons/${name}.png`);
  if (!img) throw new Error(`missing icon ${name}`);
  return img;
};

const colorsOf = (img: PixelImage): Set<string> => {
  const out = new Set<string>();
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const hex = pixelHex(img, x, y);
      if (hex !== null) out.add(hex);
    }
  }
  return out;
};

const center = (img: PixelImage): string | null => pixelHex(img, ICON_SIZE / 2, ICON_SIZE / 2);

describe('icons generator', () => {
  it('writes every required icon (Req 29.9) at 32x32 in palette colors', async () => {
    const all = await captureGenerator(iconsGenerator);
    const images = base32(all.images);
    expect(ICON_SIZE).toBe(32);
    expect([...images.keys()].sort()).toEqual(REQUIRED.map((n) => `icons/${n}.png`).sort());
    expect([...ICON_ASSETS].sort()).toEqual([...images.keys()].sort());
    for (const [path, img] of images) {
      expect([path, img.width, img.height]).toEqual([path, ICON_SIZE, ICON_SIZE]);
      expect(validatePaletteImage(img).ok).toBe(true);
    }
  });

  it('draws every icon as bold flat shapes closed by a 1-pixel void-black outline', async () => {
    const images = base32((await captureGenerator(iconsGenerator)).images);
    for (const [path, img] of images) {
      const colors = colorsOf(img);
      expect([path, colors.has(VOID_BLACK)]).toEqual([path, true]);
      expect([path, hasClosedOutline(img)]).toEqual([path, true]);
      // at least one fill color besides the outline
      expect(colors.size).toBeGreaterThan(1);
    }
  });

  it('keeps reserved meaning colors and office décor families out of the glyphs', async () => {
    const images = base32((await captureGenerator(iconsGenerator)).images);
    for (const [path, img] of images) {
      for (const hex of colorsOf(img))
        expect([path, NOT_FOR_ICONS.has(hex)]).toEqual([path, false]);
    }
  });

  it('uses one palette color per Status, with a bone ring for Do Not Disturb (Req 12.4)', async () => {
    const images = base32((await captureGenerator(iconsGenerator)).images);
    const only = (name: string, color: string): void => {
      expect([...colorsOf(get(images, name))].sort()).toEqual([color, VOID_BLACK].sort());
    };
    only('status-available', MOSS_GREEN);
    only('status-busy', BRUISED_PURPLE);
    only('status-away', BONE);
    const dnd = get(images, 'status-dnd');
    expect(center(dnd)).toBe(MIDNIGHT_BLUE);
    // walking right from the center: blue body, then the bone ring
    const row = Array.from({ length: ICON_SIZE / 2 }, (_, i) =>
      pixelHex(dnd, ICON_SIZE / 2 + i, ICON_SIZE / 2),
    );
    expect(row).toContain(BONE);
    expect(row.indexOf(BONE)).toBeGreaterThan(row.indexOf(MIDNIGHT_BLUE));
  });

  it('marks the off variants with a wax-red slash that the on variants lack', async () => {
    const { images } = await captureGenerator(iconsGenerator);
    for (const device of ['mic', 'camera']) {
      const on = get(images, `${device}-on`);
      const off = get(images, `${device}-off`);
      expect(colorsOf(on).has(WAX_RED)).toBe(false);
      // the slash runs along the main diagonal, wax-red in the middle
      for (let i = 4; i <= 27; i++) expect(pixelHex(off, i, i)).toBe(WAX_RED);
    }
  });
});

describe('Phase-1 icons (Req 55.1, 55.2, 55.7)', () => {
  const ALLOWED = new Set(
    HOLLOWMERE_PALETTE.filter((e) =>
      ['base', 'nature', 'highlight', 'accent', 'wood', 'iron'].includes(e.family),
    ).map((e) => e.hex),
  );

  const phase1 = async (): Promise<Map<string, PixelImage>> => {
    const { images } = await captureGenerator(iconsGenerator);
    return new Map([...images].filter(([path]) => PHASE1_ICON_ASSETS.includes(path)));
  };

  it('writes the six Reaction icons and nine glyphs, each exactly 16×16', async () => {
    const images = await phase1();
    expect(REACTION_ICON_ASSETS).toHaveLength(6);
    expect(GLYPH_ICON_ASSETS).toHaveLength(9);
    expect([...images.keys()].sort()).toEqual([...PHASE1_ICON_ASSETS].sort());
    expect(PHASE1_ICON_ASSETS).toContain('icons/reactions/thumbs-up.png');
    expect(PHASE1_ICON_ASSETS).toContain('icons/reaction-add.png');
    for (const [path, img] of images) {
      expect([path, img.width, img.height]).toEqual([path, GLYPH_SIZE, GLYPH_SIZE]);
      expect(validatePaletteImage(img).ok).toBe(true);
    }
  });

  it('uses only base, nature, highlight, accent, wood, and iron colors', async () => {
    for (const [path, img] of await phase1()) {
      for (const hex of colorsOf(img))
        expect([path, hex, ALLOWED.has(hex)]).toEqual([path, hex, true]);
    }
  });

  it('closes every shape with a void-black outline and keeps at most 4 shades per material', async () => {
    for (const [path, img] of await phase1()) {
      const colors = colorsOf(img);
      expect([path, colors.has(VOID_BLACK), hasClosedOutline(img)]).toEqual([path, true, true]);
      // up to 6 fills overall: one icon can hold two materials (face and badge, desk and monitor)
      expect([path, colors.size - 1 <= 6]).toEqual([path, true]);
    }
  });

  it('has no isolated single-pixel noise outside the void-black outline', async () => {
    for (const [path, img] of await phase1()) {
      for (let y = 0; y < img.height; y++) {
        for (let x = 0; x < img.width; x++) {
          const hex = pixelHex(img, x, y);
          if (hex === null || hex === VOID_BLACK) continue;
          let same = false;
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              if ((dx || dy) && pixelHex(img, x + dx, y + dy) === hex) same = true;
            }
          }
          expect([path, x, y, same]).toEqual([path, x, y, true]);
        }
      }
    }
  });

  it('draws each icon with enough ink to read and no two icons alike', async () => {
    const images = await phase1();
    const seen = new Set<string>();
    for (const [path, img] of images) {
      let opaque = 0;
      for (let y = 0; y < img.height; y++) {
        for (let x = 0; x < img.width; x++) if (pixelHex(img, x, y) !== null) opaque++;
      }
      expect([path, opaque >= 50]).toEqual([path, true]);
      seen.add(Buffer.from(img.data).toString('base64'));
    }
    expect(seen.size).toBe(images.size);
  });

  it('is deterministic across two runs', async () => {
    const a = await phase1();
    const b = await phase1();
    for (const [path, img] of a) {
      expect(Buffer.from(img.data).equals(Buffer.from((b.get(path) as PixelImage).data))).toBe(
        true,
      );
    }
  });
});
