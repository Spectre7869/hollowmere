/**
 * Icon generator (Req 29.1, 29.9; art-direction.md, "Haunted UI Chrome (Modern Refresh)").
 *
 * 32×32 bold flat icons: each shape is one bright palette fill with one
 * highlight shade on its upper-left rim (light from the upper left) and a
 * 1-pixel `void-black` outline, so the icons read on parchment and dark wood at
 * 32×32 and at half size. The client scales them with nearest-neighbor filtering.
 *
 * Icon fills avoid the reserved meaning colors (candle orange, ghostly cyan) and
 * the office décor families, so no icon is mistaken for an Active_Speaker,
 * interactive, or world-art signal.
 *
 * Status icons use one color each: moss-green Available, bruised-purple Busy,
 * bone Away, and midnight-blue with a bone ring for Do Not Disturb.
 */
import {
  BLOOD_RED,
  BONE,
  BONE_WHITE,
  BRUISED_PURPLE,
  DARK_WOOD,
  DUSK_BLUE,
  GILT_GOLD,
  HEATHER_PURPLE,
  IRON_GREY,
  LICHEN_GREEN,
  LILAC_ASH,
  MIDNIGHT_BLUE,
  MOSS_GREEN,
  OAK_BROWN,
  PARCHMENT,
  PARCHMENT_SHADOW,
  STONE_GREY,
  VOID_BLACK,
  WAX_RED,
} from '@hollowmere/shared';
import { blit, fillCircle, fromAscii, isOpaque, line, outline, pixelHex, ring } from '../draw';
import type { AssetGenerator } from '../generator';
import { PixelImage } from '../png';

export const ICON_SIZE = 32;

/** Fill and highlight shade of each glyph part (one highlight shade per fill). */
export const ICON_FILLS = {
  mic: { fill: HEATHER_PURPLE, light: LILAC_ASH },
  stand: { fill: STONE_GREY, light: BONE_WHITE },
  camera: { fill: DUSK_BLUE, light: LILAC_ASH },
  bubble: { fill: BONE_WHITE, light: BONE_WHITE },
  sheet: { fill: PARCHMENT, light: PARCHMENT },
  front: { fill: HEATHER_PURPLE, light: LILAC_ASH },
  back: { fill: DUSK_BLUE, light: LILAC_ASH },
  gear: { fill: STONE_GREY, light: BONE_WHITE },
  lock: { fill: GILT_GOLD, light: BONE },
} as const;

interface Part {
  readonly fill: string;
  readonly light: string;
}

const blank = (): PixelImage => new PixelImage(ICON_SIZE, ICON_SIZE);

/** Calls `fn` for every pixel of the icon grid. */
function each(fn: (x: number, y: number) => void): void {
  for (let y = 0; y < ICON_SIZE; y++) for (let x = 0; x < ICON_SIZE; x++) fn(x, y);
}

/** Paints pixels of `part.fill` whose upper or left neighbor is not that fill with `part.light`. */
function light(img: PixelImage, part: Part): void {
  if (part.light === part.fill) return;
  const edge: Array<[number, number]> = [];
  each((x, y) => {
    if (pixelHex(img, x, y) !== part.fill) return;
    if (pixelHex(img, x - 1, y) !== part.fill || pixelHex(img, x, y - 1) !== part.fill) {
      edge.push([x, y]);
    }
  });
  for (const [x, y] of edge) img.setPixel(x, y, part.light);
}

/** One flat layer: a shape mask painted in `part.fill`, lit, then outlined in void-black. */
function layer(part: Part, inside: (x: number, y: number) => boolean): PixelImage {
  const img = blank();
  each((x, y) => {
    if (inside(x, y)) img.setPixel(x, y, part.fill);
  });
  light(img, part);
  return outline(img, VOID_BLACK);
}

/** Stacks outlined layers back to front, so each front layer's outline separates it. */
function stack(...layers: PixelImage[]): PixelImage {
  const img = blank();
  for (const l of layers) blit(img, l, 0, 0);
  return img;
}

const dist = (x: number, y: number, cx: number, cy: number): number =>
  Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
const inRect = (x: number, y: number, x0: number, y0: number, x1: number, y1: number): boolean =>
  x >= x0 && x <= x1 && y >= y0 && y <= y1;

