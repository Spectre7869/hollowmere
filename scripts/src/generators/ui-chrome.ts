/**
 * Haunted UI chrome generator, modern refresh (Req 29.1, 31.1, 31.2, 31.4, 31.8;
 * art-direction.md, "Haunted UI Chrome (Modern Refresh)").
 *
 * - `ui/parchment.png`              32×32 panel content texture: a flat bright `parchment` fill
 *                                   with a light `parchment-shadow` grain only in the outer
 *                                   `PARCHMENT_GRAIN` pixels, so the client can nine-slice it
 *                                   (stretch or repeat the flat center, keep the grainy edges)
 * - `ui/border-wood-horizontal.png` 32×4 thin `dark-wood` strip for top/bottom panel borders
 * - `ui/border-wood-vertical.png`   4×32 thin `dark-wood` strip for left/right panel borders
 * - `ui/corner-iron-{tl,tr,bl,br}.png` 8×8 small `iron-grey` rivet plates
 * - `ui/wax-seal.png`               32×32 primary-button wax seal (label drawn on top by the client)
 * - `ui/wax-seal-disabled.png`      the same seal desaturated to palette greys
 * - `ui/letter.png`                 48×32 wax-sealed letter used for notifications
 * - `ui/name-plate.png`             24×12 desk Name_Plate (6-px caps, 12-px stretchable center)
 *
 * Strips put their `oak-brown` highlight line on the top or left edge (light comes
 * from the upper left) and their darkest line on the bottom or right; the client
 * flips them for the opposite side.
 */
import {
  BLOOD_RED,
  BONE_WHITE,
  DARK_WOOD,
  IRON_DARK,
  IRON_GREY,
  OAK_BROWN,
  PARCHMENT,
  PARCHMENT_SHADOW,
  ROT_WOOD_DARK,
  STONE_GREY,
  VOID_BLACK,
  WAX_RED,
} from '@hollowmere/shared';
import {
  fill,
  fillCircle,
  fromAscii,
  isOpaque,
  line,
  mapColors,
  mirrorX,
  mirrorY,
  outline,
  ring,
  transpose,
} from '../draw';
import type { AssetGenerator } from '../generator';
import { PixelImage } from '../png';
import type { Rng } from '../rng';

export const PARCHMENT_SIZE = 32;
/** Width of the grainy edge band of the parchment texture; the rest is a flat fill. */
export const PARCHMENT_GRAIN = 4;
export const BORDER_THICKNESS = 4;
export const CORNER_SIZE = 8;
export const WAX_SEAL_SIZE = 32;
export const LETTER_WIDTH = 48;
export const LETTER_HEIGHT = 32;

/**
 * Disabled wax seal colors: each seal color maps to a palette grey of similar
 * rank, so the seal keeps its shape and emboss but reads as inactive.
 */
export const DESATURATE: Readonly<Record<string, string>> = {
  [WAX_RED]: IRON_GREY,
  [BLOOD_RED]: IRON_DARK,
  [BONE_WHITE]: STONE_GREY,
};

/** The palette greys a disabled seal may use. */
export const SEAL_GREYS: readonly string[] = [VOID_BLACK, IRON_DARK, IRON_GREY, STONE_GREY];

/** Grain density per depth into the edge band (outermost first). */
const GRAIN_DENSITY = [0.3, 0.18, 0.08, 0.03] as const;

function parchment(rng: Rng): PixelImage {
  const n = PARCHMENT_SIZE;
  const img = new PixelImage(n, n);
  fill(img, PARCHMENT);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const depth = Math.min(x, y, n - 1 - x, n - 1 - y);
      const density = GRAIN_DENSITY[depth];
      if (density !== undefined && rng.chance(density)) img.setPixel(x, y, PARCHMENT_SHADOW);
    }
  }
  return img;
}

/** Thin flat wood strip: highlight line, two base rows, one dark edge row. */
function woodStrip(): PixelImage {
  const img = new PixelImage(32, BORDER_THICKNESS);
  img.fillRect(0, 0, 32, 1, OAK_BROWN);
  img.fillRect(0, 1, 32, 2, DARK_WOOD);
  img.fillRect(0, 3, 32, 1, ROT_WOOD_DARK);
  return img;
}

/** Small iron rivet plate, lit from the upper left (s = stone-grey highlight). */
const CORNER = fromAscii(
  ['.kkkkkk.', 'ksssssgk', 'ksggggdk', 'ksgsdgdk', 'ksgdkgdk', 'ksggggdk', 'kgdddddk', '.kkkkkk.'],
  { k: VOID_BLACK, s: STONE_GREY, g: IRON_GREY, d: IRON_DARK },
);

/** Shades the lower-right rim of an opaque blob (pixels whose lower-right neighbor is empty). */
function shadeLowerRight(img: PixelImage, shadow: string): void {
  const edge: Array<[number, number]> = [];
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      if (isOpaque(img, x, y) && (!isOpaque(img, x + 1, y + 1) || !isOpaque(img, x + 1, y + 2))) {
        edge.push([x, y]);
      }
    }
  }
  for (const [x, y] of edge) img.setPixel(x, y, shadow);
}

/** Angle in degrees of a pixel center around (cx, cy), 0 = right, 90 = down. */
const angleOf = (x: number, y: number, cx: number, cy: number): number =>
  ((Math.atan2(y + 0.5 - cy, x + 0.5 - cx) * 180) / Math.PI + 360) % 360;

