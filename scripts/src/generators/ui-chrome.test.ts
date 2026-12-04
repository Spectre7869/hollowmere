import { describe, expect, it } from 'vitest';
import {
  BLOOD_RED,
  BONE_WHITE,
  DARK_WOOD,
  HOLLOWMERE_PALETTE,
  IRON_GREY,
  OAK_BROWN,
  PARCHMENT,
  PARCHMENT_SHADOW,
  STONE_GREY,
  WAX_RED,
} from '@hollowmere/shared';
import { captureGenerator } from '../capture';
import { pixelHex } from '../draw';
import { validatePaletteImage, type PixelImage } from '../png';
import {
  BORDER_THICKNESS,
  CORNER_SIZE,
  LETTER_HEIGHT,
  LETTER_WIDTH,
  NAME_PLATE_CAP,
  NAME_PLATE_HEIGHT,
  NAME_PLATE_WIDTH,
  PARCHMENT_GRAIN,
  PARCHMENT_SIZE,
  SEAL_GREYS,
  UI_CHROME_ASSETS,
  WAX_SEAL_SIZE,
  uiChromeGenerator,
} from './ui-chrome';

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

const get = (images: Map<string, PixelImage>, path: string): PixelImage => {
  const img = images.get(path);
  if (!img) throw new Error(`missing ${path}`);
  return img;
};

describe('Name_Plate texture (Req 55.3, 55.7)', () => {
  it('is 24×12 with 6-px caps, a dark-wood border, an oak-brown highlight, a parchment face, and iron-grey rivets', async () => {
    const { images } = await captureGenerator(uiChromeGenerator);
    const img = get(images, 'ui/name-plate.png');
    expect([img.width, img.height]).toEqual([24, 12]);
    expect([NAME_PLATE_WIDTH, NAME_PLATE_HEIGHT, NAME_PLATE_CAP]).toEqual([24, 12, 6]);
    expect(validatePaletteImage(img).ok).toBe(true);
    expect([...colorsOf(img)].sort()).toEqual([DARK_WOOD, IRON_GREY, OAK_BROWN, PARCHMENT].sort());
    expect(pixelHex(img, 12, 0)).toBe(DARK_WOOD);
    expect(pixelHex(img, 12, 1)).toBe(OAK_BROWN); // top highlight line
    expect(pixelHex(img, 1, 6)).toBe(OAK_BROWN); // left highlight line
    expect(pixelHex(img, 12, 6)).toBe(PARCHMENT);
    expect(pixelHex(img, 3, 5)).toBe(IRON_GREY);
    expect(pixelHex(img, 20, 6)).toBe(IRON_GREY);
  });

  it('has a stretchable center whose columns are all identical, so it scales without seams', async () => {
    const { images } = await captureGenerator(uiChromeGenerator);
    const img = get(images, 'ui/name-plate.png');
    const column = (x: number): Array<string | null> =>
      Array.from({ length: img.height }, (_, y) => pixelHex(img, x, y));
    const first = column(NAME_PLATE_CAP);
    for (let x = NAME_PLATE_CAP; x < img.width - NAME_PLATE_CAP; x++) {
      expect([x, column(x)]).toEqual([x, first]);
    }
  });

  it('uses no candle-orange, ghostly-cyan, or décor-family colors', async () => {
    const { images } = await captureGenerator(uiChromeGenerator);
    const reserved = new Set(
      HOLLOWMERE_PALETTE.filter((e) =>
        ['candle', 'spirit', 'pumpkin', 'carpet', 'glass', 'fabric'].includes(e.family),
      ).map((e) => e.hex),
    );
    for (const hex of colorsOf(get(images, 'ui/name-plate.png'))) {
      expect(reserved.has(hex)).toBe(false);
    }
  });

  it('is deterministic across two runs', async () => {
    const a = get((await captureGenerator(uiChromeGenerator)).images, 'ui/name-plate.png');
    const b = get((await captureGenerator(uiChromeGenerator)).images, 'ui/name-plate.png');
    expect(Buffer.from(a.data).equals(Buffer.from(b.data))).toBe(true);
  });
});