/** Microphone: rounded capsule above a U-shaped holder on a stand. */
function mic(): PixelImage {
  const capsule = layer(
    ICON_FILLS.mic,
    (x, y) => inRect(x, y, 11, 8, 20, 15) || dist(x, y, 16, 8) <= 5 || dist(x, y, 16, 16) <= 5,
  );
  const holder = layer(ICON_FILLS.stand, (x, y) => {
    const d = dist(x, y, 16, 15);
    const arc = d > 7 && d <= 9.6 && y >= 15;
    const arms = (inRect(x, y, 7, 11, 8, 15) || inRect(x, y, 23, 11, 24, 15)) && y >= 11;
    return arc || arms || inRect(x, y, 15, 24, 16, 26) || inRect(x, y, 10, 27, 21, 28);
  });
  // grille lines across the capsule
  const img = stack(holder, capsule);
  for (const y of [10, 13]) line(img, 13, y, 18, y, LILAC_ASH);
  return img;
}

/** Video camera: body with a big lens and a side wedge. */
function camera(): PixelImage {
  const body = layer(ICON_FILLS.camera, (x, y) => {
    if (!inRect(x, y, 3, 9, 21, 23)) return false;
    const corner = (x === 3 || x === 21) && (y === 9 || y === 23);
    return !corner;
  });
  const wedge = layer(ICON_FILLS.camera, (x, y) => {
    if (x < 23 || x > 28) return false;
    const h = 1 + (x - 23);
    return y >= 16 - h && y <= 16 + h;
  });
  const img = stack(body, wedge);
  fillCircle(img, 12.5, 16.5, 5.5, BONE_WHITE);
  fillCircle(img, 12.5, 16.5, 4, VOID_BLACK);
  fillCircle(img, 12.5, 16.5, 3, MIDNIGHT_BLUE);
  img.setPixel(11, 14, BONE_WHITE); // lens glint
  img.setPixel(11, 15, BONE_WHITE);
  return img;
}

/** Monitor with an upward arrow on the screen. */
function screenShare(): PixelImage {
  const frame = layer(
    ICON_FILLS.stand,
    (x, y) =>
      inRect(x, y, 2, 4, 29, 21) || inRect(x, y, 14, 22, 17, 24) || inRect(x, y, 9, 25, 22, 26),
  );
  const img = stack(frame);
  img.fillRect(4, 6, 24, 14, DUSK_BLUE);
  img.fillRect(4, 6, 24, 1, LILAC_ASH);
  for (let r = 0; r <= 4; r++) img.fillRect(15 - r, 8 + r, 2 + 2 * r, 1, BONE_WHITE);
  img.fillRect(14, 13, 4, 5, BONE_WHITE);
  return img;
}

/** Speech bubble with three dots. */
function chat(): PixelImage {
  const tail: ReadonlyArray<readonly [number, number, number]> = [
    [22, 6, 12],
    [23, 6, 10],
    [24, 5, 8],
    [25, 4, 6],
    [26, 3, 4],
  ];
  const bubble = layer(
    ICON_FILLS.bubble,
    (x, y) =>
      inRect(x, y, 5, 4, 26, 21) ||
      inRect(x, y, 3, 5, 28, 20) ||
      inRect(x, y, 2, 7, 29, 18) ||
      tail.some(([ty, x0, x1]) => y === ty && x >= x0 && x <= x1),
  );
  const img = stack(bubble);
  img.fillRect(5, 20, 22, 1, LILAC_ASH); // underside shade
  img.fillRect(3, 19, 2, 1, LILAC_ASH);
  img.fillRect(27, 19, 2, 1, LILAC_ASH);
  for (const x of [8, 15, 22]) img.fillRect(x, 11, 3, 3, HEATHER_PURPLE);
  return img;
}

/** Two people: one in front (left), one behind (right). */
function people(): PixelImage {
  const back = layer(
    ICON_FILLS.back,
    (x, y) => dist(x, y, 21.5, 8.5) <= 4.5 || (dist(x, y, 21.5, 26) <= 8.5 && y <= 27 && y >= 15),
  );
  const front = layer(
    ICON_FILLS.front,
    (x, y) => dist(x, y, 11.5, 11) <= 5 || (dist(x, y, 11.5, 29) <= 10 && y <= 28 && y >= 18),
  );
  return stack(back, front);
}