function waxSeal(): PixelImage {
  const img = new PixelImage(WAX_SEAL_SIZE, WAX_SEAL_SIZE);
  const c = WAX_SEAL_SIZE / 2;
  fillCircle(img, c, c, 11.5, WAX_RED);
  const bumps = 10; // even scalloped rim, rounded to whole pixels
  for (let i = 0; i < bumps; i++) {
    const a = (i / bumps) * Math.PI * 2;
    fillCircle(
      img,
      Math.round(c + Math.cos(a) * 11.5),
      Math.round(c + Math.sin(a) * 11.5),
      2,
      WAX_RED,
    );
  }
  shadeLowerRight(img, BLOOD_RED);
  ring(img, c, c, 7.5, 8.5, BLOOD_RED); // pressed rim of the stamp
  // bone-white sheen on the upper-left of the rim and a small glint
  for (let y = 0; y < WAX_SEAL_SIZE; y++) {
    for (let x = 0; x < WAX_SEAL_SIZE; x++) {
      const d = Math.hypot(x + 0.5 - c, y + 0.5 - c);
      const a = angleOf(x, y, c, c);
      if (d > 9.5 && d <= 10.5 && a >= 200 && a <= 250) img.setPixel(x, y, BONE_WHITE);
    }
  }
  img.setPixel(12, 12, BONE_WHITE);
  img.setPixel(13, 12, BONE_WHITE);
  img.setPixel(12, 13, BONE_WHITE);
  return outline(img, VOID_BLACK);
}

function letter(): PixelImage {
  const img = new PixelImage(LETTER_WIDTH, LETTER_HEIGHT);
  img.fillRect(1, 3, 46, 26, PARCHMENT);
  img.fillRect(1, 27, 46, 2, PARCHMENT_SHADOW); // bottom edge, away from the light
  img.fillRect(45, 3, 2, 26, PARCHMENT_SHADOW); // right edge
  line(img, 1, 3, 23, 17, PARCHMENT_SHADOW); // flap folds
  line(img, 46, 3, 24, 17, PARCHMENT_SHADOW);
  line(img, 1, 28, 17, 19, PARCHMENT_SHADOW); // side folds
  line(img, 46, 28, 30, 19, PARCHMENT_SHADOW);
  // small wax seal on the flap tip: blood-red shadow, wax-red body, bone-white glint
  fillCircle(img, 24.5, 18.5, 6, BLOOD_RED);
  fillCircle(img, 24, 18, 5, WAX_RED);
  ring(img, 24, 18, 2.5, 3.5, BLOOD_RED);
  img.setPixel(21, 15, BONE_WHITE);
  img.setPixel(22, 14, BONE_WHITE);
  img.setPixel(21, 16, BONE_WHITE);
  return outline(img, VOID_BLACK);
}

export const NAME_PLATE_WIDTH = 24;
export const NAME_PLATE_HEIGHT = 12;
/** Width of each non-stretching cap; the center between the caps stretches horizontally. */
export const NAME_PLATE_CAP = 6;

/**
 * Name_Plate three-slice texture (Req 55.3): `dark-wood` border, `oak-brown`
 * highlight line on the top and left, `parchment` face, `iron-grey` rivets in
 * the caps. Every center column is identical, so the World_Renderer can
 * stretch the 12-pixel center horizontally without seams. Draws nothing from
 * the RNG.
 */
function namePlate(): PixelImage {
  const w = NAME_PLATE_WIDTH;
  const h = NAME_PLATE_HEIGHT;
  const img = new PixelImage(w, h);
  img.fillRect(0, 0, w, h, DARK_WOOD);
  for (const [x, y] of [
    [0, 0],
    [w - 1, 0],
    [0, h - 1],
    [w - 1, h - 1],
  ] as const) {
    img.setPixel(x, y, DARK_WOOD, 0); // clipped corners
  }
  img.fillRect(2, 2, w - 3, h - 3, PARCHMENT);
  img.fillRect(1, 1, w - 2, 1, OAK_BROWN); // top highlight line
  img.fillRect(1, 1, 1, h - 2, OAK_BROWN); // left highlight line
  img.fillRect(3, 5, 2, 2, IRON_GREY); // left rivet
  img.fillRect(w - 5, 5, 2, 2, IRON_GREY); // right rivet
  return img;
}

export const UI_CHROME_ASSETS: readonly string[] = [
  'ui/parchment.png',
  'ui/border-wood-horizontal.png',
  'ui/border-wood-vertical.png',
  'ui/corner-iron-tl.png',
  'ui/corner-iron-tr.png',
  'ui/corner-iron-bl.png',
  'ui/corner-iron-br.png',
  'ui/wax-seal.png',
  'ui/wax-seal-disabled.png',
  'ui/letter.png',
  'ui/name-plate.png',
];

export const uiChromeGenerator: AssetGenerator = {
  name: 'ui-chrome',
  run(ctx) {
    ctx.writePng('ui/parchment.png', parchment(ctx.rng));
    ctx.writePng('ui/border-wood-horizontal.png', woodStrip());
    ctx.writePng('ui/border-wood-vertical.png', transpose(woodStrip()));
    ctx.writePng('ui/corner-iron-tl.png', CORNER);
    ctx.writePng('ui/corner-iron-tr.png', mirrorX(CORNER));
    ctx.writePng('ui/corner-iron-bl.png', mirrorY(CORNER));
    ctx.writePng('ui/corner-iron-br.png', mirrorX(mirrorY(CORNER)));
    const seal = waxSeal();
    ctx.writePng('ui/wax-seal.png', seal);
    ctx.writePng('ui/wax-seal-disabled.png', mapColors(seal, DESATURATE));
    ctx.writePng('ui/letter.png', letter());
    ctx.writePng('ui/name-plate.png', namePlate());
  },
};
