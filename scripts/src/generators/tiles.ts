/**
 * Tile generator (Req 29.1, 29.4, 29.14): 32×32 Hollowmere Office Tiles in a
 * top-down three-quarter view with light from the upper left, drawn in the
 * bright office style from `art-direction.md`: 3–4 shade ramps per material
 * from one palette family, lit top-left edges, shaded bottom-right edges.
 *
 * Output layout, one PNG per Tile, grouped by Map layer:
 * - `tiles/floor/*`     floor layer, opaque: seamlessly tileable floors and the
 *                       floor-layer parts of the `rug` Multi_Tile_Object
 * - `tiles/walls/*`     walls/collisions layer, opaque: for each wall material a
 *                       Wall_Top_Tile (`{material}-top`) and a Wall_Front_Face_Tile
 *                       (`{material}-face`), a vertical wall-side Tile
 *                       (`{material}-side`), and the Wall_Decor_Tiles
 *                       (`wall-picture`, `wall-poster`, `wall-clock`,
 *                       `wall-banner`) drawn on a `light-face`; no windows
 * - `tiles/courtyard/*` Pumpkin Patch ground (opaque) and props (transparent)
 * - `tiles/objects/*`   objects layer, transparent background: single-tile
 *                       furniture and décor, and the objects-layer parts of
 *                       Multi_Tile_Objects (`{object}-{part}`)
 * - `tiles/above/*`     above-avatar layer: string lights, the awning, and the
 *                       above-avatar parts of Multi_Tile_Objects
 * - `tiles/effects/*`   effects-layer textures (fog, dust, rain, embers), semi-transparent
 *
 * Furniture shows a top surface and a front face one ramp step darker, and
 * every furniture object and every jack-o'-lantern, candle, cauldron coffee
 * pot, ghost plush, tombstone, and autumn tree casts a `void-black`
 * Drop_Shadow (Req 29.16). A Multi_Tile_Object is drawn whole on one canvas
 * and sliced by the offsets in `TILE_OBJECTS` (Req 29.15), so its shadow
 * lands on its bottom-row and right-column parts.
 */
import {
  AUTUMN_GOLD,
  AUTUMN_RED,
  AUTUMN_RUST,
  BIRCH,
  BIRCH_LIGHT,
  BLOOD_RED,
  BONE,
  BONE_WHITE,
  BRUISED_PURPLE,
  BRUISED_PURPLE_DEEP,
  CANDLE_AMBER,
  CANDLE_ORANGE,
  CANDY_PINK,
  CHARCOAL,
  CHROME,
  DARK_WOOD,
  DUSK_BLUE,
  EMBER_RED,
  FLAME_YELLOW,
  GILT_GOLD,
  GLASS_LIGHT,
  HEATHER_PURPLE,
  IRON_DARK,
  IRON_GREY,
  LEAF,
  LEAF_BRIGHT,
  LEAF_DEEP,
  LEAF_LIGHT,
  LICHEN_GREEN,
  LILAC_ASH,
  MAGENTA,
  MIDNIGHT_BLUE,
  MIDNIGHT_DEEP,
  MOSS_GREEN,
  OAK_BROWN,
  PARCHMENT,
  PARCHMENT_SHADOW,
  PLUM,
  PLUM_DEEP,
  PUMPKIN,
  PUMPKIN_DEEP,
  PUMPKIN_LIGHT,
  ROT_WOOD_DARK,
  SKY_BLUE,
  SLATE,
  STEEL,
  STONE_GREY,
  SWAMP_DEEP,
  SWAMP_GREEN,
  TEAL_CARPET,
  TEAL_CARPET_DEEP,
  TEAL_CARPET_LIGHT,
  VOID_BLACK,
  WALL_FACE,
  WALL_SHADE,
  WALL_TOP,
  WALL_TRIM,
  WATER_BLUE,
  WAX_RED,
} from '@hollowmere/shared';
import {
  blit,
  copy,
  fill,
  fillCircle,
  fromAscii,
  isOpaque,
  line,
  mirrorX,
  outline,
  pixelHex,
  setWrapped,
} from '../draw';
import type { AssetGenerator } from '../generator';
import { PixelImage } from '../png';
import { createRng, type Rng } from '../rng';

export const TILE_SIZE = 32;

const S = TILE_SIZE;
const blank = (): PixelImage => new PixelImage(S, S);
const mod = (n: number, m: number): number => ((n % m) + m) % m;

// ---------------------------------------------------------------- shared helpers

/** 4×4 ordered-dither threshold in (0, 1); period 4 keeps 32-pixel textures seamless. */
const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5] as const;
const bayer = (x: number, y: number): number => ((BAYER4[(y & 3) * 4 + (x & 3)] ?? 0) + 0.5) / 16;

/** Drop_Shadow alpha: `void-black` at 25–38% (art-direction.md, Drop shadows). */
export const SHADOW_ALPHA = 80;

/**
 * Casts a hard-edged `void-black` Drop_Shadow below and to the right of the
 * object's silhouette (light from the upper left), on transparent pixels only.
 * Call after `outline` so the shadow sits outside the outline.
 */
function dropShadow(img: PixelImage, dx = 2, dy = 2): PixelImage {
  const src = copy(img);
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      if (!isOpaque(src, x, y)) continue;
      const tx = x + dx;
      const ty = y + dy;
      if (tx < img.width && ty < img.height && !isOpaque(src, tx, ty) && !isOpaque(img, tx, ty)) {
        img.setPixel(tx, ty, VOID_BLACK, SHADOW_ALPHA);
      }
    }
  }
  return img;
}

// ---------------------------------------------------------------- floor
//
// Floors recede so furniture pops (art-direction.md, The Hollowmere Office
// Look): each floor uses 2–3 close shades of one palette family laid out in
// large calm shapes with hard edges, with no dither and no single-pixel
// speckle. Every pattern's period divides 32 and no seam runs along a Tile
// edge that does not also run through the Tile's middle, so a repeated floor
// shows no 32-px grid.

/**
 * Light wood planks, 4 per Tile (8 px tall) in `birch-light`, with a soft
 * `birch` seam under each plank. Only every other plank has a butt joint in
 * the Tile, at columns 9 and 25, so the boards read long rather than as bricks.
 */
function floorWood(): PixelImage {
  const img = blank();
  img.fillRect(0, 0, S, S, BIRCH_LIGHT);
  const joints: ReadonlyArray<number | null> = [9, null, 25, null];
  joints.forEach((joint, plank) => {
    const y0 = plank * 8;
    img.fillRect(0, y0 + 7, S, 1, BIRCH); // seam under the plank
    if (joint !== null) img.fillRect(joint, y0, 1, 7, BIRCH); // butt joint
  });
  return img;
}

/**
 * Tan brick-bond corridor floor: 16×8 `parchment` pavers in running bond
 * (each course offset half a paver) with thin `parchment-shadow` joints.
 */
function floorBrickBond(): PixelImage {
  const img = blank();
  img.fillRect(0, 0, S, S, PARCHMENT);
  for (let course = 0; course < S / 8; course++) {
    const y0 = course * 8;
    img.fillRect(0, y0 + 7, S, 1, PARCHMENT_SHADOW);
    const offset = (course % 2) * 8;
    for (let x = offset + 15; x < S + offset; x += 16) {
      img.fillRect(mod(x, S), y0, 1, 7, PARCHMENT_SHADOW);
    }
  }
  return img;
}

/**
 * Flat carpet: a `base` field with a faint loop-pile texture of 2×1 `pile`
 * dashes on a staggered 8×8 lattice (about 3% of the pixels), so the carpet
 * reads as one calm surface with barely visible texture and no seams.
 */
function carpetTile(base: string, pile: string): PixelImage {
  const img = blank();
  img.fillRect(0, 0, S, S, base);
  for (let y = 3; y < S; y += 8) {
    const offset = (y >> 3) % 2 === 0 ? 1 : 5;
    for (let x = offset; x < S; x += 8) img.fillRect(x, y, 2, 1, pile);
  }
  return img;
}

/**
 * Soft Break Room tile: large 16×16 squares of `bone-white` and a close
 * light shade, with no grout line.
 */
function checker(light: string, dark: string): PixelImage {
  const img = blank();
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      img.setPixel(x, y, ((x >> 4) + (y >> 4)) % 2 === 0 ? light : dark);
    }
  }
  return img;
}

const floorCarpetGrey = (): PixelImage => carpetTile(STEEL, SLATE);
const floorCarpetNavy = (): PixelImage => carpetTile(DUSK_BLUE, MIDNIGHT_BLUE);
const floorChecker = (): PixelImage => checker(BONE_WHITE, BONE);
const floorCarpetPurple = (): PixelImage => carpetTile(BRUISED_PURPLE, BRUISED_PURPLE_DEEP);
const floorCarpetOrange = (): PixelImage => carpetTile(PUMPKIN, PUMPKIN_LIGHT);
const floorCarpetTeal = (): PixelImage => carpetTile(TEAL_CARPET, TEAL_CARPET_LIGHT);

// ---------------------------------------------------------------- walls

// Walls are drawn as flat, hard-edged shade bands (art-direction.md, Micro
// Detail): no dither, no speckle, and no isolated pixels. Every row of a top
// or face Tile is one color, so a wall run repeats horizontally with no seam.

/** A wall material: its ramp, darkest first, all from one palette family. */
interface WallMaterial {
  /** Top surface of the wall seen from above. */
  top: string;
  /** Lip where the top meets the front face: a softer row, then the `lip` row. */
  lipSoft: string;
  lip: string;
  /** Lit highlight line along the top of the front face and the left of the side. */
  highlight: string;
  /** Front face, upper band. */
  face: string;
  /** Front face, lower band (the face shades down toward the floor). */
  shade: string;
  /** Darkest step: the outer edges of the top and vertical wall-side Tiles. */
  edge: string;
}

const LIGHT_WALL: WallMaterial = {
  top: WALL_TOP,
  lipSoft: WALL_FACE,
  lip: WALL_SHADE,
  highlight: WALL_TOP,
  face: WALL_FACE,
  shade: WALL_SHADE,
  edge: WALL_TRIM,
};

const ACCENT_WALL: WallMaterial = {
  top: LILAC_ASH,
  lipSoft: HEATHER_PURPLE,
  lip: BRUISED_PURPLE,
  highlight: LILAC_ASH,
  face: BRUISED_PURPLE,
  shade: BRUISED_PURPLE_DEEP,
  edge: BRUISED_PURPLE_DEEP,
};

/** Baseboard rows: the bottom 3 pixels of every Wall_Front_Face_Tile are `wall-trim`. */
export const BASEBOARD_ROWS = 3;

/** First row of the lower `shade` band on a Wall_Front_Face_Tile. */
const FACE_SHADE_ROW = 19;

/**
 * Wall_Top_Tile: the wall's top edge seen from above as one flat `top`
 * surface, with a two-row lip along the bottom where it meets the front face
 * below. Used above a Wall_Front_Face_Tile; 1-column vertical walls use the
 * wall-side Tile instead.
 *
 * The earlier speckled top drew 8 random flecks; the RNG is still advanced by
 * the same 16 draws so every Tile generated after the walls stays unchanged.
 */
function drawWallTop(m: WallMaterial, rng: Rng): PixelImage {
  for (let i = 0; i < 8; i++) {
    rng.int(0, S - 1);
    rng.int(2, 27);
  }
  const img = blank();
  fill(img, m.top);
  img.fillRect(0, S - 2, S, 1, m.lipSoft);
  img.fillRect(0, S - 1, S, 1, m.lip);
  return img;
}

/**
 * Wall_Front_Face_Tile in flat horizontal bands: a 1-pixel lit `highlight`
 * line at the top, the upper `face` band, the lower `shade` band toward the
 * floor (one hard edge between them), and a `wall-trim` baseboard on the
 * bottom 3 rows.
 */
function drawWallFace(m: WallMaterial): PixelImage {
  const img = blank();
  const faceBottom = S - BASEBOARD_ROWS; // exclusive
  img.fillRect(0, 0, S, 1, m.highlight);
  img.fillRect(0, 1, S, FACE_SHADE_ROW - 1, m.face);
  img.fillRect(0, FACE_SHADE_ROW, S, faceBottom - FACE_SHADE_ROW, m.shade);
  img.fillRect(0, faceBottom, S, BASEBOARD_ROWS, WALL_TRIM);
  return img;
}

/**
 * Vertical wall-side Tile (`{material}-side`): a 1-Tile-wide wall between
 * rooms seen edge-on from above, drawn as a narrow front strip in vertical
 * bands only (dark edge, lit left edge, face, shaded right side, dark edge).
 * Every row is identical, so a stacked column of these shows no horizontal
 * banding, unlike stacked Wall_Top_Tiles with their bottom lip.
 */
function drawWallSide(m: WallMaterial): PixelImage {
  const img = blank();
  img.fillRect(0, 0, S, S, m.face);
  img.fillRect(0, 0, 1, S, m.edge);
  img.fillRect(1, 0, 2, S, m.highlight);
  img.fillRect(S - 4, 0, 3, S, m.shade);
  img.fillRect(S - 1, 0, 1, S, m.edge);
  return img;
}

const lightTop = (rng: Rng): PixelImage => drawWallTop(LIGHT_WALL, rng);
const lightFace = (): PixelImage => drawWallFace(LIGHT_WALL);
const lightSide = (): PixelImage => drawWallSide(LIGHT_WALL);
const accentTop = (rng: Rng): PixelImage => drawWallTop(ACCENT_WALL, rng);
const accentFace = (): PixelImage => drawWallFace(ACCENT_WALL);
const accentSide = (): PixelImage => drawWallSide(ACCENT_WALL);

// ---------------------------------------------------------------- wall décor
//
// Wall_Decor_Tiles (Req 29.14): a flat décor item drawn on a `light-face`, so
// the Tile is opaque like every other wall face. Each item is drawn on its own
// transparent layer, given a 1-pixel `void-black` outline, a 1-pixel cast
// shadow to the lower right (light from the upper left) one ramp step darker
// than the face band it falls on, and then laid on the face above the baseboard.

/** Lays an outlined décor layer onto a `light-face` with a small lower-right shadow. */
function onLightFace(item: PixelImage): PixelImage {
  const art = outline(item, VOID_BLACK);
  const img = drawWallFace(LIGHT_WALL);
  for (let y = 0; y < S - BASEBOARD_ROWS; y++) {
    for (let x = 0; x < S; x++) {
      if (isOpaque(art, x - 1, y - 1) && !isOpaque(art, x, y)) {
        img.setPixel(x, y, y < FACE_SHADE_ROW ? WALL_SHADE : WALL_TRIM);
      }
    }
  }
  blit(img, art, 0, 0);
  return img;
}

/**
 * Framed picture: a moonlit hill with a little tombstone in a `dark-wood`
 * frame with an `oak-brown` top-left highlight.
 */
function wallPicture(): PixelImage {
  const item = blank();
  const x0 = 6;
  const y0 = 6;
  const w = 20;
  const h = 15;
  item.fillRect(x0, y0, w, h, DARK_WOOD);
  item.fillRect(x0, y0, w, 1, OAK_BROWN); // highlight on the top edge
  item.fillRect(x0, y0, 1, h, OAK_BROWN); // and the left edge
  // night sky
  item.fillRect(x0 + 2, y0 + 2, w - 4, h - 4, MIDNIGHT_BLUE);
  item.fillRect(x0 + 2, y0 + 2, w - 4, 3, MIDNIGHT_DEEP);
  // moon, upper right
  fillCircle(item, x0 + 14.5, y0 + 5.5, 2.2, FLAME_YELLOW);
  // rolling hill across the bottom of the picture
  for (let x = x0 + 2; x < x0 + w - 2; x++) {
    const top = y0 + 9 + Math.round(1.6 * Math.cos(((x - x0 - 6) / 14) * Math.PI));
    for (let y = top; y < y0 + h - 2; y++)
      item.setPixel(x, y, y === top ? MOSS_GREEN : SWAMP_GREEN);
  }
  // tiny tombstone on the hill
  item.fillRect(x0 + 6, y0 + 7, 2, 3, STONE_GREY);
  return item;
}

/** Poster: a "BOO" motivational poster with a smiling bedsheet ghost on purple. */
function wallPoster(): PixelImage {
  const item = blank();
  const x0 = 9;
  const y0 = 4;
  const w = 14;
  const h = 21;
  item.fillRect(x0, y0, w, h, HEATHER_PURPLE);
  item.fillRect(x0, y0 + h - 8, w, 8, BRUISED_PURPLE); // text band
  item.fillRect(x0, y0, w, 1, LILAC_ASH); // highlight on the top edge
  item.fillRect(x0, y0, 1, h, LILAC_ASH); // and the left edge
  // ghost: round head, straight sides, scalloped hem
  const gx = x0 + 7;
  fillCircle(item, gx, y0 + 6, 3.6, BONE_WHITE);
  item.fillRect(gx - 4, y0 + 6, 8, 5, BONE_WHITE);
  for (const dx of [-4, -1, 2]) item.fillRect(gx + dx, y0 + 11, 2, 1, BONE_WHITE);
  item.setPixel(gx - 2, y0 + 6, VOID_BLACK);
  item.setPixel(gx + 1, y0 + 6, VOID_BLACK);
  item.fillRect(gx - 1, y0 + 8, 2, 1, VOID_BLACK); // little "o" mouth
  // BOO
  let tx = x0 + 2;
  for (const ch of ['B', 'O', 'O']) tx += glyph(item, ch, tx, y0 + h - 6, FLAME_YELLOW);
  // red pushpin
  item.setPixel(gx, y0 + 1, WAX_RED);
  return item;
}