/** Folded map with a dashed wax-red route and an X. */
function map(): PixelImage {
  const sheet = layer(
    ICON_FILLS.sheet,
    (x, y) =>
      inRect(x, y, 2, 5, 10, 24) || inRect(x, y, 11, 7, 20, 26) || inRect(x, y, 21, 5, 29, 24),
  );
  const img = stack(sheet);
  img.fillRect(11, 7, 10, 20, PARCHMENT_SHADOW); // middle panel folds away from the light
  img.fillRect(11, 7, 1, 20, PARCHMENT);
  const route: ReadonlyArray<readonly [number, number]> = [
    [4, 21],
    [5, 20],
    [8, 19],
    [9, 18],
    [12, 17],
    [13, 16],
    [16, 15],
    [17, 14],
    [20, 13],
  ];
  for (const [x, y] of route) {
    img.setPixel(x, y, WAX_RED);
    img.setPixel(x, y + 1, WAX_RED);
  }
  for (let i = 0; i < 5; i++) {
    img.setPixel(22 + i, 8 + i, WAX_RED);
    img.setPixel(23 + i, 8 + i, WAX_RED);
    img.setPixel(26 - i, 8 + i, WAX_RED);
    img.setPixel(27 - i, 8 + i, WAX_RED);
  }
  return img;
}

/** Gear: 8 teeth around a ring with a hollow hub. */
function gear(): PixelImage {
  const c = ICON_SIZE / 2;
  return layer(ICON_FILLS.gear, (x, y) => {
    const d = dist(x, y, c, c);
    const a = (((Math.atan2(y + 0.5 - c, x + 0.5 - c) * 180) / Math.PI + 360 + 22.5) % 45) - 22.5;
    const tooth = Math.abs(a) <= 12 && d <= 13.5;
    return d > 4 && (d <= 9.5 || tooth);
  });
}

/** Padlock: gilt body with a keyhole under a steel shackle. */
function lock(): PixelImage {
  const shackle = layer(ICON_FILLS.stand, (x, y) => {
    const d = dist(x, y, 16, 13);
    const arc = d > 5 && d <= 8 && y < 13;
    const legs =
      y >= 13 && y <= 16 && (inRect(x, y, 8, 13, 10, 16) || inRect(x, y, 21, 13, 23, 16));
    return arc || legs;
  });
  const body = layer(ICON_FILLS.lock, (x, y) => {
    if (!inRect(x, y, 5, 15, 26, 28)) return false;
    return !((x === 5 || x === 26) && (y === 15 || y === 28));
  });
  const img = stack(shackle, body);
  fillCircle(img, 16, 20.5, 2, VOID_BLACK);
  img.fillRect(15, 21, 2, 4, VOID_BLACK);
  return img;
}

/** Overlays a 3-pixel wax-red slash from upper left to lower right, edged in void-black. */
export function slashed(base: PixelImage): PixelImage {
  const img = new PixelImage(base.width, base.height, new Uint8Array(base.data));
  for (let i = 3; i <= 28; i++) {
    for (let dx = -2; dx <= 2; dx++) {
      const cap = i === 3 || i === 28;
      img.setPixel(i + dx, i, Math.abs(dx) === 2 || cap ? VOID_BLACK : WAX_RED);
    }
  }
  return img;
}

function statusDot(color: string, boneRing: boolean): PixelImage {
  const img = blank();
  const c = ICON_SIZE / 2;
  fillCircle(img, c, c, 10.5, color);
  if (boneRing) ring(img, c, c, 8, 10.5, BONE);
  return outline(img, VOID_BLACK);
}

export const STATUS_ICON_COLORS = {
  available: MOSS_GREEN,
  busy: BRUISED_PURPLE,
  away: BONE,
  dnd: MIDNIGHT_BLUE,
} as const;

/** True when every opaque pixel touching transparency is void-black (a closed outline). */
export function hasClosedOutline(img: PixelImage): boolean {
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      if (!isOpaque(img, x, y) || pixelHex(img, x, y) === VOID_BLACK) continue;
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        if (!isOpaque(img, x + dx, y + dy)) return false;
      }
    }
  }
  return true;
}

// ---------------------------------------------------------------------------
// Phase-1 glyphs (Req 55.1, 55.2; art-direction.md, "P1 Additions").
//
// 16×16 icons that float over Avatars and sit in panels. Each is a flat shape
// with a 1-pixel void-black outline, at most 4 shades per material, a highlight
// on the top-left rim only, and fills from the base, nature, highlight, accent,
// wood, and iron families. They never use candle orange, ghostly cyan, or the
// office décor families. Nothing here draws from the shared seeded RNG.
// ---------------------------------------------------------------------------