describe('ui-chrome generator', () => {
  it('writes exactly the listed chrome assets, all palette-only', async () => {
    const { images } = await captureGenerator(uiChromeGenerator);
    expect([...images.keys()].sort()).toEqual([...UI_CHROME_ASSETS].sort());
    for (const img of images.values()) expect(validatePaletteImage(img).ok).toBe(true);
  });

  it('draws parchment as a flat fill with grain only in the edge band', async () => {
    const { images } = await captureGenerator(uiChromeGenerator);
    const img = get(images, 'ui/parchment.png');
    expect([img.width, img.height]).toEqual([PARCHMENT_SIZE, PARCHMENT_SIZE]);
    let edgeGrain = 0;
    for (let y = 0; y < img.height; y++) {
      for (let x = 0; x < img.width; x++) {
        const hex = pixelHex(img, x, y);
        expect([PARCHMENT, PARCHMENT_SHADOW]).toContain(hex);
        const depth = Math.min(x, y, img.width - 1 - x, img.height - 1 - y);
        if (depth >= PARCHMENT_GRAIN) expect(hex).toBe(PARCHMENT);
        else if (hex === PARCHMENT_SHADOW) edgeGrain++;
      }
    }
    expect(edgeGrain).toBeGreaterThan(0);
  });

  it('draws thin dark-wood borders with an oak-brown highlight on the lit edge', async () => {
    const { images } = await captureGenerator(uiChromeGenerator);
    const h = get(images, 'ui/border-wood-horizontal.png');
    const v = get(images, 'ui/border-wood-vertical.png');
    expect([h.width, h.height, v.width, v.height]).toEqual([
      32,
      BORDER_THICKNESS,
      BORDER_THICKNESS,
      32,
    ]);
    expect(BORDER_THICKNESS).toBeLessThanOrEqual(4);
    for (let i = 0; i < 32; i++) {
      expect(pixelHex(h, i, 0)).toBe(OAK_BROWN); // top highlight line
      expect(pixelHex(v, 0, i)).toBe(OAK_BROWN); // left highlight line
      expect(pixelHex(h, i, 1)).toBe(DARK_WOOD);
      expect(pixelHex(v, 1, i)).toBe(DARK_WOOD);
    }
  });

  it('draws small iron-grey corner ornaments, mirrored for each corner', async () => {
    const { images } = await captureGenerator(uiChromeGenerator);
    const tl = get(images, 'ui/corner-iron-tl.png');
    expect(CORNER_SIZE).toBeLessThanOrEqual(12);
    for (const corner of ['tl', 'tr', 'bl', 'br']) {
      const img = get(images, `ui/corner-iron-${corner}.png`);
      expect([img.width, img.height]).toEqual([CORNER_SIZE, CORNER_SIZE]);
      expect(colorsOf(img).has(IRON_GREY)).toBe(true);
      expect(colorsOf(img).has(STONE_GREY)).toBe(true);
    }
    const tr = get(images, 'ui/corner-iron-tr.png');
    const bl = get(images, 'ui/corner-iron-bl.png');
    const n = CORNER_SIZE - 1;
    for (let y = 0; y < CORNER_SIZE; y++) {
      for (let x = 0; x < CORNER_SIZE; x++) {
        expect(pixelHex(tr, n - x, y)).toBe(pixelHex(tl, x, y));
        expect(pixelHex(bl, x, n - y)).toBe(pixelHex(tl, x, y));
      }
    }
  });

  it('draws the wax seal in wax-red with a blood-red shadow and a bone-white highlight', async () => {
    const { images } = await captureGenerator(uiChromeGenerator);
    const seal = get(images, 'ui/wax-seal.png');
    expect([seal.width, seal.height]).toEqual([WAX_SEAL_SIZE, WAX_SEAL_SIZE]);
    const colors = colorsOf(seal);
    for (const hex of [WAX_RED, BLOOD_RED, BONE_WHITE]) expect(colors.has(hex)).toBe(true);
  });

  it('draws the disabled wax seal as the same shape in palette greys only', async () => {
    const { images } = await captureGenerator(uiChromeGenerator);
    const seal = get(images, 'ui/wax-seal.png');
    const disabled = get(images, 'ui/wax-seal-disabled.png');
    expect([disabled.width, disabled.height]).toEqual([WAX_SEAL_SIZE, WAX_SEAL_SIZE]);
    for (const hex of colorsOf(disabled)) expect(SEAL_GREYS).toContain(hex);
    for (let y = 0; y < WAX_SEAL_SIZE; y++) {
      for (let x = 0; x < WAX_SEAL_SIZE; x++) {
        expect(pixelHex(disabled, x, y) === null).toBe(pixelHex(seal, x, y) === null);
      }
    }
    expect(Buffer.from(seal.data).equals(Buffer.from(disabled.data))).toBe(false);
  });

  it('draws the notification letter as parchment with a wax seal', async () => {
    const { images } = await captureGenerator(uiChromeGenerator);
    const letter = get(images, 'ui/letter.png');
    expect([letter.width, letter.height]).toEqual([LETTER_WIDTH, LETTER_HEIGHT]);
    const colors = colorsOf(letter);
    for (const hex of [PARCHMENT, WAX_RED, BLOOD_RED, BONE_WHITE]) {
      expect(colors.has(hex)).toBe(true);
    }
  });
});