/** Round wall clock: `charcoal` rim with a `chrome` highlight, `bone-white` dial, hands at ten to twelve. */
function wallClock(): PixelImage {
  const item = blank();
  const cx = 16;
  const cy = 14;
  fillCircle(item, cx, cy, 9, CHARCOAL);
  fillCircle(item, cx, cy, 7, BONE_WHITE);
  // highlight on the upper-left of the rim
  for (let y = cy - 9; y <= cy; y++) {
    for (let x = cx - 9; x <= cx; x++) {
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      const a = Math.atan2(y + 0.5 - cy, x + 0.5 - cx);
      if (d > 7.6 && d <= 8.4 && a < -Math.PI * 0.6 && a > -Math.PI * 0.9) {
        item.setPixel(x, y, CHROME);
      }
    }
  }
  // hour ticks at 12, 3, 6, 9
  item.fillRect(cx - 1, cy - 6, 2, 2, SLATE);
  item.fillRect(cx + 4, cy - 1, 2, 2, SLATE);
  item.fillRect(cx - 1, cy + 4, 2, 2, SLATE);
  item.fillRect(cx - 6, cy - 1, 2, 2, SLATE);
  // hands: minute to 12, hour toward 10
  item.fillRect(cx - 1, cy - 4, 1, 4, VOID_BLACK);
  line(item, cx - 1, cy - 1, cx - 4, cy - 3, VOID_BLACK);
  item.setPixel(cx - 1, cy - 1, WAX_RED);
  return item;
}

/**
 * Halloween banner: a sagging `charcoal` string between two nails carrying
 * three spaced pennants: two `pumpkin` ones with a jack-o'-lantern face and a
 * `heather-purple` one in the middle with a bat.
 */
function wallBanner(): PixelImage {
  const item = blank();
  const stringY = (x: number): number => 5 + Math.round(2 * Math.sin((Math.PI * (x - 2)) / 27));
  const halfWidths = [3, 3, 3, 2, 2, 1, 1, 0];
  const pennant = (cx: number, base: string, lit: string): number => {
    const top = stringY(cx) + 1;
    halfWidths.forEach((hw, r) => item.fillRect(cx - hw, top + r, hw * 2 + 1, 1, base));
    item.fillRect(cx - 3, top, 1, 3, lit); // highlight on the left edge
    return top;
  };
  for (const cx of [5, 27]) {
    const top = pennant(cx, PUMPKIN, PUMPKIN_LIGHT);
    item.setPixel(cx - 1, top + 1, VOID_BLACK); // jack-o'-lantern eyes
    item.setPixel(cx + 1, top + 1, VOID_BLACK);
    item.fillRect(cx - 1, top + 3, 3, 1, VOID_BLACK); // grin
  }
  const top = pennant(16, HEATHER_PURPLE, LILAC_ASH);
  // bat on the middle pennant
  item.setPixel(13, top + 1, CHARCOAL);
  item.setPixel(19, top + 1, CHARCOAL);
  item.setPixel(15, top + 1, CHARCOAL); // ears
  item.setPixel(17, top + 1, CHARCOAL);
  item.fillRect(13, top + 2, 7, 1, CHARCOAL);
  item.fillRect(15, top + 3, 3, 1, CHARCOAL);
  item.setPixel(16, top + 4, CHARCOAL);
  const img = onLightFace(item);
  // the string and nails go on after the outline so the string stays 1 pixel thin
  for (let x = 2; x <= 29; x++) {
    const y = stringY(x);
    if (!isOpaque(item, x, y)) img.setPixel(x, y, CHARCOAL);
  }
  for (const nx of [2, 29]) {
    img.setPixel(nx, stringY(nx) - 1, IRON_GREY);
    img.setPixel(nx, stringY(nx), IRON_DARK);
  }
  return img;
}

const wallPictureTile = (): PixelImage => onLightFace(wallPicture());
const wallPosterTile = (): PixelImage => onLightFace(wallPoster());
const wallClockTile = (): PixelImage => onLightFace(wallClock());

// ---------------------------------------------------------------- courtyard

// Courtyard ground is drawn from small clustered shapes (blade strands at
// least 2 px long, leaves, pebbles, and clumps of 2×2 or more) on a flat
// field: no dither and no single-pixel speckle, so every pixel shares its
// color with a 4-neighbor.

/**
 * Runs `draw` with exactly `draws` RNG draws: it fails if `draw` takes more,
 * and discards the rest. A Tile redrawn with fewer draws than its earlier
 * version keeps the shared RNG stream, so every later Tile stays unchanged.
 */
function withDraws(rng: Rng, draws: number, draw: (r: Rng) => PixelImage): PixelImage {
  let used = 0;
  const spend = (): void => {
    used++;
    if (used > draws) throw new Error(`tile drawer took more than its ${draws} RNG draws`);
  };
  const counted: Rng = {
    next: () => (spend(), rng.next()),
    int: (min, max) => (spend(), rng.int(min, max)),
    pick: (items) => (spend(), rng.pick(items)),
    chance: (p) => (spend(), rng.chance(p)),
  };
  const img = draw(counted);
  for (; used < draws; used++) rng.next();
  return img;
}

/**
 * One taller grass tuft around (x, y): three `moss-green` strands with
 * `lichen-green` tips 2 px long and a 3-px `swamp-deep` root below, spanning
 * x−1…x+1 and y−4…y+1.
 */
function grassTuft(img: PixelImage, x: number, y: number): void {
  img.fillRect(x, y - 4, 1, 2, LICHEN_GREEN); // centre strand, tallest
  img.fillRect(x, y - 2, 1, 3, MOSS_GREEN);
  img.fillRect(x - 1, y - 3, 1, 2, LICHEN_GREEN); // left strand
  img.fillRect(x - 1, y - 1, 1, 2, MOSS_GREEN);
  img.fillRect(x + 1, y - 2, 1, 2, LICHEN_GREEN); // right strand, shortest
  img.fillRect(x + 1, y, 1, 1, MOSS_GREEN);
  img.fillRect(x - 1, y + 1, 3, 1, SWAMP_DEEP); // root shadow
}

/**
 * Pumpkin Patch grass base (`nature` ramp): flat `swamp-green` with small,
 * low-contrast `moss-green` blade pairs (two 1×2 strands each), with no
 * dither or single-pixel speckle. The base is drawn from its own fixed seed
 * so every grass variant shares the same edges and the variants join
 * without a seam.
 */
function grassBase(): PixelImage {
  const rng = createRng('grass-base');
  const img = blank();
  img.fillRect(0, 0, S, S, SWAMP_GREEN);
  // blade pairs spread on a jittered 4×2 grid, each inside its 8×16 cell
  for (let i = 0; i < 8; i++) {
    const x = (i % 4) * 8 + rng.int(1, 6);
    const y = Math.floor(i / 4) * 16 + rng.int(2, 13);
    img.fillRect(x - 1, y - 1, 1, 2, MOSS_GREEN);
    img.fillRect(x + 1, y - 2, 1, 2, MOSS_GREEN);
  }
  return img;
}

/**
 * Resets every pixel inside [x0, x1)×[y0, y1) that shares its color with
 * none of its 4 neighbors to `ground`. Used only where a decoration is laid
 * over the grass base and may clip a blade strand to a single pixel.
 */
function clearStrays(
  img: PixelImage,
  ground: string,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): void {
  const strays: Array<[number, number]> = [];
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const c = pixelHex(img, x, y);
      const n = [
        pixelHex(img, x - 1, y),
        pixelHex(img, x + 1, y),
        pixelHex(img, x, y - 1),
        pixelHex(img, x, y + 1),
      ];
      if (c !== ground && n.every((h) => h !== c)) strays.push([x, y]);
    }
  }
  for (const [x, y] of strays) img.setPixel(x, y, ground);
}

const grass = (): PixelImage => grassBase();

/** Grass variant with four taller blade tufts, kept 2 px inside the Tile edges. */
function grassTufts(rng: Rng): PixelImage {
  const img = grassBase();
  for (let i = 0; i < 4; i++) {
    const x = (i % 2) * 14 + rng.int(4, 13);
    const y = Math.floor(i / 2) * 14 + rng.int(6, 14);
    grassTuft(img, x, y);
  }
  clearStrays(img, SWAMP_GREEN, 2, 2, S - 2, S - 2);
  return img;
}

/**
 * Grass variant with three fallen autumn leaves, kept 3 px inside the Tile
 * edges. Each leaf is a 4×2 `autumn-red` or `autumn-gold` blade (a red leaf
 * gets a 2-px `autumn-gold` highlight on its top-left) with a 1-px
 * `autumn-rust` shadow below and to the right.
 */
function grassLeaves(rng: Rng): PixelImage {
  return withDraws(rng, 9, (r) => {
    const img = grassBase();
    for (let i = 0; i < 3; i++) {
      const x = r.int(4, 24);
      const y = r.int(4, 24);
      const leaf = r.pick([AUTUMN_RED, AUTUMN_GOLD]);
      img.fillRect(x + 1, y + 2, 4, 1, AUTUMN_RUST); // shadow below …
      img.fillRect(x + 4, y + 1, 1, 1, AUTUMN_RUST); // … and to the right
      img.fillRect(x, y, 3, 1, leaf);
      img.fillRect(x, y + 1, 4, 1, leaf);
      if (leaf === AUTUMN_RED) img.fillRect(x, y, 2, 1, AUTUMN_GOLD);
    }
    clearStrays(img, SWAMP_GREEN, 3, 3, S - 3, S - 3);
    return img;
  });
}

/**
 * Packed dirt path (`wood` ramp, `iron` pebbles): a flat `oak-brown` field
 * with a few `dark-wood` clumps and lit pebbles laid out one per 8×8 cell, so
 * no two shapes overlap. A clump is a 6×3 rounded patch; a pebble is a 3×2
 * stone (`stone-grey` top, `iron-grey` lower side) with a 1-px
 * `rot-wood-dark` shadow below and to the right. Shapes stay inside their
 * cell, so the path tiles seamlessly with itself.
 */
function dirtPath(rng: Rng): PixelImage {
  return withDraws(rng, 154, (r) => {
    const img = blank();
    img.fillRect(0, 0, S, S, OAK_BROWN);
    for (let cell = 0; cell < 16; cell++) {
      const cx = (cell % 4) * 8;
      const cy = Math.floor(cell / 4) * 8;
      const kind = r.pick(['clump', 'clump', 'pebble', 'none', 'none', 'none'] as const);
      if (kind === 'clump') {
        const x = cx + r.int(0, 2);
        const y = cy + r.int(1, 4);
        img.fillRect(x + 1, y, 4, 1, DARK_WOOD);
        img.fillRect(x, y + 1, 6, 1, DARK_WOOD);
        img.fillRect(x + 1, y + 2, 4, 1, DARK_WOOD);
      } else if (kind === 'pebble') {
        const x = cx + r.int(1, 4);
        const y = cy + r.int(1, 4);
        img.fillRect(x, y, 2, 1, STONE_GREY);
        img.fillRect(x, y + 1, 3, 1, IRON_GREY);
        img.fillRect(x + 3, y + 1, 1, 2, ROT_WOOD_DARK); // shadow to the right …
        img.fillRect(x + 1, y + 2, 2, 1, ROT_WOOD_DARK); // … and below
      }
    }
    return img;
  });
}

/**
 * Pumpkin (`pumpkin` ramp): ribbed body lit from the upper left, green stem
 * with a curl, `void-black` outline, and a Drop_Shadow.
 */
function pumpkin(): PixelImage {
  const img = blank();
  drawPumpkinBody(img, 15.5, 20.5, 10.5, 7.5);
  img.fillRect(13, 13, 6, 1, PUMPKIN_DEEP); // dimple around the stem
  img.fillRect(15, 9, 2, 5, LEAF); // stem
  img.fillRect(15, 9, 1, 5, LEAF_BRIGHT);
  img.setPixel(16, 13, LEAF_DEEP);
  img.setPixel(17, 10, LEAF_LIGHT); // curl
  img.setPixel(18, 10, LEAF_LIGHT);
  img.setPixel(19, 11, LEAF_LIGHT);
  img.setPixel(19, 12, LEAF_DEEP);
  return dropShadow(outline(img, VOID_BLACK));
}

const GLYPHS: Readonly<Record<string, readonly string[]>> = {
  R: ['xx.', 'x.x', 'xx.', 'x.x', 'x.x'],
  I: ['x', 'x', 'x', 'x', 'x'],
  P: ['xx.', 'x.x', 'xx.', 'x..', 'x..'],
  B: ['xx.', 'x.x', 'xx.', 'x.x', 'xx.'],
  O: ['.x.', 'x.x', 'x.x', 'x.x', '.x.'],
  '!': ['x', 'x', 'x', '.', 'x'],
};

/**
 * Tombstone (`stone-grey` ramp): a rounded slab whose shaded right side shows
 * its thickness, an engraved "RIP", moss at the base, a grass tuft, a
 * `void-black` outline, and a Drop_Shadow.
 */
function tombstone(rng: Rng): PixelImage {
  const img = blank();
  const slab = (ox: number, hex: string): void => {
    img.fillRect(10 + ox, 12, 12, 15, hex);
    fillCircle(img, 16 + ox, 12.5, 6, hex);
  };
  slab(2, IRON_GREY); // side face, away from the light
  slab(0, STONE_GREY); // front face
  img.fillRect(23, 12, 1, 15, IRON_DARK); // far edge of the side face
  let gx = 11;
  for (const ch of ['R', 'I', 'P']) {
    const glyph = GLYPHS[ch] ?? [];
    glyph.forEach((row, gy) => {
      for (let i = 0; i < row.length; i++)
        if (row[i] === 'x') img.setPixel(gx + i, 15 + gy, IRON_DARK);
    });
    gx += (glyph[0]?.length ?? 0) + 1;
  }
  img.fillRect(12, 22, 8, 1, IRON_GREY); // engraved line
  line(img, 19, 8, 17, 12, IRON_GREY); // hairline crack
  for (let i = 0; i < 6; i++) {
    img.setPixel(rng.int(10, 14), rng.int(23, 26), rng.chance(0.6) ? MOSS_GREEN : LICHEN_GREEN);
  }
  img.fillRect(9, 27, 16, 2, DARK_WOOD); // earth at the base
  img.fillRect(9, 27, 16, 1, OAK_BROWN);
  for (let x = 8; x <= 25; x++) {
    if (rng.chance(0.5))
      img.setPixel(x, 26 + rng.int(0, 1), rng.chance(0.5) ? MOSS_GREEN : SWAMP_GREEN);
  }
  return dropShadow(outline(img, VOID_BLACK));
}

/** Wrought-iron fence (`iron` ramp) with spear finials; repeats horizontally. */
function ironFence(): PixelImage {
  const img = blank();
  for (const y of [12, 24]) {
    img.fillRect(0, y, S, 1, STONE_GREY);
    img.fillRect(0, y + 1, S, 1, IRON_GREY);
    img.fillRect(0, y + 2, S, 1, IRON_DARK);
  }
  for (let x = 3; x < S; x += 8) {
    img.fillRect(x, 6, 1, 25, STONE_GREY);
    img.fillRect(x + 1, 6, 1, 25, IRON_DARK);
    img.setPixel(x, 2, STONE_GREY); // spear tip
    img.fillRect(x - 1, 3, 4, 1, IRON_GREY);
    img.setPixel(x - 1, 3, STONE_GREY);
    img.fillRect(x, 4, 2, 2, IRON_GREY);
    img.setPixel(x + 1, 5, IRON_DARK);
  }
  return outline(img, VOID_BLACK);
}

/**
 * Open grave on grass: a dirt rim, the far inner wall's face falling into
 * darkness, a lit right inner wall, and a heap of dug earth in front.
 */
function openGrave(rng: Rng): PixelImage {
  const img = grassBase();
  img.fillRect(7, 4, 18, 20, OAK_BROWN); // rim
  img.fillRect(24, 4, 1, 20, DARK_WOOD);
  img.fillRect(8, 26, 18, 1, SWAMP_DEEP); // grass in the rim's shade
  img.fillRect(25, 5, 1, 21, SWAMP_DEEP);
  img.fillRect(9, 6, 14, 17, VOID_BLACK); // depth
  img.fillRect(9, 6, 14, 4, DARK_WOOD); // far wall, front face
  img.fillRect(9, 10, 14, 3, ROT_WOOD_DARK);
  img.fillRect(22, 6, 1, 11, DARK_WOOD); // right inner wall catches the light
  img.fillRect(9, 6, 1, 9, ROT_WOOD_DARK); // left inner wall in shade
  for (let i = 0; i < 6; i++) img.setPixel(rng.int(10, 21), rng.int(6, 9), ROT_WOOD_DARK);
  // heap of dug earth in front of the grave
  const inHeap = (x: number, y: number): boolean =>
    ((x + 0.5 - 16) / 11) ** 2 + ((y + 0.5 - 25) / 4) ** 2 <= 1;
  for (let y = 20; y < S; y++) {
    for (let x = 0; x < S; x++) {
      if (!inHeap(x, y)) continue;
      const edge = !inHeap(x + 1, y) || !inHeap(x, y + 1);
      img.setPixel(x, y, edge ? DARK_WOOD : OAK_BROWN);
    }
  }
  for (let y = 20; y < S; y++) {
    for (let x = 0; x < S - 1; x++) {
      if (inHeap(x, y) && !inHeap(x + 1, y + 1) && y + 1 < S)
        img.setPixel(x + 1, y + 1, SWAMP_DEEP);
    }
  }
  for (let i = 0; i < 10; i++) {
    const x = rng.int(7, 24);
    const y = rng.int(23, 27);
    if (inHeap(x, y)) img.setPixel(x, y, rng.chance(0.5) ? DARK_WOOD : ROT_WOOD_DARK);
  }
  return img;
}