export const GLYPH_SIZE = 16;

export const REACTION_ICON_ASSETS: readonly string[] = [
  'icons/reactions/heart.png',
  'icons/reactions/thumbs-up.png',
  'icons/reactions/laugh.png',
  'icons/reactions/clap.png',
  'icons/reactions/party.png',
  'icons/reactions/ghost.png',
];

export const GLYPH_ICON_ASSETS: readonly string[] = [
  'icons/wave.png',
  'icons/ring.png',
  'icons/knock.png',
  'icons/reaction-add.png',
  'icons/thread.png',
  'icons/hash.png',
  'icons/paperclip.png',
  'icons/members.png',
  'icons/desk.png',
];

/** Every Phase-1 16×16 icon, in generation order. */
export const PHASE1_ICON_ASSETS: readonly string[] = [
  ...REACTION_ICON_ASSETS,
  ...GLYPH_ICON_ASSETS,
];

const glyphBlank = (): PixelImage => new PixelImage(GLYPH_SIZE, GLYPH_SIZE);

/** Legend shared by the sketches below (`.` is transparent). */
const SKETCH_LEGEND: Readonly<Record<string, string>> = {
  k: VOID_BLACK,
  w: BONE_WHITE,
  b: BONE,
  p: PARCHMENT,
  s: PARCHMENT_SHADOW,
  o: OAK_BROWN,
  c: DARK_WOOD,
  g: GILT_GOLD,
  r: WAX_RED,
  d: BLOOD_RED,
  h: BONE_WHITE,
};

/**
 * Draws fills from rows of characters (no outline), centres them on the 16×16
 * grid inside a one-pixel margin, and adds the void-black outline.
 */
function sketch(rows: readonly string[], legend: Readonly<Record<string, string>>): PixelImage {
  const art = fromAscii(rows, { ...SKETCH_LEGEND, ...legend });
  if (art.width > GLYPH_SIZE - 2 || art.height > GLYPH_SIZE - 2) {
    throw new RangeError(`sketch: ${art.width}×${art.height} leaves no room for the outline`);
  }
  const out = glyphBlank();
  const ox = Math.floor((GLYPH_SIZE - 2 - art.width) / 2) + 1;
  const oy = Math.floor((GLYPH_SIZE - 2 - art.height) / 2) + 1;
  blit(out, art, ox, oy);
  return outline(out, VOID_BLACK);
}

/** Row of `total` characters: `body` starts at column `left`, the rest is transparent. */
const row = (total: number, left: number, body: string): string => {
  const text = '.'.repeat(left) + body;
  if (text.length > total) throw new RangeError(`row: "${text}" is wider than ${total}`);
  return text.padEnd(total, '.');
};

interface GlyphRamp {
  readonly fill: string;
  /** Painted on fill pixels whose left or upper neighbor is empty (upper-left rim). */
  readonly light?: string;
  /** Painted on remaining fill pixels whose right or lower neighbor is empty. */
  readonly shade?: string;
}

/** One flat layer on the 16×16 grid: mask in `fill`, rim light and shade, void-black outline. */
function glyphLayer(ramp: GlyphRamp, inside: (x: number, y: number) => boolean): PixelImage {
  const inMask = (x: number, y: number): boolean =>
    x >= 0 && y >= 0 && x < GLYPH_SIZE && y < GLYPH_SIZE && inside(x, y);
  const img = glyphBlank();
  for (let y = 0; y < GLYPH_SIZE; y++) {
    for (let x = 0; x < GLYPH_SIZE; x++) {
      if (!inMask(x, y)) continue;
      let hex = ramp.fill;
      if (ramp.light !== undefined && (!inMask(x - 1, y) || !inMask(x, y - 1))) hex = ramp.light;
      else if (ramp.shade !== undefined && (!inMask(x + 1, y) || !inMask(x, y + 1))) {
        hex = ramp.shade;
      }
      img.setPixel(x, y, hex);
    }
  }
  return outline(img, VOID_BLACK);
}

/** Stacks outlined layers back to front on one 16×16 grid. */
function glyphStack(...layers: PixelImage[]): PixelImage {
  const img = glyphBlank();
  for (const l of layers) blit(img, l, 0, 0);
  return img;
}

const rect = (x: number, y: number, x0: number, y0: number, x1: number, y1: number): boolean =>
  x >= x0 && x <= x1 && y >= y0 && y <= y1;

function heart(): PixelImage {
  const rows = [
    '.wwrr....rrrr.',
    'wwrrrr..rrrrrd',
    'wrrrrrrrrrrrrd',
    'rrrrrrrrrrrrrd',
    'rrrrrrrrrrrrrd',
    '.rrrrrrrrrrrd.',
    '..rrrrrrrrrd..',
    '...rrrrrrrd...',
    '....rrrrrd....',
    '.....rrrd.....',
    '......rd......',
  ];
  return sketch(rows, {});
}

function thumbsUp(): PixelImage {
  const full = 'occk' + 'p'.repeat(7) + 's';
  const fingers = 'occkp' + 's'.repeat(7);
  const rows = [
    row(14, 5, 'wps'),
    row(14, 5, 'wps'),
    row(14, 5, 'wps'),
    row(14, 5, 'wps'),
    row(14, 5, 'w' + 'p'.repeat(6) + 's'),
    row(14, 1, full),
    row(14, 1, full),
    row(14, 1, fingers),
    row(14, 1, full),
    row(14, 1, fingers),
    row(14, 1, full),
    row(14, 1, full),
  ];
  return sketch(rows, {});
}

function laugh(): PixelImage {
  const rows = [
    row(12, 3, 'wwgggo'),
    row(12, 1, 'wwggggggoo'),
    row(12, 0, 'wwggggggggoo'),
    row(12, 0, 'wgkkggggkkgo'),
    row(12, 0, 'gkggkggkggko'),
    row(12, 0, 'g'.repeat(11) + 'o'),
    row(12, 0, 'g' + 'k'.repeat(10) + 'o'),
    row(12, 0, 'gk' + 'w'.repeat(8) + 'ko'),
    row(12, 0, 'ggk' + 'r'.repeat(6) + 'kgo'),
    row(12, 0, 'ggg' + 'k'.repeat(6) + 'ggo'),
    row(12, 1, 'g'.repeat(7) + 'ooo'),
    row(12, 3, 'ggoooo'),
  ];
  return sketch(rows, {});
}

/** Two tilted hands meeting palm to palm, with gilt sparks above. */
function clap(): PixelImage {
  const capsule = (
    x: number,
    y: number,
    ax: number,
    ay: number,
    bx: number,
    by: number,
  ): number => {
    const px = x + 0.5 - ax;
    const py = y + 0.5 - ay;
    const vx = bx - ax;
    const vy = by - ay;
    const t = Math.max(0, Math.min(1, (px * vx + py * vy) / (vx * vx + vy * vy)));
    return Math.hypot(px - t * vx, py - t * vy);
  };
  const right = glyphLayer({ fill: BONE }, (x, y) => capsule(x, y, 12.5, 13, 9.3, 6) <= 2.3);
  const left = glyphLayer(
    { fill: BONE, light: BONE_WHITE, shade: PARCHMENT_SHADOW },
    (x, y) => capsule(x, y, 3.5, 13, 6.7, 6) <= 2.3,
  );
  const chip = (pixels: ReadonlyArray<readonly [number, number]>): PixelImage => {
    const img = glyphBlank();
    for (const [x, y] of pixels) img.setPixel(x, y, GILT_GOLD);
    return outline(img, VOID_BLACK);
  };
  return glyphStack(
    chip([
      [1, 5],
      [2, 4],
    ]),
    chip([
      [14, 5],
      [13, 4],
    ]),
    chip([
      [7, 1],
      [8, 1],
    ]),
    right,
    left,
  );
}