// ---------------------------------------------------------------- object helpers

/** True when the pixel center lies inside the axis-aligned ellipse. */
const inEllipse = (x: number, y: number, cx: number, cy: number, rx: number, ry: number): boolean =>
  ((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 <= 1;

/** Makes one pixel fully transparent. */
const clear = (img: PixelImage, x: number, y: number): void => img.setPixel(x, y, VOID_BLACK, 0);

/**
 * Darkens the floor under an object: a `void-black` Drop_Shadow ellipse on
 * transparent pixels only. Callers center it below and to the right of the
 * object's footprint (light from the upper left).
 */
function groundShadow(img: PixelImage, cx: number, cy: number, rx: number, ry: number): void {
  for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
    for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
      if (x < 0 || y < 0 || x >= img.width || y >= img.height) continue;
      if (inEllipse(x, y, cx, cy, rx, ry) && !isOpaque(img, x, y)) {
        img.setPixel(x, y, VOID_BLACK, SHADOW_ALPHA);
      }
    }
  }
}

/** Rectangular Drop_Shadow on transparent pixels only (the floor under a table). */
function shadowRect(img: PixelImage, x0: number, y0: number, w: number, h: number): void {
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      if (x >= 0 && y >= 0 && x < img.width && y < img.height && !isOpaque(img, x, y)) {
        img.setPixel(x, y, VOID_BLACK, SHADOW_ALPHA);
      }
    }
  }
}

/** A faint halo of light on transparent pixels around a flame or bulb. */
function glow(
  img: PixelImage,
  cx: number,
  cy: number,
  r: number,
  hex: string,
  alpha: number,
): void {
  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
    for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      if (x < 0 || y < 0 || x >= img.width || y >= img.height) continue;
      if (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) <= r && !isOpaque(img, x, y)) {
        img.setPixel(x, y, hex, alpha);
      }
    }
  }
}

/** Copies the Tile at cell (`col`, `row`) out of a multi-tile canvas. */
function crop(img: PixelImage, col: number, row: number): PixelImage {
  const out = blank();
  for (let y = 0; y < S; y++) {
    const from = ((row * S + y) * img.width + col * S) * 4;
    out.data.set(img.data.subarray(from, from + S * 4), y * S * 4);
  }
  return out;
}

/**
 * Shades a shape lit from the upper left with three hard-edged steps: `dark`
 * on its lower-right rim, `light` on its upper-left rim, and `base` inside.
 * No dither and no isolated pixels, so the silhouette stays clean.
 */
function shadeShape(
  img: PixelImage,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  inside: (x: number, y: number) => boolean,
  light: string,
  base: string,
  dark: string,
): void {
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (!inside(x, y)) continue;
      let hex = base;
      if (!inside(x + 1, y) || !inside(x, y + 1)) hex = dark;
      else if (!inside(x - 1, y) || !inside(x, y - 1)) hex = light;
      img.setPixel(x, y, hex);
    }
  }
}

/**
 * One leaf: an ellipse `len` long and `wid` wide pointing along `angle`
 * (radians, screen space), shaded in three `foliage` steps by `shadeShape`
 * (lit upper-left rim, `leaf` body, `leaf-deep` lower-right rim). Leaves
 * drawn back to front separate cleanly by their dark rims. `slits` draws a
 * monstera leaf: a lit `leaf-light` midrib and split edges cut as short
 * `leaf-deep` lines.
 */
function drawLeaf(
  img: PixelImage,
  cx: number,
  cy: number,
  len: number,
  wid: number,
  angle: number,
  slits = false,
): void {
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  const along = (x: number, y: number): readonly [number, number] => {
    const px = x + 0.5 - cx;
    const py = y + 0.5 - cy;
    return [px * ca + py * sa, -px * sa + py * ca];
  };
  const inside = (x: number, y: number): boolean => {
    const [a, b] = along(x, y);
    return (a / len) ** 2 + (b / wid) ** 2 <= 1;
  };
  const r = Math.ceil(len) + 1;
  const x0 = Math.floor(cx - r);
  const y0 = Math.floor(cy - r);
  const x1 = Math.ceil(cx + r);
  const y1 = Math.ceil(cy + r);
  shadeShape(img, x0, y0, x1, y1, inside, LEAF_LIGHT, LEAF, LEAF_DEEP);
  if (!slits) return;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (!inside(x, y)) continue;
      const [a, b] = along(x, y);
      if (Math.abs(b) < 0.75 && Math.abs(a) < len * 0.7) img.setPixel(x, y, LEAF_LIGHT); // midrib
      if (Math.abs(b) < wid * 0.5) continue;
      for (const k of [-0.4, 0.15]) {
        if (Math.abs(a - len * k - Math.abs(b) * 0.6) < 0.5) img.setPixel(x, y, LEAF_DEEP);
      }
    }
  }
}

const deg = (d: number): number => (d * Math.PI) / 180;

/** Shades the pumpkin body (`pumpkin` ramp): ribbed lobes lit from the upper left. */
function drawPumpkinBody(img: PixelImage, cx: number, cy: number, rx: number, ry: number): void {
  const inside = (x: number, y: number): boolean => inEllipse(x, y, cx, cy, rx, ry);
  const x0 = Math.max(0, Math.floor(cx - rx));
  const x1 = Math.min(img.width - 1, Math.ceil(cx + rx));
  const y0 = Math.max(0, Math.floor(cy - ry));
  const y1 = Math.min(img.height - 1, Math.ceil(cy + ry));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) if (inside(x, y)) img.setPixel(x, y, PUMPKIN);
  }
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (!inside(x, y)) continue;
      const u = (x + 0.5 - cx) / rx; // -1 … 1 across
      const w = Math.sqrt(Math.max(0, 1 - ((y + 0.5 - cy) / ry) ** 2)); // half-width at this row
      const rib = Math.abs(Math.abs(u) - 0.45 * w);
      if (!inside(x + 1, y) || !inside(x, y + 1) || u > 0.6) img.setPixel(x, y, PUMPKIN_DEEP);
      else if (rib < 0.06)
        img.setPixel(x, y, PUMPKIN_DEEP); // groove between lobes
      else if (!inside(x - 1, y) || !inside(x, y - 1)) img.setPixel(x, y, PUMPKIN_LIGHT);
      else if (u < -0.15 && u > -0.35 && y < cy + 2) img.setPixel(x, y, PUMPKIN_LIGHT); // lobe sheen
    }
  }
}

/** Draws a glyph from `GLYPHS` with its top-left at (x, y); returns the advance. */
function glyph(img: PixelImage, ch: string, x: number, y: number, hex: string): number {
  const rows = GLYPHS[ch] ?? [];
  rows.forEach((row, gy) => {
    for (let i = 0; i < row.length; i++) if (row[i] === 'x') img.setPixel(x + i, y + gy, hex);
  });
  return (rows[0]?.length ?? 0) + 1;
}

// ---------------------------------------------------------------- objects: furniture helpers
//
// Micro Detail rules (art-direction.md): every object gets a clean silhouette
// with one `void-black` outline, 1-pixel highlights on its top-left edges
// only, 3–4 shades per material from one family, and hard edges with no
// dither or speckle. Furniture shows its top surface and a front face one
// ramp step darker, and casts a `void-black` Drop_Shadow below and to the right.

/**
 * Fills a rectangle lit from the upper left: `light` on the top row and the
 * left column, `dark` on the bottom row and the right column, `base` inside.
 */
function bevel(
  img: PixelImage,
  x: number,
  y: number,
  w: number,
  h: number,
  base: string,
  light: string,
  dark: string,
): void {
  img.fillRect(x, y, w, h, base);
  img.fillRect(x, y, w, 1, light);
  img.fillRect(x, y, 1, h, light);
  img.fillRect(x, y + h - 1, w, 1, dark);
  img.fillRect(x + w - 1, y, 1, h, dark);
}

/** Clears the four corner pixels of a rectangle, rounding it by one pixel. */
function roundCorners(img: PixelImage, x: number, y: number, w: number, h: number): void {
  clear(img, x, y);
  clear(img, x + w - 1, y);
  clear(img, x, y + h - 1);
  clear(img, x + w - 1, y + h - 1);
}

/** Draws ASCII-art rows (see `fromAscii`) onto `img` with their top-left at (x, y). */
function sprite(
  img: PixelImage,
  rows: readonly string[],
  legend: Readonly<Record<string, string>>,
  x: number,
  y: number,
): void {
  blit(img, fromAscii(rows, legend), x, y);
}

/**
 * Small shadows of items standing on a surface: every `surface` pixel whose
 * upper-left neighbor is an item (opaque, not one of the surface's own
 * colors) turns `shade`, so each item casts a 1-pixel shadow down and to the
 * right on the desk or table it stands on.
 */
function itemShadows(
  img: PixelImage,
  surface: string,
  own: readonly string[],
  shade: string,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): void {
  const src = copy(img);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (pixelHex(src, x, y) !== surface) continue;
      const n = pixelHex(src, x - 1, y - 1);
      if (n !== null && n !== surface && !own.includes(n)) img.setPixel(x, y, shade);
    }
  }
}

/** Finishes an object: `void-black` outline, then the hard-edged Drop_Shadow. */
const finish = (img: PixelImage): PixelImage => dropShadow(outline(img, VOID_BLACK));

// ---------------------------------------------------------------- objects: single-tile furniture

/**
 * Office chair seen from behind and above, as it sits on the Tile below a
 * desk facing it: the seat's top shows above a tall rounded backrest, with
 * armrests at the sides, a gas lift, and a five-star base on casters. One
 * `metal` ramp: `charcoal` shadow, `slate` body, `steel` lit edges, and a
 * `chrome` highlight on the backrest's top edge. This is the back view
 * (`office-chair`, facing up); `office-chair-front` faces down, and
 * `office-chair-left` / `office-chair-right` are named by the direction the
 * seat faces.
 */
function officeChair(): PixelImage {
  const img = blank();
  // five-star base and casters
  for (const [x, y] of [
    [6, 28],
    [25, 28],
    [10, 30],
    [21, 30],
  ] as const) {
    line(img, 16, 26, x, y, CHARCOAL);
    img.fillRect(x - (x < 16 ? 1 : 0), y, 2, 1, SLATE);
  }
  img.fillRect(15, 22, 2, 5, STEEL); // gas lift
  img.fillRect(16, 22, 1, 5, SLATE);
  // seat behind the backrest, seen from above: wider than the backrest and
  // lit, so it shows as a cushion above and beside it
  bevel(img, 6, 4, 20, 9, STEEL, CHROME, SLATE);
  roundCorners(img, 6, 4, 20, 9);
  // armrests
  for (const ax of [3, 26]) {
    bevel(img, ax, 8, 3, 10, CHARCOAL, SLATE, CHARCOAL);
    clear(img, ax, 8);
  }
  // backrest: lit top and left edges, shaded right side and bottom
  bevel(img, 8, 9, 16, 14, SLATE, STEEL, CHARCOAL);
  img.fillRect(10, 9, 12, 1, CHROME);
  img.fillRect(9, 19, 14, 1, CHARCOAL); // lumbar seam
  roundCorners(img, 8, 9, 16, 14);
  return finish(img);
}

/** Five-star chair base on casters with a gas lift from `liftTop` down to the hub. */
function chairBase(img: PixelImage, liftTop: number): void {
  for (const [x, y] of [
    [6, 28],
    [25, 28],
    [10, 30],
    [21, 30],
  ] as const) {
    line(img, 16, 26, x, y, CHARCOAL);
    img.fillRect(x - (x < 16 ? 1 : 0), y, 2, 1, SLATE);
  }
  img.fillRect(15, liftTop, 2, 27 - liftTop, STEEL);
  img.fillRect(16, liftTop, 1, 27 - liftTop, SLATE);
}

/**
 * Office chair seen from the front and above (`office-chair-front`), as it
 * sits on the Tile above a table facing down toward it: the tall backrest
 * stands at the back (top of the Tile) with its cushioned front showing, and
 * the lit seat cushion lies in front of it, the reverse of the back view.
 * Same `metal` ramp and base as `office-chair`.
 */
function officeChairFront(): PixelImage {
  const img = blank();
  chairBase(img, 22);
  // backrest at the back, its front cushion facing the camera
  bevel(img, 8, 2, 16, 13, SLATE, STEEL, CHARCOAL);
  img.fillRect(10, 2, 12, 1, CHROME);
  img.fillRect(10, 8, 12, 1, CHARCOAL); // cushion seam
  roundCorners(img, 8, 2, 16, 13);
  // seat in front of the backrest: lit top, front edge one step darker
  bevel(img, 6, 13, 20, 7, STEEL, CHROME, SLATE);
  img.fillRect(6, 19, 20, 2, SLATE);
  img.fillRect(7, 20, 18, 1, CHARCOAL);
  roundCorners(img, 6, 13, 20, 8);
  // armrests beside the seat
  for (const ax of [3, 26]) {
    bevel(img, ax, 11, 3, 10, CHARCOAL, SLATE, CHARCOAL);
    clear(img, ax, 11);
  }
  return finish(img);
}

/**
 * Office chair seen from the side and above, named by the direction its seat
 * faces: `office-chair-right` faces right (it sits on a table's left side)
 * and `office-chair-left` faces left (it sits on a table's right side). The
 * backrest stands edge-on at the back, the lit seat reaches toward the facing
 * direction, and the near armrest runs over the seat. Light stays upper left
 * for both facings, so the left facing is redrawn, not mirrored.
 */
function officeChairSide(facing: 'left' | 'right'): PixelImage {
  const img = blank();
  // x of a w-wide rectangle drawn for a right-facing chair, flipped for left
  const fx = (x: number, w: number): number => (facing === 'right' ? x : S - x - w);
  chairBase(img, 21);
  // seat: lit top surface, front (camera-side) face one step darker
  bevel(img, fx(9, 17), 13, 17, 6, STEEL, CHROME, SLATE);
  img.fillRect(fx(9, 17), 18, 17, 2, SLATE);
  img.fillRect(fx(10, 15), 19, 15, 1, CHARCOAL);
  roundCorners(img, fx(9, 17), 13, 17, 7);
  // backrest edge-on at the back of the seat
  bevel(img, fx(6, 5), 2, 5, 19, SLATE, STEEL, CHARCOAL);
  img.fillRect(fx(7, 3), 2, 3, 1, CHROME);
  roundCorners(img, fx(6, 5), 2, 5, 19);
  // near armrest: a pad running over the back half of the seat
  bevel(img, fx(11, 9), 10, 9, 3, SLATE, STEEL, CHARCOAL);
  return finish(img);
}

/** Office-chair-sized armchair in the `fabric` ramp (`plum`), drawn like the sofa. */
function armchair(): PixelImage {
  const img = blank();
  drawCouch(img, 3, 28, []);
  return finish(img);
}

/**
 * Bean bag in the `base` purples (never pumpkin orange): a soft slouched
 * blob, a low wide base with a lump rising at the back, a sunken seat, a
 * `lilac-ash` lit rim and highlight streak, `heather-purple` body,
 * `bruised-purple` front and lower-right rim, and a `bruised-purple-deep`
 * crease where it meets the floor.
 */
function beanBag(): PixelImage {
  const img = blank();
  const base = (x: number, y: number): boolean => inEllipse(x, y, 16, 21.5, 12.5, 7.5);
  const lump = (x: number, y: number): boolean => inEllipse(x, y, 14.5, 13.5, 9, 6.5);
  const inside = (x: number, y: number): boolean => base(x, y) || lump(x, y);
  shadeShape(img, 0, 0, S - 1, S - 1, inside, LILAC_ASH, HEATHER_PURPLE, BRUISED_PURPLE);
  // front face of the base, one step darker, below a hard line
  for (let y = 24; y < S; y++) {
    for (let x = 0; x < S; x++) {
      if (base(x, y) && !lump(x, y)) img.setPixel(x, y, BRUISED_PURPLE);
    }
  }
  for (let x = 0; x < S; x++) {
    for (let y = S - 1; y >= 0; y--) {
      if (inside(x, y)) {
        if (inside(x - 1, y) && inside(x + 1, y)) img.setPixel(x, y, BRUISED_PURPLE_DEEP);
        break;
      }
    }
  }
  // seat dimple: shaded upper-left inner wall, lit lower-right lip
  const seat = (x: number, y: number): boolean => inEllipse(x, y, 17, 19.5, 6.5, 2.5);
  for (let y = 15; y < 24; y++) {
    for (let x = 8; x < 26; x++) {
      if (!seat(x, y)) continue;
      img.setPixel(x, y, !seat(x - 1, y - 1) || !seat(x, y - 1) ? BRUISED_PURPLE : HEATHER_PURPLE);
    }
  }
  // highlight streak on the back lump
  img.fillRect(9, 10, 3, 1, LILAC_ASH);
  img.fillRect(8, 11, 2, 1, LILAC_ASH);
  return finish(img);
}

/**
 * Leafy potted plant: seven broad leaves fanned back to front, each in three
 * clean `foliage` steps, over an `oak-brown` pot with a lit rim, a darker
 * front, and a shaded right side.
 */
function pottedPlant(): PixelImage {
  const img = blank();
  const leaves: ReadonlyArray<readonly [angle: number, dist: number, len: number]> = [
    [-90, 10, 6.5],
    [-125, 9, 6],
    [-55, 9, 6],
    [-160, 7, 5.5],
    [-20, 7, 5.5],
    [-105, 5, 5],
    [-72, 5, 5],
  ];
  const bx = 16;
  const by = 19;
  const placed = leaves
    .map(([a, dist, len]) => ({
      a: deg(a),
      len,
      x: bx + Math.cos(deg(a)) * dist,
      y: by + Math.sin(deg(a)) * dist,
    }))
    .sort((p, q) => p.y - q.y);
  for (const p of placed) drawLeaf(img, p.x, p.y, p.len, p.len * 0.5, p.a);
  // pot: lit rim top, darker front face, shaded right side
  img.fillRect(9, 19, 14, 3, OAK_BROWN);
  img.fillRect(11, 20, 10, 1, ROT_WOOD_DARK); // soil inside the rim
  img.fillRect(9, 21, 14, 1, DARK_WOOD);
  for (let y = 22; y <= 29; y++) {
    const inset = y >= 27 ? 1 : 0;
    img.fillRect(10 + inset, y, 12 - inset * 2, 1, DARK_WOOD);
    img.setPixel(10 + inset, y, OAK_BROWN);
    img.setPixel(21 - inset, y, ROT_WOOD_DARK);
  }
  return finish(img);
}

/**
 * Fridge in `chrome` and `bone-white` (art-direction.md): a `bone-white` top
 * and lit left edge, a stainless `chrome` front with a `steel` freezer seam
 * and shaded right side, `slate` handles, a sticky note and a pumpkin
 * magnet, and a `slate` kick plate. A counter segment runs from the fridge's
 * right side to the Tile edge, so the fridge joins the coffee machine and the
 * `kitchen-counter` run on its right without a seam.
 */
function fridge(): PixelImage {
  const img = blank();
  drawCounter(img, 25, S - 1, false);
  img.fillRect(7, 1, 18, 3, BONE_WHITE); // top surface
  img.fillRect(7, 4, 18, 24, CHROME); // stainless front face
  img.fillRect(7, 4, 1, 24, BONE_WHITE); // lit left edge
  img.fillRect(23, 4, 2, 24, STEEL); // shaded side
  img.fillRect(8, 11, 15, 1, STEEL); // freezer door seam
  img.fillRect(7, 28, 18, 2, SLATE); // kick plate
  img.fillRect(9, 6, 1, 4, SLATE); // handles
  img.fillRect(9, 14, 1, 8, SLATE);
  img.fillRect(15, 15, 4, 3, CANDY_PINK); // sticky note
  img.fillRect(16, 16, 2, 1, MAGENTA);
  img.fillRect(18, 6, 2, 2, PUMPKIN); // pumpkin magnet
  img.setPixel(18, 6, PUMPKIN_LIGHT);
  img.setPixel(19, 5, LEAF);
  roundCorners(img, 7, 1, 18, 29);
  return finish(img);
}

/**
 * Coffee machine on a kitchen-counter segment (`charcoal` body with `slate`
 * lit edges and `chrome` details): a display, buttons, a nozzle over a
 * `bone-white` cup on a drip tray. The counter runs edge to edge, so the Tile
 * slots into a `kitchen-counter` run without a seam.
 */
function coffeeMachine(): PixelImage {
  const img = blank();
  drawCounter(img, 0, S - 1, false);
  bevel(img, 7, 2, 17, 16, CHARCOAL, SLATE, CHARCOAL);
  img.fillRect(8, 2, 15, 1, STEEL); // lit top edge
  img.fillRect(9, 4, 6, 2, WATER_BLUE); // display
  img.setPixel(18, 4, CHROME); // buttons
  img.setPixel(20, 4, CHROME);
  img.fillRect(10, 8, 11, 8, SLATE); // brewing bay
  img.fillRect(14, 8, 3, 2, CHROME); // nozzle
  img.fillRect(16, 8, 1, 2, STEEL);
  img.fillRect(13, 12, 5, 3, BONE_WHITE); // cup
  img.fillRect(17, 12, 1, 3, BONE);
  img.fillRect(18, 13, 1, 1, BONE);
  img.fillRect(14, 12, 3, 1, DARK_WOOD); // coffee
  img.fillRect(10, 15, 11, 1, STEEL); // drip tray
  itemShadows(img, CHROME, [STEEL], STEEL, 0, 12, S - 1, 19);
  return finish(img);
}

/**
 * Water cooler: a `water-blue` bottle with ribs and glare on a `steel`
 * cabinet with a `chrome` top, hot and cold taps, a drip tray, and a cup tube.
 */
function waterCooler(): PixelImage {
  const img = blank();
  // cabinet
  img.fillRect(10, 17, 12, 2, CHROME);
  img.fillRect(10, 19, 12, 10, STEEL);
  img.fillRect(21, 17, 1, 12, SLATE);
  img.fillRect(10, 28, 12, 1, SLATE);
  img.fillRect(10, 19, 1, 9, CHROME);
  img.fillRect(12, 20, 8, 5, SLATE); // recessed tap bay
  img.fillRect(13, 21, 2, 1, WATER_BLUE); // cold tap
  img.fillRect(17, 21, 2, 1, WAX_RED); // hot tap
  img.fillRect(12, 24, 8, 1, CHARCOAL); // drip tray
  img.fillRect(11, 26, 10, 1, SLATE); // door seam
  // cup tube
  img.fillRect(22, 18, 2, 6, CHROME);
  img.fillRect(23, 18, 1, 6, STEEL);
  img.fillRect(22, 24, 2, 2, BONE_WHITE);
  // bottle: rounded base on top, ribs, neck into the cabinet
  img.fillRect(14, 15, 4, 2, SKY_BLUE);
  img.fillRect(17, 15, 1, 2, WATER_BLUE);
  for (let y = 3; y <= 14; y++) {
    for (let x = 11; x <= 20; x++) {
      if ((y === 3 || y === 14) && (x === 11 || x === 20)) continue;
      let hex = x <= 15 ? SKY_BLUE : WATER_BLUE;
      if (x === 12 || x === 13) hex = GLASS_LIGHT;
      if (y === 3) hex = x <= 16 ? GLASS_LIGHT : SKY_BLUE; // lit top
      if ((y === 7 || y === 11) && x !== 12 && x !== 13) hex = x <= 15 ? GLASS_LIGHT : SKY_BLUE;
      img.setPixel(x, y, hex);
    }
  }
  img.setPixel(17, 9, GLASS_LIGHT); // bubbles
  img.setPixel(18, 13, SKY_BLUE);
  img.setPixel(16, 5, SKY_BLUE);
  const out = dropShadow(outline(img, VOID_BLACK));
  groundShadow(out, 18, 29.5, 8, 2);
  return out;
}

/** Book spine colors as [base, highlight] pairs, each from one palette family. */
const BOOKS: ReadonlyArray<readonly [string, string]> = [
  [WAX_RED, CANDY_PINK],
  [WATER_BLUE, SKY_BLUE],
  [LEAF, LEAF_LIGHT],
  [PUMPKIN, PUMPKIN_LIGHT],
  [PLUM, MAGENTA],
  [TEAL_CARPET, TEAL_CARPET_LIGHT],
  [BRUISED_PURPLE, HEATHER_PURPLE],
  [AUTUMN_RED, AUTUMN_GOLD],
  [BLOOD_RED, WAX_RED],
];

/**
 * Bookshelf: an `oak-brown` top, a `dark-wood` frame one step darker, three
 * shelves of colorful books with lit spines and gilt bands, and a little
 * jack-o'-lantern on the middle shelf.
 */
function bookshelf(rng: Rng): PixelImage {
  const img = blank();
  img.fillRect(2, 1, 27, 3, OAK_BROWN); // top surface
  img.fillRect(2, 4, 27, 24, DARK_WOOD); // front frame
  img.fillRect(2, 4, 1, 24, OAK_BROWN); // lit left edge
  img.fillRect(28, 4, 1, 24, ROT_WOOD_DARK); // shaded right edge
  img.fillRect(2, 26, 27, 2, ROT_WOOD_DARK); // plinth
  for (const top of [5, 12, 19]) {
    img.fillRect(4, top, 23, 6, ROT_WOOD_DARK); // back panel
    img.fillRect(4, top + 6, 23, 1, OAK_BROWN); // lit shelf lip
    const bottom = top + 5;
    const end = top === 12 ? 21 : 26;
    let x = 4;
    while (x <= end) {
      if (rng.chance(0.1)) {
        x += 1;
        continue;
      }
      const w = Math.min(rng.int(2, 3), end + 1 - x);
      const h = rng.int(3, 6);
      const [base, light] = rng.pick(BOOKS);
      img.fillRect(x, bottom - h + 1, w, h, base);
      img.fillRect(x, bottom - h + 1, 1, h, light);
      if (h >= 5 && rng.chance(0.5)) img.fillRect(x, bottom - h + 3, w, 1, GILT_GOLD);
      x += w;
    }
  }
  // tiny jack-o'-lantern on the middle shelf
  img.fillRect(22, 14, 4, 4, PUMPKIN);
  img.fillRect(22, 14, 4, 1, PUMPKIN_LIGHT);
  img.fillRect(25, 15, 1, 3, PUMPKIN_DEEP);
  img.setPixel(23, 15, FLAME_YELLOW);
  img.setPixel(24, 15, FLAME_YELLOW);
  img.fillRect(23, 16, 2, 1, CANDLE_AMBER);
  img.setPixel(24, 13, LEAF);
  return dropShadow(outline(img, VOID_BLACK));
}

/**
 * Server rack (`metal` ramp): a `steel` top with a `chrome` lit edge, a
 * `slate` cabinet face one step darker with a `charcoal` shaded side, and
 * five evenly spaced rack units, each with a lit top lip, two status lights
 * in a fixed pattern, and a row of vent slots.
 */
function serverRack(): PixelImage {
  const img = blank();
  img.fillRect(6, 2, 20, 3, STEEL); // top surface
  img.fillRect(6, 2, 20, 1, CHROME);
  img.fillRect(6, 5, 19, 23, SLATE); // front face
  img.fillRect(6, 5, 1, 23, STEEL); // lit left edge
  img.fillRect(25, 5, 1, 23, CHARCOAL); // shaded side
  const second = [WATER_BLUE, LICHEN_GREEN, AUTUMN_GOLD, LICHEN_GREEN, WATER_BLUE];
  for (let i = 0; i < 5; i++) {
    const y0 = 6 + i * 4;
    img.fillRect(8, y0, 16, 3, CHARCOAL);
    img.fillRect(8, y0, 16, 1, IRON_GREY); // lit lip of the unit
    img.setPixel(9, y0 + 1, LICHEN_GREEN);
    img.setPixel(11, y0 + 1, second[i] ?? LICHEN_GREEN);
    for (const vx of [15, 18, 21]) img.fillRect(vx, y0 + 1, 2, 1, SLATE); // vent slots
  }
  img.fillRect(8, 26, 16, 1, CHARCOAL); // base vent
  img.fillRect(7, 28, 3, 1, CHARCOAL); // feet
  img.fillRect(22, 28, 3, 1, CHARCOAL);
  return finish(img);
}

// ---------------------------------------------------------------- objects: single-tile décor

const JACK_FACE = [
  '..x........x..',
  '.xxx......xxx.',
  'xxxxx....xxxxx',
  '......xx......',
  '.....xxxx.....',
  'x............x',
  'xx..xxxxxx..xx',
  '.xxxxxxxxxxxx.',
  '..xxx.xx.xxx..',
  '....x....x....',
];

/**
 * Jack-o'-lantern: a `pumpkin`-ramp body with a carved face lit from inside,
 * `flame-yellow` at the core, `candle-amber` toward the edges, and
 * `candle-orange` on the cut wall at the top of each opening.
 */
function jackOLantern(): PixelImage {
  const img = blank();
  drawPumpkinBody(img, 15.5, 19.5, 12.5, 9);
  img.fillRect(13, 11, 6, 1, PUMPKIN_DEEP); // dimple around the stem
  img.fillRect(15, 6, 3, 5, LEAF);
  img.fillRect(15, 6, 1, 5, LEAF_BRIGHT);
  img.fillRect(17, 6, 1, 5, LEAF_DEEP);
  img.setPixel(18, 6, LEAF_LIGHT);
  img.setPixel(19, 7, LEAF_LIGHT);
  const ox = 9;
  const oy = 14;
  const carved = (c: number, r: number): boolean => JACK_FACE[r]?.[c] === 'x';
  for (let r = 0; r < JACK_FACE.length; r++) {
    for (let c = 0; c < 14; c++) {
      if (!carved(c, r)) continue;
      let hex = CANDLE_AMBER;
      if (!carved(c, r - 1)) hex = CANDLE_ORANGE;
      else if (carved(c - 1, r) || carved(c + 1, r)) hex = FLAME_YELLOW;
      img.setPixel(ox + c, oy + r, hex);
    }
  }
  return dropShadow(outline(img, VOID_BLACK));
}

/** Draws a 2-pixel-wide flame whose wick is at (x, wickY), plus its glow. */
function flame(img: PixelImage, x: number, wickY: number): void {
  img.setPixel(x, wickY, CHARCOAL);
  img.setPixel(x, wickY - 1, CANDLE_ORANGE);
  img.setPixel(x + 1, wickY - 1, EMBER_RED);
  img.setPixel(x, wickY - 2, CANDLE_AMBER);
  img.setPixel(x + 1, wickY - 2, CANDLE_ORANGE);
  img.setPixel(x, wickY - 3, FLAME_YELLOW);
  img.setPixel(x + 1, wickY - 3, CANDLE_AMBER);
  img.setPixel(x, wickY - 4, FLAME_YELLOW);
}

/**
 * Three pillar candles on a stone dish: `bone-white` tops, `bone` fronts
 * shading to `parchment-shadow`, wax drips, and flames with a warm glow.
 */
function candle(): PixelImage {
  const img = blank();
  img.fillRect(7, 26, 18, 2, STONE_GREY); // dish top
  img.fillRect(8, 28, 16, 1, IRON_GREY); // dish front
  clear(img, 7, 27);
  clear(img, 24, 27);
  const candles: ReadonlyArray<readonly [x: number, w: number, top: number]> = [
    [9, 4, 13],
    [14, 5, 9],
    [20, 4, 16],
  ];
  for (const [x, w, top] of candles) {
    img.fillRect(x, top, w, 1, BONE_WHITE); // top surface
    img.fillRect(x, top + 1, w, 26 - top - 1, BONE); // front face
    img.fillRect(x, top + 1, 1, 26 - top - 1, BONE_WHITE);
    img.fillRect(x + w - 1, top + 1, 1, 26 - top - 1, PARCHMENT_SHADOW);
    img.fillRect(x + 1, top + 1, 1, 3, BONE_WHITE); // wax drip
  }
  const out = dropShadow(outline(img, VOID_BLACK));
  for (const [x, w, top] of candles) flame(out, x + (w >> 1) - 1 + (w % 2), top - 1);
  for (const [x, w, top] of candles) glow(out, x + w / 2, top - 3, 3.2, CANDLE_AMBER, 64);
  return out;
}

/**
 * Cauldron coffee pot: a `charcoal` cauldron lit `slate` on the upper left,
 * a `steel` rim around bubbling `lichen-green` brew, a spout, three feet, and
 * a curl of steam.
 */