/** Party popper: a striped bone-white cone with three confetti chips bursting from its mouth. */
function party(): PixelImage {
  const ax = 2.5;
  const ay = 13.5;
  const ux = Math.SQRT1_2;
  const uy = -Math.SQRT1_2;
  const len = 9.2;
  const cone = (x: number, y: number): number | null => {
    const px = x + 0.5 - ax;
    const py = y + 0.5 - ay;
    const t = (px * ux + py * uy) / len;
    const d = Math.abs(px * uy - py * ux);
    if (t < 0 || t > 1 || d > 0.6 + 3.2 * t) return null;
    return t;
  };
  const body = glyphLayer({ fill: BONE_WHITE, shade: STONE_GREY }, (x, y) => cone(x, y) !== null);
  for (let y = 0; y < GLYPH_SIZE; y++) {
    for (let x = 0; x < GLYPH_SIZE; x++) {
      const t = cone(x, y);
      if (t === null) continue;
      if (t >= 0.42 && t < 0.56) body.setPixel(x, y, GILT_GOLD);
      else if (t >= 0.7 && t < 0.84) body.setPixel(x, y, HEATHER_PURPLE);
    }
  }
  // a stripe pixel the cone edge cut off from its stripe goes back to cone color
  for (const stripe of [GILT_GOLD, HEATHER_PURPLE, STONE_GREY]) {
    for (let y = 0; y < GLYPH_SIZE; y++) {
      for (let x = 0; x < GLYPH_SIZE; x++) {
        if (pixelHex(body, x, y) !== stripe) continue;
        let joined = false;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if ((dx || dy) && pixelHex(body, x + dx, y + dy) === stripe) joined = true;
          }
        }
        if (!joined) body.setPixel(x, y, BONE_WHITE);
      }
    }
  }
  const chip = (x0: number, y0: number, hex: string): PixelImage => {
    const img = glyphBlank();
    img.fillRect(x0, y0, 2, 2, hex);
    return outline(img, VOID_BLACK);
  };
  return glyphStack(
    chip(7, 1, GILT_GOLD),
    chip(11, 2, LICHEN_GREEN),
    chip(12, 6, HEATHER_PURPLE),
    body,
  );
}

function ghost(): PixelImage {
  const rows = [
    row(12, 3, 'wwwwws'),
    row(12, 2, 'wwwwwwws'),
    row(12, 1, 'wwwwwwwwws'),
    row(12, 1, 'wwkwwwwkws'),
    row(12, 1, 'wwkwwwwkws'),
    row(12, 1, 'wwwwkkwwws'),
    row(12, 1, 'wwwwwwwwws'),
    row(12, 1, 'wwwwwwwwws'),
    row(12, 1, 'wwwwwwwwws'),
    row(12, 1, 'www.ww.wws'),
  ];
  return sketch(rows, { s: STONE_GREY });
}

/** Waving hand with a gilt motion arc. */
function wave(): PixelImage {
  const rows = [
    '.....w........',
    '.....w.w....g.',
    '...h.w.w.....g',
    '...h.w.w.w...g',
    '...h.w.w.w..g.',
    '...h.w.w.w....',
    '..hwwwwwwws...',
    '.hwwwwwwwws...',
    'hwwwwwwwwws...',
    '.hwwwwwwwws...',
    '..hwwwwwwws...',
    '...hwwwwwws...',
    '....wwwwss....',
  ];
  return sketch(rows, { w: BONE });
}

/** Handbell for "ring": a gilt dome with a darker lip and a hanging clapper. */
function bell(): PixelImage {
  const rows = [
    row(12, 5, 'gg'),
    row(12, 4, 'hggo'),
    row(12, 3, 'hggggo'),
    row(12, 3, 'hggggo'),
    row(12, 3, 'hggggo'),
    row(12, 2, 'hggggggo'),
    row(12, 2, 'hggggggo'),
    row(12, 1, 'hggggggggo'),
    row(12, 1, 'o'.repeat(10)),
    row(12, 5, 'gg'),
    row(12, 5, 'oo'),
  ];
  return sketch(rows, { h: BONE });
}

/** Wooden door with a gilt knocker plate and three impact lines. */
function knock(): PixelImage {
  const door = glyphLayer(
    { fill: OAK_BROWN, light: PARCHMENT_SHADOW, shade: DARK_WOOD },
    (x, y) => rect(x, y, 2, 1, 9, 13) && !((x === 2 || x === 9) && y === 1),
  );
  door.fillRect(4, 3, 4, 3, DARK_WOOD);
  door.fillRect(4, 8, 4, 4, DARK_WOOD);
  door.fillRect(5, 6, 2, 2, GILT_GOLD);
  const marks = glyphBlank();
  for (const [x, y] of [
    [11, 4],
    [12, 3],
    [11, 7],
    [12, 7],
    [13, 7],
    [11, 10],
    [12, 11],
  ] as const) {
    marks.setPixel(x, y, GILT_GOLD);
  }
  return glyphStack(outline(marks, VOID_BLACK), door);
}