function cauldronCoffeePot(): PixelImage {
  const img = blank();
  img.fillRect(9, 26, 2, 3, CHARCOAL); // feet
  img.fillRect(21, 26, 2, 3, CHARCOAL);
  img.fillRect(15, 27, 2, 2, CHARCOAL);
  img.fillRect(25, 15, 3, 2, CHARCOAL); // spout
  img.setPixel(27, 14, SLATE);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      if (!inEllipse(x, y, 16, 20, 10, 7.5)) continue;
      const s = (x + 0.5 - 16) / 10 + (y + 0.5 - 20) / 7.5;
      let hex = CHARCOAL;
      if (s < -0.7) hex = SLATE;
      if (s < -1.05 && inEllipse(x, y, 16, 20, 9, 6.5)) hex = STEEL;
      img.setPixel(x, y, hex);
    }
  }
  // rim: lit top surface, slate front lip
  for (let y = 9; y < 17; y++) {
    for (let x = 4; x < 28; x++) {
      if (!inEllipse(x, y, 16, 13, 11, 3)) continue;
      img.setPixel(x, y, inEllipse(x, y + 1, 16, 13, 11, 3) ? STEEL : SLATE);
    }
  }
  for (let y = 10; y < 16; y++) {
    for (let x = 6; x < 26; x++) {
      if (!inEllipse(x, y, 16, 13, 9, 1.8)) continue;
      img.setPixel(x, y, inEllipse(x, y - 1, 16, 13, 9, 1.8) ? LICHEN_GREEN : MOSS_GREEN);
    }
  }
  img.setPixel(7, 12, CHROME); // rim glint
  img.setPixel(8, 11, CHROME);
  img.setPixel(12, 13, LEAF_BRIGHT); // bubbles
  img.setPixel(18, 12, LEAF_BRIGHT);
  img.setPixel(19, 13, MOSS_GREEN);
  img.setPixel(11, 16, LICHEN_GREEN); // drip down the side
  img.setPixel(11, 17, LICHEN_GREEN);
  img.setPixel(11, 18, MOSS_GREEN);
  const out = dropShadow(outline(img, VOID_BLACK));
  for (const [x, y] of [
    [14, 8],
    [15, 7],
    [15, 6],
    [14, 5],
    [14, 4],
    [18, 8],
    [19, 7],
    [19, 6],
    [18, 5],
  ] as const) {
    out.setPixel(x, y, BONE_WHITE, 128);
  }
  groundShadow(out, 18, 29.5, 9, 2);
  return out;
}

/**
 * Ghost plush: a `bone-white` dome with a wavy hem, shaded `bone` on the
 * lower right, stubby arms, `void-black` eyes with glints, and pink blush.
 */
function ghostPlush(): PixelImage {
  const img = blank();
  const inside = (x: number, y: number): boolean => {
    if (y < 15) return Math.hypot(x + 0.5 - 16, y + 0.5 - 15) <= 7;
    if (x < 9 || x > 22) return false;
    return y <= 23 + ([0, 1, 1, 0][(x - 9) % 4] ?? 0);
  };
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      if (!inside(x, y)) continue;
      let hex = BONE_WHITE;
      if (x + 0.5 - 16 + (y - 15) * 0.4 > 4) hex = BONE;
      if (!inside(x, y + 1)) hex = PARCHMENT_SHADOW;
      img.setPixel(x, y, hex);
    }
  }
  img.fillRect(7, 17, 2, 2, BONE_WHITE); // arms
  img.fillRect(23, 17, 2, 2, BONE);
  img.fillRect(12, 13, 2, 3, VOID_BLACK); // eyes
  img.fillRect(18, 13, 2, 3, VOID_BLACK);
  img.setPixel(12, 13, BONE_WHITE);
  img.setPixel(18, 13, BONE_WHITE);
  img.fillRect(15, 18, 2, 1, VOID_BLACK); // mouth
  img.fillRect(10, 17, 2, 1, CANDY_PINK); // blush
  img.fillRect(20, 17, 2, 1, CANDY_PINK);
  const out = dropShadow(outline(img, VOID_BLACK));
  groundShadow(out, 18, 27.5, 9, 2);
  return out;
}

/**
 * Cobweb in the top-left corner of a room: radial threads in `lilac-ash`,
 * sagging `bone-white` spiral threads, both semi-transparent, and a small
 * spider on a thread.
 */
function cobwebTl(): PixelImage {
  const img = blank();
  const threads = [0.12, 0.48, 0.8, 1.1, 1.45];
  const lengths = [24, 26, 27, 26, 24];
  threads.forEach((a, i) => {
    const len = lengths[i] ?? 24;
    line(img, 0, 0, Math.round(Math.cos(a) * len), Math.round(Math.sin(a) * len), LILAC_ASH, 176);
  });
  for (const r of [5, 10, 15, 20]) {
    for (let i = 0; i + 1 < threads.length; i++) {
      const a0 = threads[i] ?? 0;
      const a1 = threads[i + 1] ?? 0;
      const mid = (a0 + a1) / 2;
      const rm = r * 0.86; // the thread sags toward the corner
      const p0 = [Math.round(Math.cos(a0) * r), Math.round(Math.sin(a0) * r)] as const;
      const pm = [Math.round(Math.cos(mid) * rm), Math.round(Math.sin(mid) * rm)] as const;
      const p1 = [Math.round(Math.cos(a1) * r), Math.round(Math.sin(a1) * r)] as const;
      line(img, p0[0], p0[1], pm[0], pm[1], BONE_WHITE, 144);
      line(img, pm[0], pm[1], p1[0], p1[1], BONE_WHITE, 144);
    }
  }
  line(img, 14, 12, 14, 19, LILAC_ASH, 128); // spider thread
  img.fillRect(13, 20, 3, 2, VOID_BLACK);
  img.setPixel(14, 22, VOID_BLACK);
  for (const [x, y] of [
    [12, 19],
    [16, 19],
    [12, 22],
    [16, 22],
  ] as const) {
    img.setPixel(x, y, VOID_BLACK);
  }
  img.setPixel(13, 20, WAX_RED); // eye glints
  img.setPixel(15, 20, WAX_RED);
  return img;
}

const cobwebTr = (): PixelImage => mirrorX(cobwebTl());

// ---------------------------------------------------------------- objects: Multi_Tile_Objects
//
// Desks come in three workstation variants, each its own Multi_Tile_Object so
// a map can mix them: `desk` (one monitor showing code, a PC tower, a mug),
// `desk-dual` (two monitors showing a dashboard and code, a desk plant), and
// `desk-laptop` (a laptop showing a design canvas, a notebook, a desk lamp).
// Variant parts are named `desk-{variant}-{part}` (`desk-dual-left`).

/** What a monitor or laptop screen shows. */
type ScreenKind = 'code' | 'dashboard' | 'design';

/** Draws bright screen content into the `w`×`h` rectangle at (x, y). */
function drawScreen(
  img: PixelImage,
  x: number,
  y: number,
  w: number,
  h: number,
  kind: ScreenKind,
): void {
  if (kind === 'code') {
    // dark editor with syntax-colored lines on every other row
    img.fillRect(x, y, w, h, MIDNIGHT_BLUE);
    const lines: ReadonlyArray<readonly [indent: number, a: number, ca: string, b: number]> = [
      [0, 3, CANDY_PINK, 6],
      [2, 4, LEAF_BRIGHT, 5],
      [2, 2, AUTUMN_GOLD, 8],
      [4, 5, CANDY_PINK, 3],
      [2, 3, LEAF_BRIGHT, 0],
      [0, 2, AUTUMN_GOLD, 0],
    ];
    const maxX = x + w - 2;
    const seg = (sx: number, ry: number, len: number, hex: string): void => {
      const end = Math.min(sx + len - 1, maxX);
      if (end >= sx) img.fillRect(sx, ry, end - sx + 1, 1, hex);
    };
    let i = 0;
    for (let ry = y + 1; ry < y + h - 1; ry += 2) {
      const [indent, a, ca, b] = lines[i % lines.length] ?? [0, 2, SKY_BLUE, 0];
      i++;
      const x0 = x + 1 + indent;
      seg(x0, ry, a, ca);
      if (b > 0) seg(x0 + a + 1, ry, b, SKY_BLUE);
    }
  } else if (kind === 'dashboard') {
    // light dashboard: title bar, a pie chart, and a bar chart
    img.fillRect(x, y, w, h, GLASS_LIGHT);
    img.fillRect(x, y, w, 2, WATER_BLUE);
    const cx = x + 3.5;
    const cy = y + 5.5;
    for (let py = y + 2; py < y + h; py++) {
      for (let px = x; px < x + 7; px++) {
        if (!inEllipse(px, py, cx, cy, 2.6, 2.6)) continue;
        img.setPixel(px, py, px + 0.5 > cx && py + 0.5 < cy ? LEAF_LIGHT : AUTUMN_GOLD);
      }
    }
    const heights = [3, 5, 4, 6, 5];
    const colors = [WATER_BLUE, LEAF_LIGHT, MAGENTA, WATER_BLUE, LEAF_LIGHT];
    const baseline = y + h - 2;
    heights.forEach((bh, k) => {
      const bx = x + 8 + k * 2;
      if (bx < x + w - 1) img.fillRect(bx, baseline - bh + 1, 1, bh, colors[k] ?? WATER_BLUE);
    });
    img.fillRect(x + 7, baseline + 1, w - 8, 1, SKY_BLUE);
  } else {
    // design canvas: tool panel, toolbar, and three bold shapes
    img.fillRect(x, y, w, h, BONE_WHITE);
    img.fillRect(x, y, w, 1, CHROME);
    img.fillRect(x, y, 2, h, SLATE);
    for (let ty = y + 2; ty < y + h - 1; ty += 3) img.fillRect(x, ty, 2, 1, STEEL);
    for (let py = y + 2; py < y + 7; py++) {
      for (let px = x + 3; px < x + 8; px++) {
        if (inEllipse(px, py, x + 5.5, y + 4.5, 2.5, 2.5)) img.setPixel(px, py, MAGENTA);
      }
    }
    img.fillRect(x + 9, y + 3, 4, 4, WATER_BLUE);
    for (let r = 0; r < 3; r++) img.fillRect(x + 15 - r, y + 3 + r * 2, 1 + r * 2, 2, AUTUMN_GOLD);
    img.fillRect(x + 4, y + h - 2, 8, 1, STEEL);
  }
}

/** A dark monitor (`charcoal` bezel, `slate` lit edges) on a small stand. */
function monitor(
  img: PixelImage,
  x: number,
  y: number,
  w: number,
  h: number,
  kind: ScreenKind,
): void {
  img.fillRect(x, y, w, h, CHARCOAL);
  img.fillRect(x, y, w, 1, SLATE);
  img.fillRect(x, y, 1, h, SLATE);
  drawScreen(img, x + 1, y + 1, w - 2, h - 3, kind);
  const c = x + (w >> 1) - 1;
  img.fillRect(c, y + h, 1, 2, SLATE); // neck
  img.fillRect(c + 1, y + h, 1, 2, CHARCOAL);
  img.fillRect(c - 3, y + h + 2, 7, 1, STEEL); // foot
  img.setPixel(c + 4, y + h + 2, SLATE);
}

/** A slim keyboard: `steel` lit top row, `slate` keys, `charcoal` front edge. */
function keyboard(img: PixelImage, x: number, y: number, w: number): void {
  img.fillRect(x, y, w, 1, STEEL);
  img.fillRect(x, y + 1, w, 1, SLATE);
  img.fillRect(x, y + 2, w, 1, CHARCOAL);
}

function mouse(img: PixelImage, x: number, y: number): void {
  img.fillRect(x, y, 2, 1, STEEL);
  img.setPixel(x, y, CHROME);
  img.fillRect(x, y + 1, 2, 1, SLATE);
}

/** PC tower standing on the desk: `slate` top, `charcoal` front, lit left edge, drive bays, power light. */
function pcTower(img: PixelImage, x: number, y: number, h: number): void {
  img.fillRect(x, y, 7, 2, SLATE);
  img.fillRect(x, y, 7, 1, STEEL);
  img.fillRect(x, y + 2, 7, h - 2, CHARCOAL);
  img.fillRect(x, y + 2, 1, h - 2, SLATE);
  img.fillRect(x + 2, y + 4, 4, 1, SLATE);
  img.fillRect(x + 2, y + 6, 4, 1, SLATE);
  img.setPixel(x + 3, y + h - 3, LEAF_BRIGHT);
}

/** Open laptop: a `charcoal` lid with a screen above a `chrome` keyboard deck. */
function laptop(img: PixelImage, x: number, y: number, kind: ScreenKind): void {
  img.fillRect(x, y, 20, 11, CHARCOAL);
  img.fillRect(x, y, 20, 1, SLATE);
  img.fillRect(x, y, 1, 11, SLATE);
  drawScreen(img, x + 1, y + 1, 18, 9, kind);
  img.fillRect(x, y + 11, 20, 4, CHROME);
  img.fillRect(x, y + 11, 20, 1, STEEL); // hinge
  img.fillRect(x + 2, y + 12, 16, 1, SLATE); // keys
  img.fillRect(x + 8, y + 13, 4, 1, STEEL); // touchpad
  img.fillRect(x, y + 14, 20, 1, STEEL); // front edge
  img.fillRect(x + 19, y + 11, 1, 4, STEEL);
}

/** Desk lamp: `charcoal` base and shade, `slate` arm, a `flame-yellow` bulb. */
function deskLamp(img: PixelImage, x: number, y: number): void {
  img.fillRect(x, y + 12, 6, 2, CHARCOAL);
  img.fillRect(x, y + 12, 6, 1, SLATE);
  line(img, x + 2, y + 11, x + 4, y + 5, SLATE);
  line(img, x + 4, y + 5, x + 6, y + 3, SLATE);
  // cone shade widening downward, lit top edge, bulb glowing underneath
  img.fillRect(x + 6, y, 4, 1, SLATE);
  img.fillRect(x + 5, y + 1, 6, 1, CHARCOAL);
  img.fillRect(x + 4, y + 2, 8, 1, CHARCOAL);
  img.setPixel(x + 5, y + 1, SLATE);
  img.setPixel(x + 4, y + 2, SLATE);
  img.fillRect(x + 6, y + 3, 4, 1, FLAME_YELLOW);
}

/** Mug seen from above and in front: lit rim and left side, coffee inside, shaded right side and handle. */
const MUG = ['.LLLL..', 'LccccP.', 'LppppPh', 'LppppPh', 'LppppP.', '.pppP..'];
const MUG_COLORS = {
  L: PUMPKIN_LIGHT,
  p: PUMPKIN,
  P: PUMPKIN_DEEP,
  h: PUMPKIN_DEEP,
  c: DARK_WOOD,
};

const DESK_PLANT = [
  '..L..L..',
  '.LlL.Ll.',
  '.Lld.Lld',
  'LllLLlld',
  '.LldLld.',
  '..dlld..',
  '.pppppp.',
  '.oPPPPR.',
  '.oPPPPR.',
  '..PPPR..',
];
const DESK_PLANT_COLORS = {
  L: LEAF_LIGHT,
  l: LEAF,
  d: LEAF_DEEP,
  p: OAK_BROWN,
  o: OAK_BROWN,
  P: DARK_WOOD,
  R: ROT_WOOD_DARK,
};

/**
 * The shared desk (2×1) in the `wall` ramp: a clean `wall-top` top with a
 * shaded right edge, a `wall-face` front lip, a `wall-shade` modesty panel
 * one step darker with a `wall-trim` lower edge, and end-panel legs.
 */
function deskFrame(): PixelImage {
  const img = new PixelImage(2 * S, S);
  const x0 = 2;
  const w = 2 * S - 4;
  const x1 = x0 + w - 1;
  for (const lx of [x0, x1 - 2]) {
    img.fillRect(lx, 23, 3, 7, WALL_SHADE);
    img.fillRect(lx + 2, 23, 1, 7, WALL_TRIM);
  }
  img.fillRect(x0, 23, 1, 7, WALL_FACE); // lit left edge of the left leg
  img.fillRect(x0, 10, w, 12, WALL_TOP);
  img.fillRect(x1, 10, 1, 12, WALL_FACE);
  img.fillRect(x0, 22, w, 1, WALL_FACE);
  img.fillRect(x0, 23, w, 3, WALL_SHADE);
  img.fillRect(x0, 26, w, 1, WALL_TRIM);
  img.fillRect(x1, 22, 1, 5, WALL_TRIM);
  clear(img, x0, 10);
  clear(img, x1, 10);
  return img;
}

/** Item shadows on the desk top, then the outline and Drop_Shadow. */
function finishDesk(img: PixelImage): PixelImage {
  itemShadows(img, WALL_TOP, [WALL_FACE], WALL_SHADE, 0, 10, 2 * S - 1, 21);
  return finish(img);
}

/** `desk`: one monitor showing code, keyboard and mouse, a mug, and a PC tower. */
function desk(): PixelImage {
  const img = deskFrame();
  monitor(img, 8, 1, 22, 13, 'code');
  keyboard(img, 11, 18, 16);
  mouse(img, 30, 18);
  sprite(img, MUG, MUG_COLORS, 37, 12);
  pcTower(img, 48, 3, 17);
  return finishDesk(img);
}

/** `desk-dual`: two monitors (a dashboard and code), keyboard and mouse, and a desk plant. */
function deskDual(): PixelImage {
  const img = deskFrame();
  monitor(img, 5, 1, 20, 13, 'dashboard');
  monitor(img, 26, 1, 20, 13, 'code');
  keyboard(img, 17, 18, 16);
  mouse(img, 36, 18);
  sprite(img, DESK_PLANT, DESK_PLANT_COLORS, 51, 8);
  return finishDesk(img);
}

/** `desk-laptop`: a laptop showing a design canvas, a mouse, a notebook, and a desk lamp. */
function deskLaptop(): PixelImage {
  const img = deskFrame();
  laptop(img, 10, 4, 'design');
  mouse(img, 33, 16);
  img.fillRect(38, 13, 8, 6, PARCHMENT); // notebook
  img.fillRect(38, 13, 8, 1, BONE);
  img.fillRect(38, 13, 1, 6, BONE);
  img.fillRect(40, 15, 5, 1, PARCHMENT_SHADOW);
  img.fillRect(40, 17, 4, 1, PARCHMENT_SHADOW);
  deskLamp(img, 49, 4);
  return finishDesk(img);
}

/**
 * Sofa or armchair in one `fabric` ramp (`plum-deep`, `plum`, `magenta`,
 * `candy-pink`): a backrest with a lit top and a darker face, seat cushions
 * with a lit top and a darker front, rolled arms with a lit top and lit
 * left sides and shaded right sides, a base, and `dark-wood` legs. Cushion
 * seams go at `seams` (Tile edges on the sofa, so its middle part repeats).
 */
function drawCouch(img: PixelImage, left: number, right: number, seams: readonly number[]): void {
  const armW = right - left > 40 ? 8 : 6;
  const bl = left + 3;
  const br = right - 3;
  img.fillRect(bl, 4, br - bl + 1, 3, MAGENTA); // backrest top
  img.fillRect(bl, 4, br - bl + 1, 1, CANDY_PINK);
  img.fillRect(bl, 7, br - bl + 1, 8, PLUM); // backrest face
  img.fillRect(bl, 14, br - bl + 1, 1, PLUM_DEEP);
  clear(img, bl, 4);
  clear(img, br, 4);
  const sl = left + armW;
  const sr = right - armW;
  img.fillRect(sl, 15, sr - sl + 1, 6, MAGENTA); // seat top
  img.fillRect(sl, 15, sr - sl + 1, 1, CANDY_PINK);
  img.fillRect(sl, 21, sr - sl + 1, 4, PLUM); // seat front
  for (const sx of seams) {
    img.fillRect(sx, 7, 1, 7, PLUM_DEEP);
    img.fillRect(sx, 15, 1, 10, PLUM_DEEP);
    img.fillRect(sx + 1, 16, 1, 5, CANDY_PINK); // lit left edge of the next cushion
  }
  img.fillRect(left + 2, 25, right - left - 3, 2, PLUM_DEEP); // base
  for (const lx of [left + 3, right - 4]) img.fillRect(lx, 27, 2, 2, DARK_WOOD);
  for (const ax of [left, right - armW + 1]) {
    img.fillRect(ax, 9, armW, 4, MAGENTA);
    img.fillRect(ax, 9, armW, 1, CANDY_PINK);
    img.fillRect(ax, 13, armW, 13, PLUM);
    img.fillRect(ax, 13, 1, 13, MAGENTA); // lit left side
    img.fillRect(ax + armW - 1, 13, 1, 13, PLUM_DEEP); // shaded right side
    clear(img, ax, 9);
    clear(img, ax + armW - 1, 9);
  }
}

/** Sofa (3×1): three seat cushions in one fabric color, seams on the Tile edges. */
function sofa(): PixelImage {
  const img = new PixelImage(3 * S, S);
  drawCouch(img, 3, 3 * S - 4, [S, 2 * S]);
  return finish(img);
}

/**
 * Coffee table (3×1, as wide as the sofa it faces): an `oak-brown` top with a
 * shaded right edge, a `dark-wood` front face one step darker,
 * `rot-wood-dark` underside and legs, and a book and a mug on top, each
 * casting a small shadow.
 */
function coffeeTable(): PixelImage {
  const w = 3 * S;
  const img = new PixelImage(w, S);
  const right = w - 7;
  for (const lx of [9, right - 4]) {
    img.fillRect(lx, 24, 2, 4, DARK_WOOD);
    img.fillRect(lx + 1, 24, 1, 4, ROT_WOOD_DARK);
  }
  img.fillRect(6, 9, right - 5, 12, OAK_BROWN);
  img.fillRect(right, 9, 1, 12, DARK_WOOD);
  img.fillRect(6, 21, right - 5, 2, DARK_WOOD);
  img.fillRect(6, 23, right - 5, 1, ROT_WOOD_DARK);
  clear(img, 6, 9);
  clear(img, right, 9);
  img.fillRect(18, 12, 11, 4, WATER_BLUE); // book
  img.fillRect(18, 12, 11, 1, SKY_BLUE);
  img.fillRect(18, 12, 1, 4, SKY_BLUE);
  img.fillRect(18, 16, 11, 1, BONE_WHITE); // page edges
  img.fillRect(21, 14, 5, 1, SKY_BLUE); // title
  sprite(img, MUG, MUG_COLORS, 66, 11);
  itemShadows(img, OAK_BROWN, [DARK_WOOD], DARK_WOOD, 0, 9, w - 1, 20);
  return finish(img);
}

/**
 * A kitchen-counter run from `x0` to `x1`: a `chrome` countertop with a
 * `steel` front lip, `oak-brown` cabinets one step darker with `dark-wood`
 * door seams on a 16-pixel grid and `chrome` handles, and a `rot-wood-dark`
 * kick plate. The grid is global, so counter pieces line up when placed side
 * by side; `capRight` shades the right end of the run.
 */
function drawCounter(img: PixelImage, x0: number, x1: number, capRight: boolean): void {
  const w = x1 - x0 + 1;
  img.fillRect(x0, 12, w, 8, CHROME);
  img.fillRect(x0, 20, w, 1, STEEL);
  img.fillRect(x0, 21, w, 7, OAK_BROWN);
  img.fillRect(x0, 28, w, 2, ROT_WOOD_DARK);
  for (let x = x0; x <= x1; x++) {
    const local = mod(x, 16);
    if (local === 0) img.fillRect(x, 21, 1, 7, DARK_WOOD);
    if (local === 2) img.fillRect(x, 23, 2, 1, CHROME);
  }
  if (capRight) {
    img.fillRect(x1, 12, 1, 8, STEEL);
    img.fillRect(x1, 21, 1, 7, DARK_WOOD);
  }
}

/**
 * Kitchen counter (3×1): a counter run with a microwave on the left part, a
 * sink and tap in the middle, and a bowl of candy on the right.
 */
function kitchenCounter(): PixelImage {
  const img = new PixelImage(3 * S, S);
  // Open on the left so the run joins the coffee machine's counter segment.
  drawCounter(img, 0, 3 * S - 3, true);
  // microwave
  img.fillRect(6, 4, 18, 2, SLATE);
  img.fillRect(6, 4, 18, 1, STEEL);
  img.fillRect(6, 6, 18, 11, CHARCOAL);
  img.fillRect(6, 6, 1, 11, SLATE);
  img.fillRect(8, 8, 10, 7, DUSK_BLUE);
  img.fillRect(8, 8, 10, 1, MIDNIGHT_BLUE);
  img.fillRect(20, 8, 2, 1, LEAF_BRIGHT);
  img.fillRect(20, 10, 2, 4, SLATE);
  // sink: recessed basin (shaded far walls, lit near walls) and a tap
  bevel(img, 38, 13, 20, 6, SLATE, CHARCOAL, STEEL);
  img.fillRect(47, 8, 1, 5, CHROME);
  img.fillRect(48, 8, 1, 5, STEEL);
  img.fillRect(47, 7, 5, 1, CHROME);
  img.setPixel(51, 8, STEEL);
  // candy bowl
  img.fillRect(72, 15, 12, 3, STEEL);
  img.fillRect(72, 15, 12, 1, CHROME);
  img.fillRect(73, 18, 10, 1, SLATE);
  img.fillRect(74, 13, 2, 2, CANDY_PINK);
  img.fillRect(77, 13, 2, 2, AUTUMN_GOLD);
  img.fillRect(80, 13, 2, 2, LEAF_LIGHT);
  itemShadows(img, CHROME, [STEEL], STEEL, 0, 12, 3 * S - 1, 19);
  return finish(img);
}

/**
 * Reception counter template (3×1, `repeat: 'x'`): the Lobby front desk, seen
 * from the visitor's side. A clean `wall-top` counter top with a `wall-face`
 * front lip and a `wall-shade` underside, over an `oak-brown` slatted front
 * panel (one `dark-wood` slat line every 8 pixels and a `dark-wood` line in
 * the shadow of the lip) and a `rot-wood-dark` kick plate. The left part
 * carries the back of the receptionist's monitor; the right part a call bell
 * and a small jack-o'-lantern. Apart from the two ends and those items, every
 * column depends only on x mod 8, and the items keep 4 pixels clear of the
 * part edges, so the middle part repeats to any length without a seam.
 */
function receptionCounter(): PixelImage {
  const w = 3 * S;
  const img = new PixelImage(w, S);
  const x0 = 2;
  const x1 = w - 4;
  const len = x1 - x0 + 1;
  img.fillRect(x0, 8, len, 8, WALL_TOP); // counter top
  img.fillRect(x0, 16, len, 1, WALL_FACE); // front lip
  img.fillRect(x0, 17, len, 1, WALL_SHADE);
  img.fillRect(x0, 18, len, 10, OAK_BROWN); // slatted front panel
  img.fillRect(x0, 18, len, 1, DARK_WOOD); // shadow under the lip
  for (let x = x0; x <= x1; x++) if (mod(x, 8) === 4) img.fillRect(x, 19, 1, 9, DARK_WOOD);
  img.fillRect(x0, 28, len, 2, ROT_WOOD_DARK); // kick plate
  // right end in shade (light from the upper left)
  img.fillRect(x1, 8, 1, 8, WALL_FACE);
  img.fillRect(x1, 16, 1, 2, WALL_TRIM);
  img.fillRect(x1, 18, 1, 10, DARK_WOOD);
  clear(img, x0, 8);
  clear(img, x1, 8);

  // left part: the back of the receptionist's monitor on a stand
  img.fillRect(8, 1, 16, 9, SLATE);
  img.fillRect(8, 1, 16, 1, STEEL);
  img.fillRect(8, 1, 1, 9, STEEL);
  img.fillRect(23, 2, 1, 8, CHARCOAL);
  img.fillRect(9, 9, 15, 1, CHARCOAL);
  img.fillRect(13, 4, 6, 3, CHARCOAL); // mount plate
  img.fillRect(15, 10, 1, 2, STEEL); // neck
  img.fillRect(16, 10, 1, 2, SLATE);
  img.fillRect(12, 12, 8, 1, STEEL); // foot
  img.setPixel(19, 12, SLATE);

  // right part: a call bell (metal ramp) and a small jack-o'-lantern
  img.setPixel(73, 9, STEEL); // button
  img.fillRect(72, 10, 3, 1, CHROME);
  img.fillRect(71, 11, 5, 2, CHROME);
  img.setPixel(75, 11, STEEL);
  img.fillRect(74, 12, 2, 1, STEEL);
  img.fillRect(70, 13, 7, 1, STEEL); // base
  img.fillRect(70, 14, 7, 1, SLATE);
  drawPumpkinBody(img, 84, 11, 4.5, 3.5);
  img.fillRect(84, 6, 1, 2, LEAF_BRIGHT); // stem
  img.setPixel(82, 10, FLAME_YELLOW); // glowing face
  img.setPixel(86, 10, FLAME_YELLOW);
  img.fillRect(83, 12, 3, 1, CANDLE_AMBER);

  itemShadows(img, WALL_TOP, [WALL_FACE], WALL_SHADE, 0, 8, w - 1, 15);
  return finish(img);
}

/**
 * Meeting table (3×2): a long `oak-brown` top laid in three boards with
 * `dark-wood` seams, a darker front face, legs, a notepad at each seat, and
 * two candles on a stone dish in the middle.
 */
const meetingTable = (): PixelImage => drawMeetingTable(3, [18, 70]);

/**
 * Long meeting table (6×2) for the Séance Conference Room: the same table as
 * `meeting-table` drawn on one 6-Tile canvas, so it reads as one long table
 * with no seam, with a notepad in front of each of the 4 chairs per long side.
 */
const meetingTableLong = (): PixelImage => drawMeetingTable(6, [44, 76, 108, 140]);

/** A `cols`×2 meeting table with notepads at x positions `pads` on both long sides. */
function drawMeetingTable(cols: number, pads: readonly number[]): PixelImage {
  const w = cols * S;
  const img = new PixelImage(w, 2 * S);
  for (const lx of [8, w - 10]) {
    img.fillRect(lx, 53, 2, 6, DARK_WOOD);
    img.fillRect(lx + 1, 53, 1, 6, ROT_WOOD_DARK);
  }
  img.fillRect(4, 8, w - 8, 42, OAK_BROWN);
  img.fillRect(w - 5, 8, 1, 42, DARK_WOOD);
  for (const sy of [22, 36]) img.fillRect(4, sy, w - 9, 1, DARK_WOOD);
  img.fillRect(4, 50, w - 8, 2, DARK_WOOD);
  img.fillRect(4, 52, w - 8, 1, ROT_WOOD_DARK);
  clear(img, 4, 8);
  clear(img, w - 5, 8);
  for (const [nx, ny] of pads.flatMap((x) => [[x, 11] as const, [x, 40] as const])) {
    img.fillRect(nx, ny, 8, 6, PARCHMENT);
    img.fillRect(nx, ny, 8, 1, BONE);
    img.fillRect(nx + 1, ny + 2, 5, 1, PARCHMENT_SHADOW);
    img.fillRect(nx + 1, ny + 4, 4, 1, PARCHMENT_SHADOW);
  }
  const mid = w / 2;
  img.fillRect(mid - 6, 31, 12, 2, STONE_GREY); // dish
  img.fillRect(mid - 5, 33, 10, 1, IRON_GREY);
  const candles: ReadonlyArray<readonly [x: number, top: number]> = [
    [mid - 4, 24],
    [mid + 1, 26],
  ];
  for (const [cx, top] of candles) {
    img.fillRect(cx, top, 3, 1, BONE_WHITE);
    img.fillRect(cx, top + 1, 3, 31 - top - 1, BONE);
    img.fillRect(cx + 2, top + 1, 1, 31 - top - 1, PARCHMENT_SHADOW);
  }
  itemShadows(img, OAK_BROWN, [DARK_WOOD], DARK_WOOD, 0, 8, w - 1, 49);
  const out = finish(img);
  for (const [cx, top] of candles) flame(out, cx + 1, top - 1);
  return out;
}

const GHOST_DOODLE = ['.xxx.', 'x...x', 'x.x.x', 'x...x', 'x...x', 'x.x.x'];

/**
 * Whiteboard on a stand (2×1, the Chalkboard object): a wide `bone-white`
 * board in a `chrome`-lit `steel` frame, marker content (a title, a bar
 * chart, a bulleted list, a ghost doodle, and two sticky notes), a tray with
 * markers and an eraser, and `steel` legs on `charcoal` feet.
 */
function whiteboard(): PixelImage {
  const img = new PixelImage(2 * S, S);
  for (const lx of [7, 55]) {
    img.fillRect(lx, 21, 2, 8, STEEL);
    img.fillRect(lx + 1, 21, 1, 8, SLATE);
    img.fillRect(lx - 2, 28, 6, 1, CHARCOAL);
  }
  bevel(img, 2, 1, 60, 20, STEEL, CHROME, SLATE);
  img.fillRect(4, 3, 56, 15, BONE_WHITE);
  img.fillRect(4, 17, 56, 1, BONE);
  img.fillRect(4, 21, 56, 1, STEEL); // tray
  img.fillRect(4, 22, 56, 1, SLATE);
  img.fillRect(10, 21, 3, 1, WAX_RED); // markers
  img.fillRect(14, 21, 3, 1, WATER_BLUE);
  img.fillRect(18, 21, 3, 1, LEAF);
  img.fillRect(48, 20, 5, 1, SLATE); // eraser
  img.fillRect(48, 21, 5, 1, CHARCOAL);
  // title and bar chart
  img.fillRect(6, 5, 10, 1, WATER_BLUE);
  img.fillRect(6, 8, 1, 8, SLATE);
  img.fillRect(6, 15, 15, 1, SLATE);
  img.fillRect(8, 12, 2, 3, LEAF);
  img.fillRect(11, 10, 2, 5, WATER_BLUE);
  img.fillRect(14, 8, 2, 7, WAX_RED);
  img.fillRect(17, 11, 2, 4, AUTUMN_GOLD);
  // bulleted list
  for (const [ly, len] of [
    [6, 11],
    [9, 8],
    [12, 10],
    [15, 6],
  ] as const) {
    img.fillRect(24, ly, 1, 1, WAX_RED);
    img.fillRect(26, ly, len, 1, SLATE);
  }
  GHOST_DOODLE.forEach((row, gy) => {
    for (let gx = 0; gx < row.length; gx++) {
      if (row[gx] === 'x') img.setPixel(41 + gx, 6 + gy, BRUISED_PURPLE);
    }
  });
  img.fillRect(50, 5, 5, 4, CANDY_PINK); // sticky notes
  img.fillRect(50, 8, 5, 1, MAGENTA);
  img.fillRect(51, 11, 5, 4, SKY_BLUE);
  img.fillRect(51, 14, 5, 1, WATER_BLUE);
  return finish(img);
}

/**
 * Vending machine (1×2): a `chrome` top with a `steel` front lip, a `wax-red`
 * body with a `blood-red` shaded side and `chrome` trim, a glowing "BOO!"
 * sign, a flat `sky-blue` glass front with two glare lines over four shelves
 * of snacks in a fixed pattern, a keypad, and a pickup bin.
 */