/** Smiling face with a moss-green plus badge. */
function reactionAdd(): PixelImage {
  const face = glyphLayer(
    { fill: GILT_GOLD, light: BONE_WHITE, shade: OAK_BROWN },
    (x, y) => Math.hypot(x + 0.5 - 6, y + 0.5 - 6) <= 5.2,
  );
  for (const [x, y] of [
    [4, 4],
    [4, 5],
    [7, 4],
    [7, 5],
    [3, 7],
    [4, 8],
    [5, 8],
    [6, 8],
    [7, 8],
    [8, 7],
  ] as const) {
    face.setPixel(x, y, VOID_BLACK);
  }
  const badge = glyphLayer(
    { fill: MOSS_GREEN, light: LICHEN_GREEN },
    (x, y) => Math.hypot(x + 0.5 - 10.5, y + 0.5 - 10.5) <= 3.4,
  );
  for (let i = 8; i <= 12; i++) {
    badge.setPixel(10, i, BONE_WHITE);
    badge.setPixel(i, 10, BONE_WHITE);
  }
  return glyphStack(face, badge);
}

/** Two stacked speech bubbles: a message and its reply. */
function thread(): PixelImage {
  const backTail = (x: number, y: number): boolean =>
    (y === 7 && (x === 1 || x === 2)) || (y === 8 && x === 1);
  const back = glyphLayer(
    { fill: BONE_WHITE, shade: LILAC_ASH },
    (x, y) =>
      (rect(x, y, 1, 1, 9, 6) && !((x === 1 && y === 1) || (x === 9 && (y === 1 || y === 6)))) ||
      backTail(x, y),
  );
  line(back, 3, 3, 7, 3, LILAC_ASH);
  line(back, 3, 5, 6, 5, LILAC_ASH);
  const frontTail = (x: number, y: number): boolean =>
    (y === 13 && (x === 12 || x === 13)) || (y === 14 && x === 13);
  const front = glyphLayer(
    { fill: HEATHER_PURPLE, light: LILAC_ASH, shade: BRUISED_PURPLE },
    (x, y) =>
      (rect(x, y, 6, 7, 14, 12) && !((x === 6 || x === 14) && (y === 7 || y === 12))) ||
      frontTail(x, y),
  );
  line(front, 8, 9, 12, 9, BONE_WHITE);
  line(front, 8, 11, 11, 11, BONE_WHITE);
  return glyphStack(back, front);
}

/** Channel hash sign in gilt with a bone-white upper-left rim. */
function hash(): PixelImage {
  const bar = (v: number): boolean => (v >= 4 && v <= 6) || (v >= 9 && v <= 11);
  return glyphLayer(
    { fill: GILT_GOLD, light: BONE_WHITE, shade: OAK_BROWN },
    (x, y) => (bar(x) && y >= 1 && y <= 14) || (bar(y) && x >= 1 && x <= 14),
  );
}

/** Paperclip: one stone-grey wire spiral, edged bone-white on the lit side. */
function paperclip(): PixelImage {
  const img = glyphBlank();
  const ox = 3;
  const oy = 1;
  const wire: Array<[number, number]> = [];
  const add = (x: number, y: number): void => void wire.push([x, y]);
  for (let x = 2; x <= 5; x++) add(x, 0);
  add(1, 1);
  for (let y = 1; y <= 9; y++) add(6, y);
  for (let y = 2; y <= 11; y++) add(0, y);
  add(1, 12);
  for (let x = 2; x <= 6; x++) add(x, 13);
  add(7, 12);
  for (let y = 5; y <= 11; y++) add(8, y);
  for (const x of [5, 4, 3]) add(x, 10);
  add(2, 9);
  for (let y = 3; y <= 8; y++) add(2, y);
  for (const [x, y] of wire) img.setPixel(x + ox, y + oy, STONE_GREY);
  // lit side: left run and the top; shaded side: right run and the bottom
  for (let y = 2; y <= 11; y++) img.setPixel(0 + ox, y + oy, BONE_WHITE);
  for (let x = 2; x <= 5; x++) img.setPixel(x + ox, 0 + oy, BONE_WHITE);
  img.setPixel(1 + ox, 1 + oy, BONE_WHITE);
  img.setPixel(1 + ox, 12 + oy, IRON_GREY);
  img.setPixel(7 + ox, 12 + oy, IRON_GREY);
  for (let y = 5; y <= 11; y++) img.setPixel(8 + ox, y + oy, IRON_GREY);
  for (let x = 2; x <= 6; x++) img.setPixel(x + ox, 13 + oy, IRON_GREY);
  return outline(img, VOID_BLACK);
}

/** Two people: one in front (heather-purple) and one behind (dusk-blue). */
function members(): PixelImage {
  const person = (
    ramp: GlyphRamp,
    head: readonly [cx: number, cy: number, r: number],
    body: readonly [x0: number, y0: number, x1: number],
  ): PixelImage =>
    glyphLayer(ramp, (x, y) => {
      if (Math.hypot(x + 0.5 - head[0], y + 0.5 - head[1]) <= head[2]) return true;
      const [x0, y0, x1] = body;
      return rect(x, y, x0, y0, x1, 14) && !((x === x0 || x === x1) && y === y0);
    });
  const back = person({ fill: DUSK_BLUE }, [11.5, 4.5, 2.6], [9, 8, 14]);
  const front = person({ fill: HEATHER_PURPLE, light: LILAC_ASH }, [6, 6.5, 3], [1, 10, 11]);
  return glyphStack(back, front);
}

/** Desk with a monitor on top. */
function desk(): PixelImage {
  const top = glyphBlank();
  top.fillRect(1, 8, 14, 3, OAK_BROWN);
  top.fillRect(1, 8, 14, 1, PARCHMENT_SHADOW);
  top.fillRect(1, 11, 14, 2, DARK_WOOD);
  top.fillRect(2, 13, 2, 2, DARK_WOOD);
  top.fillRect(12, 13, 2, 2, DARK_WOOD);
  const monitor = glyphBlank();
  monitor.fillRect(4, 1, 8, 6, IRON_GREY);
  monitor.fillRect(5, 2, 6, 4, DUSK_BLUE);
  monitor.fillRect(5, 2, 6, 1, LILAC_ASH);
  monitor.fillRect(7, 7, 2, 1, IRON_GREY);
  return glyphStack(outline(top, VOID_BLACK), outline(monitor, VOID_BLACK));
}

function buildGlyphs(): ReadonlyArray<readonly [path: string, image: PixelImage]> {
  const images: readonly PixelImage[] = [
    heart(),
    thumbsUp(),
    laugh(),
    clap(),
    party(),
    ghost(),
    wave(),
    bell(),
    knock(),
    reactionAdd(),
    thread(),
    hash(),
    paperclip(),
    members(),
    desk(),
  ];
  return PHASE1_ICON_ASSETS.map((path, i) => [path, images[i] as PixelImage] as const);
}

function buildIcons(): ReadonlyArray<readonly [path: string, image: PixelImage]> {
  const micOn = mic();
  const cameraOn = camera();
  return [
    ['icons/mic-on.png', micOn],
    ['icons/mic-off.png', slashed(micOn)],
    ['icons/camera-on.png', cameraOn],
    ['icons/camera-off.png', slashed(cameraOn)],
    ['icons/screen-share.png', screenShare()],
    ['icons/chat.png', chat()],
    ['icons/people.png', people()],
    ['icons/map.png', map()],
    ['icons/settings.png', gear()],
    ['icons/lock.png', lock()],
    ['icons/status-available.png', statusDot(STATUS_ICON_COLORS.available, false)],
    ['icons/status-busy.png', statusDot(STATUS_ICON_COLORS.busy, false)],
    ['icons/status-away.png', statusDot(STATUS_ICON_COLORS.away, false)],
    ['icons/status-dnd.png', statusDot(STATUS_ICON_COLORS.dnd, true)],
  ];
}

export const ICON_ASSETS: readonly string[] = [
  'icons/mic-on.png',
  'icons/mic-off.png',
  'icons/camera-on.png',
  'icons/camera-off.png',
  'icons/screen-share.png',
  'icons/chat.png',
  'icons/people.png',
  'icons/map.png',
  'icons/settings.png',
  'icons/lock.png',
  'icons/status-available.png',
  'icons/status-busy.png',
  'icons/status-away.png',
  'icons/status-dnd.png',
];

export const iconsGenerator: AssetGenerator = {
  name: 'icons',
  run(ctx) {
    for (const [path, image] of buildIcons()) ctx.writePng(path, image);
    for (const [path, image] of buildGlyphs()) ctx.writePng(path, image);
  },
};