function vendingMachine(): PixelImage {
  const img = new PixelImage(S, 2 * S);
  img.fillRect(4, 2, 24, 3, CHROME); // top surface
  img.fillRect(4, 5, 22, 1, STEEL); // top front lip
  img.fillRect(26, 5, 2, 1, SLATE);
  img.fillRect(4, 6, 22, 52, WAX_RED); // front face
  img.fillRect(26, 6, 2, 52, BLOOD_RED); // side face
  img.fillRect(4, 6, 1, 52, CHROME); // trim
  img.fillRect(25, 6, 1, 52, BLOOD_RED);
  img.fillRect(4, 58, 22, 2, SLATE); // kick plate
  img.fillRect(26, 58, 2, 2, CHARCOAL);
  // glowing sign
  img.fillRect(6, 8, 18, 7, CANDLE_AMBER);
  img.fillRect(7, 9, 16, 5, FLAME_YELLOW);
  let gx = 9;
  for (const ch of ['B', 'O', 'O', '!']) gx += glyph(img, ch, gx, 9, WAX_RED);
  // glass front
  const gl = 6;
  const gr = 18;
  img.fillRect(gl, 16, gr - gl + 1, 33, SKY_BLUE);
  for (let y = 16; y <= 48; y++) {
    for (let x = gl; x <= gr; x++) {
      const d = x - gl + (y - 16);
      if (d === 9 || d === 10 || d === 24) img.setPixel(x, y, GLASS_LIGHT); // glare
    }
  }
  const snacks: ReadonlyArray<readonly [string, string]> = [
    [PUMPKIN, PUMPKIN_LIGHT],
    [MAGENTA, CANDY_PINK],
    [LEAF, LEAF_BRIGHT],
    [BRUISED_PURPLE, HEATHER_PURPLE],
    [TEAL_CARPET, TEAL_CARPET_LIGHT],
    [AUTUMN_RED, AUTUMN_GOLD],
    [WATER_BLUE, GLASS_LIGHT],
  ];
  [23, 31, 39, 47].forEach((shelf, s) => {
    [7, 11, 15].forEach((sx, k) => {
      const [base, light] = snacks[(s * 3 + k * 2) % snacks.length] ?? [PUMPKIN, PUMPKIN_LIGHT];
      const top = shelf - 5;
      img.fillRect(sx, top, 3, 5, base);
      img.fillRect(sx, top, 3, 1, light); // crimped top
    });
    img.fillRect(gl, shelf, gr - gl + 1, 1, CHROME); // shelf
    img.fillRect(gl, shelf + 1, gr - gl + 1, 1, STEEL);
  });
  img.fillRect(gl, 16, gr - gl + 1, 1, WATER_BLUE); // the frame shades the glass
  img.fillRect(gl, 16, 1, 33, WATER_BLUE);
  // keypad
  img.fillRect(20, 16, 5, 22, CHARCOAL);
  img.fillRect(21, 17, 3, 2, LICHEN_GREEN); // display
  for (let y = 21; y <= 27; y += 2) {
    img.setPixel(21, y, CHROME);
    img.setPixel(23, y, CHROME);
  }
  img.fillRect(22, 30, 1, 3, STEEL); // coin slot
  img.fillRect(21, 35, 3, 1, SLATE); // card slot
  // pickup bin
  img.fillRect(6, 51, 13, 5, CHARCOAL);
  img.fillRect(6, 51, 13, 1, SLATE);
  img.fillRect(10, 52, 5, 1, STEEL);
  return finish(img);
}

/**
 * Ping-pong table (2×2): a `teal-carpet-light` top, a shade lighter than
 * the teal carpet it stands on, with a `bone-white` edge line all round and a
 * center line, a `teal-carpet-deep` front face two steps darker, a net with
 * a `bone-white` tape over `steel` mesh casting a shadow to the right,
 * `steel` legs, paddles and a ball, and a Drop_Shadow under the table.
 */
function pingPongTable(): PixelImage {
  const img = new PixelImage(2 * S, 2 * S);
  for (const lx of [7, 54]) {
    img.fillRect(lx, 49, 3, 7, STEEL);
    img.fillRect(lx + 2, 49, 1, 7, SLATE);
    img.fillRect(lx, 56, 3, 1, CHARCOAL);
  }
  img.fillRect(3, 10, 58, 34, TEAL_CARPET_LIGHT); // top
  img.fillRect(3, 10, 58, 1, BONE_WHITE); // edge lines
  img.fillRect(3, 43, 58, 1, BONE_WHITE);
  img.fillRect(3, 10, 1, 34, BONE_WHITE);
  img.fillRect(60, 10, 1, 34, BONE_WHITE);
  img.fillRect(4, 26, 56, 1, BONE_WHITE); // center line
  img.fillRect(3, 44, 58, 5, TEAL_CARPET_DEEP); // front face
  img.fillRect(3, 44, 58, 1, TEAL_CARPET);
  img.fillRect(33, 11, 2, 32, TEAL_CARPET); // net shadow
  img.fillRect(31, 8, 1, 38, BONE_WHITE); // net tape
  img.fillRect(32, 8, 1, 38, STEEL); // net mesh
  img.fillRect(31, 6, 2, 3, CHARCOAL); // posts
  img.fillRect(31, 44, 2, 3, CHARCOAL);
  for (const [cx, cy, face, back] of [
    [14.5, 33.5, WAX_RED, BLOOD_RED],
    [49.5, 19.5, WATER_BLUE, DUSK_BLUE],
  ] as const) {
    for (let y = Math.floor(cy - 4); y <= cy + 4; y++) {
      for (let x = Math.floor(cx - 4); x <= cx + 4; x++) {
        if (!inEllipse(x, y, cx, cy, 3.3, 3.3)) continue;
        img.setPixel(x, y, inEllipse(x + 1, y + 1, cx, cy, 3.3, 3.3) ? face : back);
      }
    }
    const hx = Math.floor(cx) + 2;
    const hy = Math.floor(cy) + 2;
    img.fillRect(hx, hy, 2, 2, OAK_BROWN);
    img.fillRect(hx + 1, hy + 1, 2, 2, DARK_WOOD);
    img.fillRect(hx + 2, hy + 3, 2, 1, TEAL_CARPET);
  }
  img.fillRect(40, 30, 2, 2, BONE_WHITE); // ball
  img.fillRect(41, 32, 2, 1, TEAL_CARPET);
  const out = finish(img);
  shadowRect(out, 6, 50, 56, 8);
  return out;
}

/**
 * Monstera (1×2): big split leaves in the `foliage` ramp, layered back to
 * front on `leaf-deep` stems, in a `stone-grey` pot with a lit rim and a
 * darker front face. The top part is drawn above Avatars.
 */
function monstera(): PixelImage {
  const img = new PixelImage(S, 2 * S);
  const leaves: ReadonlyArray<
    readonly [cx: number, cy: number, angle: number, len: number, wid: number]
  > = [
    [16, 7, -90, 6, 4.5],
    [21, 11, -65, 7.5, 5.5],
    [11, 12, -115, 7.5, 5.5],
    [16, 19, -90, 8, 6],
    [23, 21, -30, 6.5, 5],
    [9, 22, -150, 7, 5],
    [16, 31, -95, 7, 5],
    [10, 33, -160, 6.5, 4.5],
    [22, 33, -20, 6, 4.5],
    [12, 40, -135, 5, 3.5],
    [20, 41, -45, 5, 3.5],
  ];
  const sorted = [...leaves].sort((p, q) => p[1] - q[1]);
  for (const [cx, cy] of sorted) line(img, 16, 46, cx, cy, LEAF_DEEP);
  for (const [cx, cy, a, len, wid] of sorted) {
    drawLeaf(img, cx, cy, len, Math.min(wid, len * 0.65), deg(a), len >= 6.5);
  }
  // pot
  img.fillRect(8, 45, 16, 3, STONE_GREY);
  img.fillRect(10, 46, 12, 1, ROT_WOOD_DARK); // soil
  img.fillRect(8, 48, 16, 1, IRON_GREY);
  for (let y = 49; y <= 59; y++) {
    const inset = y >= 55 ? 1 : 0;
    img.fillRect(9 + inset, y, 14 - inset * 2, 1, IRON_GREY);
    img.setPixel(10 + inset, y, STONE_GREY);
    img.fillRect(21 - inset, y, 2, 1, IRON_DARK);
  }
  img.fillRect(10, 59, 12, 1, IRON_DARK);
  const out = dropShadow(outline(img, VOID_BLACK));
  groundShadow(out, 19, 61, 9, 2);
  return out;
}

/**
 * Autumn tree (2×2): a lumpy crown of clumps in the `autumn` ramp, lit
 * `autumn-gold` on the upper left and `autumn-rust` on the lower right and
 * underside, on a `dark-wood` trunk with roots and a few fallen leaves. The
 * crown parts are drawn above Avatars.
 */
function autumnTree(rng: Rng): PixelImage {
  const img = new PixelImage(2 * S, 2 * S);
  // trunk and roots
  for (let y = 28; y <= 56; y++) {
    const flare = y >= 52 ? y - 51 : 0;
    const l = 28 - flare;
    const r = 35 + flare;
    for (let x = l; x <= r; x++) {
      let hex = DARK_WOOD;
      if (x <= l + 1) hex = OAK_BROWN;
      else if (x >= r - 1) hex = ROT_WOOD_DARK;
      img.setPixel(x, y, hex);
    }
  }
  for (const [x, y, h] of [
    [31, 40, 4],
    [33, 46, 3],
    [30, 49, 2],
  ] as const) {
    img.fillRect(x, y, 1, h, ROT_WOOD_DARK); // bark
  }
  img.fillRect(32, 43, 2, 2, ROT_WOOD_DARK); // knot
  // crown, back clumps first
  const clumps: ReadonlyArray<readonly [number, number, number]> = [
    [25, 11, 9],
    [39, 11, 9],
    [32, 18, 15],
    [19, 23, 10],
    [45, 23, 10],
    [32, 30, 9],
  ];
  for (const [cx, cy, r] of clumps) {
    for (let y = cy - r - 1; y <= cy + r + 1; y++) {
      for (let x = cx - r - 1; x <= cx + r + 1; x++) {
        const lx = (x + 0.5 - cx) / r;
        const ly = (y + 0.5 - cy) / r;
        const d = Math.hypot(lx, ly);
        if (d > 1) continue;
        const s = lx + ly;
        let hex = AUTUMN_RED;
        if (d > 0.8 && s > -0.3) hex = AUTUMN_RUST;
        else if (s > 0.5 && bayer(x, y) < 0.5) hex = AUTUMN_RUST;
        else if (s < -0.6 && d > 0.25) hex = AUTUMN_GOLD;
        else if (s < -0.2 && bayer(x, y) < 0.25) hex = AUTUMN_GOLD;
        img.setPixel(x, y, hex);
      }
    }
  }
  for (let i = 0; i < 26; i++) {
    const x = rng.int(12, 52);
    const y = rng.int(3, 36);
    if (pixelHex(img, x, y) === AUTUMN_RED)
      img.setPixel(x, y, rng.chance(0.6) ? AUTUMN_GOLD : AUTUMN_RUST);
  }
  const out = dropShadow(outline(img, VOID_BLACK));
  groundShadow(out, 36, 57, 15, 3.5);
  for (let i = 0; i < 8; i++) {
    const x = rng.int(20, 46);
    const y = rng.int(55, 59);
    if (!isOpaque(out, x, y) || out.getPixel(x, y)[3] < 255) {
      out.setPixel(x, y, rng.pick([AUTUMN_GOLD, AUTUMN_RED, AUTUMN_RUST]));
    }
  }
  return out;
}

/**
 * Rug template (3×3) on the floor layer, so furniture on the objects layer
 * stands on it: opaque floor Tiles drawn edge to edge in the `carpet` teal
 * ramp, with a `teal-carpet-deep` border band, a `teal-carpet-light` line
 * inside it, a `teal-carpet` field, a second inset frame line, and the faint
 * `carpetTile` pile texture in the centre field. It has no transparent margin
 * and no Drop_Shadow: it is part of the floor.
 *
 * The rug stretches to any W×H of at least 2×2 (`repeat: 'xy'`): every border
 * feature lies within 11 pixels of the outer edge, so it stays inside the
 * corner and edge parts, the middle column and row are uniform along the
 * repeat axis, and the pile lattice has a period (8×16) that divides 32, so
 * repeated middle parts join without a seam.
 */
function rug(): PixelImage {
  const w = 3 * S;
  const h = 3 * S;
  const img = new PixelImage(w, h);
  img.fillRect(0, 0, w, h, TEAL_CARPET_DEEP); // border band
  img.fillRect(3, 3, w - 6, h - 6, TEAL_CARPET_LIGHT); // inner line
  img.fillRect(4, 4, w - 8, h - 8, TEAL_CARPET); // field
  img.fillRect(10, 10, w - 20, h - 20, TEAL_CARPET_LIGHT); // inset frame line
  img.fillRect(11, 11, w - 22, h - 22, TEAL_CARPET); // centre field
  // Pile dashes only where both pixels lie in the centre field, so no dash
  // touches a frame line.
  const inField = (x: number, y: number): boolean =>
    x >= 11 && y >= 11 && x <= w - 12 && y <= h - 12;
  for (let y = 3; y < h; y += 8) {
    const offset = (y >> 3) % 2 === 0 ? 1 : 5;
    for (let x = offset; x < w; x += 8) {
      if (inField(x, y) && inField(x + 1, y)) img.fillRect(x, y, 2, 1, TEAL_CARPET_LIGHT);
    }
  }
  return img;
}

// ---------------------------------------------------------------- above-avatar

/**
 * String lights along a wall top: a sagging `charcoal` wire with alternating
 * `candle-amber` and `heather-purple` bulbs, each with a highlight and a soft
 * glow. The wire meets both Tile edges at the same height, so it repeats.
 */
function stringLights(): PixelImage {
  const img = blank();
  const wireY = (x: number): number => Math.round(4 + 5 * (1 - ((x + 0.5 - 16) / 16) ** 2));
  for (let x = 0; x < S; x++) {
    const y = wireY(x);
    img.setPixel(x, y, CHARCOAL);
    const next = x + 1 < S ? wireY(x + 1) : y;
    if (Math.abs(next - y) > 1) img.setPixel(x, Math.round((y + next) / 2), CHARCOAL);
  }
  const bulbs: ReadonlyArray<readonly [x: number, warm: boolean]> = [
    [3, true],
    [11, false],
    [19, true],
    [27, false],
  ];
  for (const [x, warm] of bulbs) {
    const y = wireY(x) + 1;
    img.fillRect(x, y, 2, 1, CHARCOAL); // cap
    const [base, light, dark] = warm
      ? [CANDLE_AMBER, FLAME_YELLOW, CANDLE_ORANGE]
      : [HEATHER_PURPLE, LILAC_ASH, BRUISED_PURPLE];
    img.fillRect(x, y + 1, 2, 3, base);
    img.setPixel(x, y + 1, light);
    img.setPixel(x + 1, y + 3, dark);
    glow(img, x + 1, y + 2.5, 3, base, 64);
  }
  return img;
}

/**
 * Lobby front-door awning: a striped canopy in `pumpkin` and `heather-purple`
 * with a lit top, a valance one ramp step darker with a scalloped edge, and an
 * `iron-dark` mounting rail. Stripes repeat every 8 pixels, so it tiles.
 */
function awning(): PixelImage {
  const img = blank();
  img.fillRect(0, 1, S, 2, IRON_DARK);
  img.fillRect(0, 1, S, 1, IRON_GREY);
  for (let x = 0; x < S; x++) {
    const orange = x % 8 < 4;
    const [top, lit, face] = orange
      ? [PUMPKIN, PUMPKIN_LIGHT, PUMPKIN_DEEP]
      : [HEATHER_PURPLE, LILAC_ASH, BRUISED_PURPLE];
    img.setPixel(x, 3, lit);
    img.fillRect(x, 4, 1, 11, top);
    img.setPixel(x, 14, face);
    const scallop = [0, 1, 1, 0][x % 4] ?? 0;
    img.fillRect(x, 15, 1, 5 + scallop, face);
  }
  return outline(img, VOID_BLACK);
}

// ---------------------------------------------------------------- effects

/** Tileable value noise in [0, 1) on a `cells`×`cells` lattice. */
function valueNoise(rng: Rng, cells: number): (x: number, y: number) => number {
  const lattice = Array.from({ length: cells * cells }, () => rng.next());
  const at = (i: number, j: number): number =>
    lattice[((j + cells) % cells) * cells + ((i + cells) % cells)] ?? 0;
  const cell = S / cells;
  const smooth = (t: number): number => t * t * (3 - 2 * t);
  return (x, y) => {
    const gx = x / cell;
    const gy = y / cell;
    const i = Math.floor(gx);
    const j = Math.floor(gy);
    const tx = smooth(gx - i);
    const ty = smooth(gy - j);
    const top = at(i, j) + (at(i + 1, j) - at(i, j)) * tx;
    const bottom = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * tx;
    return top + (bottom - top) * ty;
  };
}

/**
 * Low ground fog: one soft, flat `lilac-ash` wisp in three faint alpha steps
 * (16–40), fully transparent near the Tile edges so a single fog Tile reads
 * as a drifting wisp rather than a square.
 */
function fog(rng: Rng): PixelImage {
  const img = blank();
  const noise = valueNoise(rng, 4);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const d = ((x + 0.5 - 16) / 14) ** 2 + ((y + 0.5 - 18) / 7) ** 2 + (noise(x, y) - 0.5) * 0.6;
      const alpha = d < 0.3 ? 40 : d < 0.6 ? 28 : d < 0.9 ? 16 : 0;
      if (alpha > 0) img.setPixel(x, y, LILAC_ASH, alpha);
    }
  }
  return img;
}

/**
 * Drifting dust: four soft `bone-white` motes, one per 16×16 quadrant so they
 * never touch, at low alpha (40–64). Two are 3×3 crosses with a slightly
 * stronger centre and two are 2×2 squares, so no mote is a single pixel. The
 * earlier dust drew 17 single-pixel motes in 48 RNG draws; it still takes
 * 48, so the Tiles after it stay unchanged.
 */
function dust(rng: Rng): PixelImage {
  return withDraws(rng, 48, (r) => {
    const img = blank();
    for (let q = 0; q < 4; q++) {
      const x = (q % 2) * 16 + r.int(2, 12);
      const y = Math.floor(q / 2) * 16 + r.int(2, 12);
      const alpha = r.pick([40, 48, 56]);
      if (q === 0 || q === 3) {
        img.fillRect(x - 1, y, 3, 1, BONE_WHITE, alpha);
        img.fillRect(x, y - 1, 1, 3, BONE_WHITE, alpha);
        img.setPixel(x, y, BONE_WHITE, alpha + 8);
      } else {
        img.fillRect(x, y, 2, 2, BONE_WHITE, alpha);
      }
    }
    return img;
  });
}

function rain(rng: Rng): PixelImage {
  const img = blank();
  for (let i = 0; i < 10; i++) {
    const x = rng.int(0, S - 1);
    const y = rng.int(0, S - 1);
    const len = rng.int(3, 5);
    for (let j = 0; j < len; j++) {
      const tip = j === len - 1;
      setWrapped(img, x - (j >> 1), y + j, tip ? BONE : STONE_GREY, tip ? 160 : 120);
    }
  }
  return img;
}

function embers(rng: Rng): PixelImage {
  const img = blank();
  for (let i = 0; i < 8; i++) {
    const x = rng.int(0, S - 1);
    const y = rng.int(0, S - 2);
    img.setPixel(x, y, i < 2 ? FLAME_YELLOW : rng.pick([EMBER_RED, CANDLE_ORANGE, CANDLE_AMBER]));
    if (rng.chance(0.5)) img.setPixel(x, y + 1, EMBER_RED, 128); // fading trail
  }
  return img;
}

// ---------------------------------------------------------------- registry

type TileDrawer = (rng: Rng) => PixelImage;
type TileList = ReadonlyArray<readonly [path: string, draw: TileDrawer]>;

/**
 * Map layer a Multi_Tile_Object part is placed on. Rugs are `floor` parts so
 * furniture on the `objects` layer stands on them.
 */
export type TileObjectLayer = 'floor' | 'objects' | 'aboveAvatar';

export interface TileObjectPart {
  /** Tile name, `{object}-{part}`. */
  readonly tile: string;
  /** Column and row offset from the object's top-left cell, in Tiles. */
  readonly dx: number;
  readonly dy: number;
  readonly layer: TileObjectLayer;
}

/**
 * How a variable-size Multi_Tile_Object stretches. Its `parts` are then a
 * template three parts wide (and, for `'xy'`, three tall): the first and last
 * columns (rows) are the ends, and the middle column (row) repeats. `'x'`
 * stretches to any width of at least 2 at the template height; `'xy'` to any
 * W×H of at least 2×2. See `sizedParts`.
 */
export type TileObjectRepeat = 'x' | 'xy';

export interface TileObject {
  readonly object: string;
  /** Fixed part offsets; for a `repeat` object, its 3-wide (3×3) template. */
  readonly parts: readonly TileObjectPart[];
  readonly repeat?: TileObjectRepeat;
}

/** Template size of an object in Tiles: its part columns and rows. */
export function objectSize(obj: TileObject): { w: number; h: number } {
  return {
    w: Math.max(...obj.parts.map((p) => p.dx)) + 1,
    h: Math.max(...obj.parts.map((p) => p.dy)) + 1,
  };
}

/**
 * The parts of `obj` placed at `w`×`h` Tiles, offsets from the top-left cell.
 * A fixed object only has its own size. A `repeat` object maps each cell to
 * its template part: first column → left part, last column → right part,
 * any column between → the middle part (rows likewise for `'xy'`), so a
 * stretched object keeps its corners and edges and repeats its middle.
 */
export function sizedParts(obj: TileObject, w: number, h: number): TileObjectPart[] {
  const size = objectSize(obj);
  if (!obj.repeat) {
    if (w !== size.w || h !== size.h) {
      throw new Error(`${obj.object} is ${size.w}x${size.h} and cannot be sized ${w}x${h}`);
    }
    return [...obj.parts];
  }
  const stretchY = obj.repeat === 'xy';
  if (!Number.isInteger(w) || w < 2 || (stretchY ? !Number.isInteger(h) || h < 2 : h !== size.h)) {
    throw new Error(`${obj.object} (repeat ${obj.repeat}) cannot be sized ${w}x${h}`);
  }
  const byOffset = new Map(obj.parts.map((p) => [`${p.dx},${p.dy}`, p]));
  const pick = (i: number, n: number): number => (i === 0 ? 0 : i === n - 1 ? 2 : 1);
  const out: TileObjectPart[] = [];
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const p = byOffset.get(`${pick(dx, w)},${stretchY ? pick(dy, h) : dy}`);
      if (!p) throw new Error(`${obj.object} template has no part for (${dx},${dy})`);
      out.push({ ...p, dx, dy });
    }
  }
  return out;
}

const part = (
  object: string,
  name: string,
  dx: number,
  dy: number,
  layer: TileObjectLayer = 'objects',
): TileObjectPart => ({ tile: `${object}-${name}`, dx, dy, layer });

/** Parts of a `cols`×1 run named by `names`, left to right, on the objects layer. */
const run = (object: string, names: readonly string[]): TileObject => ({
  object,
  parts: names.map((n, i) => part(object, n, i, 0)),
});

/** Parts of a 3×2 object: `tl`, `tm`, `tr` over `bl`, `bm`, `br`. */
const grid3x2 = (object: string, layer: TileObjectLayer = 'objects'): TileObject => ({
  object,
  parts: ['tl', 'tm', 'tr', 'bl', 'bm', 'br'].map((n, i) =>
    part(object, n, i % 3, Math.floor(i / 3), layer),
  ),
});

/**
 * A 3×3 stretchable template (`repeat: 'xy'`): rows `t`, `m`, `b` of columns
 * `l`, `m`, `r` (`tl` … `br`), so corners, edges, and the centre repeat.
 */
const grid3x3 = (object: string, layer: TileObjectLayer): TileObject => ({
  object,
  repeat: 'xy',
  parts: ['t', 'm', 'b'].flatMap((r, dy) =>
    ['l', 'm', 'r'].map((c, dx) => part(object, `${r}${c}`, dx, dy, layer)),
  ),
});

/**
 * Parts of a 6×2 object, columns `l`, `ml`, `cl`, `cr`, `mr`, `r` (left to
 * right) in a top row `t…` over a bottom row `b…`.
 */
const grid6x2 = (object: string): TileObject => {
  const cols = ['l', 'ml', 'cl', 'cr', 'mr', 'r'];
  return {
    object,
    parts: ['t', 'b'].flatMap((r, dy) => cols.map((c, dx) => part(object, `${r}${c}`, dx, dy))),
  };
};

/**
 * The single definition of every Multi_Tile_Object arrangement (Req 6.15,
 * 29.15): which part Tile goes at which offset and on which layer. The tile
 * generator slices each object's drawing by these offsets, and the map
 * generator places parts by them. The three desk variants (`desk`,
 * `desk-dual`, `desk-laptop`) are separate objects with the same 2×1 layout.
 *
 * Variable-size objects carry a `repeat` mode and list a template: the `rug`
 * (3×3, `'xy'`) and the `reception-counter` (3×1, `'x'`). Their parts are
 * drawn and sliced like any other object; a map places one at a chosen size
 * with `sizedParts`, which repeats the middle column (and row).
 */
export const TILE_OBJECTS: readonly TileObject[] = [
  run('desk', ['left', 'right']),
  run('sofa', ['left', 'mid', 'right']),
  {
    object: 'vending-machine',
    parts: [part('vending-machine', 'top', 0, 0), part('vending-machine', 'bottom', 0, 1)],
  },
  {
    object: 'ping-pong-table',
    parts: [
      part('ping-pong-table', 'tl', 0, 0),
      part('ping-pong-table', 'tr', 1, 0),
      part('ping-pong-table', 'bl', 0, 1),
      part('ping-pong-table', 'br', 1, 1),
    ],
  },
  {
    object: 'monstera',
    parts: [part('monstera', 'top', 0, 0, 'aboveAvatar'), part('monstera', 'bottom', 0, 1)],
  },
  {
    object: 'autumn-tree',
    parts: [
      part('autumn-tree', 'crown-tl', 0, 0, 'aboveAvatar'),
      part('autumn-tree', 'crown-tr', 1, 0, 'aboveAvatar'),
      part('autumn-tree', 'trunk-l', 0, 1),
      part('autumn-tree', 'trunk-r', 1, 1),
    ],
  },
  grid3x3('rug', 'floor'),
  run('desk-dual', ['left', 'right']),
  run('desk-laptop', ['left', 'right']),
  run('coffee-table', ['left', 'mid', 'right']),
  run('kitchen-counter', ['left', 'mid', 'right']),
  grid3x2('meeting-table'),
  run('whiteboard', ['left', 'right']),
  grid6x2('meeting-table-long'),
  { ...run('reception-counter', ['left', 'mid', 'right']), repeat: 'x' },
];

// Every stretchable template is 3 parts wide (and 3 tall for 'xy') with a part at every cell.
for (const obj of TILE_OBJECTS) {
  if (!obj.repeat) continue;
  const { w, h } = objectSize(obj);
  if (w !== 3 || (obj.repeat === 'xy' && h !== 3) || obj.parts.length !== w * h) {
    throw new Error(`${obj.object} (repeat ${obj.repeat}) needs a full 3-wide template`);
  }
}

const LAYER_DIRS: Readonly<Record<TileObjectLayer, string>> = {
  floor: 'floor',
  objects: 'objects',
  aboveAvatar: 'above',
};

/** Asset path of a Multi_Tile_Object part: `tiles/floor/…`, `tiles/objects/…`, or `tiles/above/…` by layer. */
export function tileObjectPartPath(p: TileObjectPart): string {
  return `tiles/${LAYER_DIRS[p.layer]}/${p.tile}.png`;
}

/** Draws a whole Multi_Tile_Object on one canvas, so its parts join without a seam. */
const OBJECT_DRAWERS: Readonly<Record<string, TileDrawer>> = {
  desk,
  'desk-dual': deskDual,
  'desk-laptop': deskLaptop,
  sofa,
  'coffee-table': coffeeTable,
  'kitchen-counter': kitchenCounter,
  'meeting-table': meetingTable,
  'meeting-table-long': meetingTableLong,
  whiteboard,
  'vending-machine': vendingMachine,
  'ping-pong-table': pingPongTable,
  monstera,
  'autumn-tree': autumnTree,
  rug,
  'reception-counter': receptionCounter,
};

/** The part Tiles on one layer, each cropped from its object's canvas (drawn once per run). */
function partTiles(layer: TileObjectLayer): TileList {
  const entries: Array<readonly [string, TileDrawer]> = [];
  for (const obj of TILE_OBJECTS) {
    const draw = OBJECT_DRAWERS[obj.object];
    if (!draw) throw new Error(`no drawer for Multi_Tile_Object ${obj.object}`);
    const cols = Math.max(...obj.parts.map((p) => p.dx)) + 1;
    const rows = Math.max(...obj.parts.map((p) => p.dy)) + 1;
    const drawn = new WeakMap<Rng, PixelImage>();
    const whole = (rng: Rng): PixelImage => {
      let img = drawn.get(rng);
      if (!img) {
        img = draw(rng);
        if (img.width !== cols * S || img.height !== rows * S) {
          throw new Error(
            `${obj.object} is ${img.width}x${img.height}, expected ${cols * S}x${rows * S}`,
          );
        }
        drawn.set(rng, img);
      }
      return img;
    };
    for (const p of obj.parts) {
      if (p.layer === layer)
        entries.push([tileObjectPartPath(p), (rng) => crop(whole(rng), p.dx, p.dy)]);
    }
  }
  return entries;
}

const FLOOR_TILES: TileList = [
  ['tiles/floor/wood.png', floorWood],
  ['tiles/floor/brick-bond.png', floorBrickBond],
  ['tiles/floor/carpet-grey.png', floorCarpetGrey],
  ['tiles/floor/carpet-navy.png', floorCarpetNavy],
  ['tiles/floor/checker.png', floorChecker],
  ['tiles/floor/carpet-purple.png', floorCarpetPurple],
  ['tiles/floor/carpet-orange.png', floorCarpetOrange],
  ['tiles/floor/carpet-teal.png', floorCarpetTeal],
  ...partTiles('floor'),
];

const WALL_TILES: TileList = [
  ['tiles/walls/light-top.png', lightTop],
  ['tiles/walls/light-face.png', lightFace],
  ['tiles/walls/accent-top.png', accentTop],
  ['tiles/walls/accent-face.png', accentFace],
  // The tiles below draw without the RNG, so adding them leaves later Tiles unchanged.
  ['tiles/walls/light-side.png', lightSide],
  ['tiles/walls/accent-side.png', accentSide],
  ['tiles/walls/wall-picture.png', wallPictureTile],
  ['tiles/walls/wall-poster.png', wallPosterTile],
  ['tiles/walls/wall-clock.png', wallClockTile],
  ['tiles/walls/wall-banner.png', wallBanner],
];

const COURTYARD_TILES: TileList = [
  ['tiles/courtyard/grass.png', grass],
  ['tiles/courtyard/dirt-path.png', dirtPath],
  ['tiles/courtyard/pumpkin.png', pumpkin],
  ['tiles/courtyard/tombstone.png', tombstone],
  ['tiles/courtyard/open-grave.png', openGrave],
  ['tiles/courtyard/iron-fence.png', ironFence],
  ['tiles/courtyard/grass-tufts.png', grassTufts],
  ['tiles/courtyard/grass-leaves.png', grassLeaves],
];

/** Objects-layer Tiles: single-tile furniture and décor, then Multi_Tile_Object parts. */
const OBJECT_TILES: TileList = [
  ['tiles/objects/office-chair.png', officeChair],
  ['tiles/objects/office-chair-front.png', officeChairFront],
  ['tiles/objects/office-chair-left.png', () => officeChairSide('left')],
  ['tiles/objects/office-chair-right.png', () => officeChairSide('right')],
  ['tiles/objects/bean-bag.png', beanBag],
  ['tiles/objects/potted-plant.png', pottedPlant],
  ['tiles/objects/water-cooler.png', waterCooler],
  ['tiles/objects/bookshelf.png', bookshelf],
  ['tiles/objects/armchair.png', armchair],
  ['tiles/objects/fridge.png', fridge],
  ['tiles/objects/coffee-machine.png', coffeeMachine],
  ['tiles/objects/jack-o-lantern.png', jackOLantern],
  ['tiles/objects/candle.png', candle],
  ['tiles/objects/cauldron-coffee-pot.png', cauldronCoffeePot],
  ['tiles/objects/ghost-plush.png', ghostPlush],
  ['tiles/objects/cobweb-tl.png', cobwebTl],
  ['tiles/objects/cobweb-tr.png', cobwebTr],
  ['tiles/objects/server-rack.png', serverRack],
  ...partTiles('objects'),
];

/** Above-avatar Tiles: things an Avatar walks behind. */
const ABOVE_TILES: TileList = [
  ['tiles/above/string-lights.png', stringLights],
  ['tiles/above/awning.png', awning],
  ...partTiles('aboveAvatar'),
];

const EFFECT_TILES: TileList = [
  ['tiles/effects/fog.png', fog],
  ['tiles/effects/dust.png', dust],
  ['tiles/effects/rain.png', rain],
  ['tiles/effects/embers.png', embers],
];

/** Every Tile this script writes, in generation order (the order fixes the RNG stream). */
const TILES: TileList = [
  ...FLOOR_TILES,
  ...WALL_TILES,
  ...COURTYARD_TILES,
  ...OBJECT_TILES,
  ...ABOVE_TILES,
  ...EFFECT_TILES,
];

export const TILE_ASSETS: readonly string[] = TILES.map(([path]) => path);

export const tilesGenerator: AssetGenerator = {
  name: 'tiles',
  run(ctx) {
    for (const [path, draw] of TILES) {
      const img = draw(ctx.rng);
      if (img.width !== TILE_SIZE || img.height !== TILE_SIZE) {
        throw new Error(
          `${path} is ${img.width}x${img.height}, expected ${TILE_SIZE}x${TILE_SIZE}`,
        );
      }
      ctx.writePng(path, img);
    }
  },
};
