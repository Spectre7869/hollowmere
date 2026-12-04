/**
 * Hollowmere_Palette (Req 29.5): the 64 exact colors every asset may use.
 * Mirrors the table in `.kiro/steering/art-direction.md`, which is the single
 * source of truth. `palette.test.ts` fails if the two drift apart.
 */

export type PaletteFamily =
  | 'base'
  | 'nature'
  | 'wood'
  | 'iron'
  | 'highlight'
  | 'candle'
  | 'spirit'
  | 'accent'
  | 'lightwood'
  | 'wall'
  | 'carpet'
  | 'pumpkin'
  | 'foliage'
  | 'autumn'
  | 'metal'
  | 'fabric'
  | 'glass';

export type Rgb = readonly [r: number, g: number, b: number];

export interface PaletteEntry {
  /** kebab-case id from art-direction.md, e.g. `moss-green`. */
  readonly id: string;
  /** Lowercase `#rrggbb`. */
  readonly hex: string;
  readonly rgb: Rgb;
  readonly family: PaletteFamily;
}

// base
export const VOID_BLACK = '#0b0a14';
export const MIDNIGHT_DEEP = '#161c3a';
export const MIDNIGHT_BLUE = '#263463';
export const DUSK_BLUE = '#3a5591';
export const BRUISED_PURPLE_DEEP = '#33204d';
export const BRUISED_PURPLE = '#5e3a80';
export const HEATHER_PURPLE = '#8a5aa8';
export const LILAC_ASH = '#b89ccc';
// nature
export const SWAMP_DEEP = '#17362a';
export const SWAMP_GREEN = '#2f5a3a';
export const MOSS_GREEN = '#5a9a3e';
export const LICHEN_GREEN = '#92c255';
// wood
export const ROT_WOOD_DARK = '#3b2618';
export const DARK_WOOD = '#5e3b26';
export const OAK_BROWN = '#8a5a34';
// iron
export const IRON_DARK = '#34383f';
export const IRON_GREY = '#5f6670';
export const STONE_GREY = '#9a9c9e';
// highlight
export const PARCHMENT_SHADOW = '#c9b282';
export const PARCHMENT = '#ecdcb0';
export const BONE = '#f0e6cc';
export const BONE_WHITE = '#fbf7ec';
// candle
export const EMBER_RED = '#a8321c';
export const CANDLE_ORANGE = '#f28a1e';
export const CANDLE_AMBER = '#f8b545';
export const FLAME_YELLOW = '#ffe08a';
// spirit
export const SPIRIT_TEAL = '#1f7f86';
export const GHOSTLY_CYAN = '#4fe0d6';
export const GHOST_GLOW = '#a8f0ea';
// accent
export const BLOOD_RED = '#6e1a1e';
export const WAX_RED = '#c0303a';
export const GILT_GOLD = '#d0a640';
// lightwood
export const BIRCH_DARK = '#a8744a';
export const BIRCH = '#c99760';
export const BIRCH_LIGHT = '#ddb47a';
export const BIRCH_PALE = '#efd09c';
// wall
export const WALL_TRIM = '#7d7896';
export const WALL_SHADE = '#b4aec8';
export const WALL_FACE = '#d9d5e6';
export const WALL_TOP = '#f1eff7';
// carpet
export const TEAL_CARPET_DEEP = '#1a4a55';
export const TEAL_CARPET = '#256f7a';
export const TEAL_CARPET_LIGHT = '#3a8f8c';
// pumpkin
export const PUMPKIN_DEEP = '#a8400f';
export const PUMPKIN = '#e2621b';
export const PUMPKIN_LIGHT = '#f78c3c';
// foliage
export const LEAF_DEEP = '#1c5230';
export const LEAF = '#2c8043';
export const LEAF_LIGHT = '#52b552';
export const LEAF_BRIGHT = '#9bdc66';
// autumn
export const AUTUMN_RUST = '#873719';
export const AUTUMN_RED = '#c4472a';
export const AUTUMN_GOLD = '#e9a137';
// metal
export const CHARCOAL = '#262a33';
export const SLATE = '#444a5a';
export const STEEL = '#7b8396';
export const CHROME = '#c6ccd8';
// fabric
export const PLUM_DEEP = '#4b1e52';
export const PLUM = '#7b2f83';
export const MAGENTA = '#b44aab';
export const CANDY_PINK = '#ee8fd2';
// glass
export const WATER_BLUE = '#4a8fd8';
export const SKY_BLUE = '#8ec5f2';
export const GLASS_LIGHT = '#d2ebfb';

/** Parses a `#rrggbb` hex string into an RGB tuple. */
export function hexToRgb(hex: string): Rgb {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
}

function entry(id: string, hex: string, family: PaletteFamily): PaletteEntry {
  return Object.freeze({ id, hex, rgb: Object.freeze(hexToRgb(hex)) as Rgb, family });
}

/** All 64 palette colors, in the same order as the art-direction.md table. */
export const HOLLOWMERE_PALETTE: readonly PaletteEntry[] = Object.freeze([
  entry('void-black', VOID_BLACK, 'base'),
  entry('midnight-deep', MIDNIGHT_DEEP, 'base'),
  entry('midnight-blue', MIDNIGHT_BLUE, 'base'),
  entry('dusk-blue', DUSK_BLUE, 'base'),
  entry('bruised-purple-deep', BRUISED_PURPLE_DEEP, 'base'),
  entry('bruised-purple', BRUISED_PURPLE, 'base'),
  entry('heather-purple', HEATHER_PURPLE, 'base'),
  entry('lilac-ash', LILAC_ASH, 'base'),
  entry('swamp-deep', SWAMP_DEEP, 'nature'),
  entry('swamp-green', SWAMP_GREEN, 'nature'),
  entry('moss-green', MOSS_GREEN, 'nature'),
  entry('lichen-green', LICHEN_GREEN, 'nature'),
  entry('rot-wood-dark', ROT_WOOD_DARK, 'wood'),
  entry('dark-wood', DARK_WOOD, 'wood'),
  entry('oak-brown', OAK_BROWN, 'wood'),
  entry('iron-dark', IRON_DARK, 'iron'),
  entry('iron-grey', IRON_GREY, 'iron'),
  entry('stone-grey', STONE_GREY, 'iron'),
  entry('parchment-shadow', PARCHMENT_SHADOW, 'highlight'),
  entry('parchment', PARCHMENT, 'highlight'),
  entry('bone', BONE, 'highlight'),
  entry('bone-white', BONE_WHITE, 'highlight'),
  entry('ember-red', EMBER_RED, 'candle'),
  entry('candle-orange', CANDLE_ORANGE, 'candle'),
  entry('candle-amber', CANDLE_AMBER, 'candle'),
  entry('flame-yellow', FLAME_YELLOW, 'candle'),
  entry('spirit-teal', SPIRIT_TEAL, 'spirit'),
  entry('ghostly-cyan', GHOSTLY_CYAN, 'spirit'),
  entry('ghost-glow', GHOST_GLOW, 'spirit'),
  entry('blood-red', BLOOD_RED, 'accent'),
  entry('wax-red', WAX_RED, 'accent'),
  entry('gilt-gold', GILT_GOLD, 'accent'),
  entry('birch-dark', BIRCH_DARK, 'lightwood'),
  entry('birch', BIRCH, 'lightwood'),
  entry('birch-light', BIRCH_LIGHT, 'lightwood'),
  entry('birch-pale', BIRCH_PALE, 'lightwood'),
  entry('wall-trim', WALL_TRIM, 'wall'),
  entry('wall-shade', WALL_SHADE, 'wall'),
  entry('wall-face', WALL_FACE, 'wall'),
  entry('wall-top', WALL_TOP, 'wall'),
  entry('teal-carpet-deep', TEAL_CARPET_DEEP, 'carpet'),
  entry('teal-carpet', TEAL_CARPET, 'carpet'),
  entry('teal-carpet-light', TEAL_CARPET_LIGHT, 'carpet'),
  entry('pumpkin-deep', PUMPKIN_DEEP, 'pumpkin'),
  entry('pumpkin', PUMPKIN, 'pumpkin'),
  entry('pumpkin-light', PUMPKIN_LIGHT, 'pumpkin'),
  entry('leaf-deep', LEAF_DEEP, 'foliage'),
  entry('leaf', LEAF, 'foliage'),
  entry('leaf-light', LEAF_LIGHT, 'foliage'),
  entry('leaf-bright', LEAF_BRIGHT, 'foliage'),
  entry('autumn-rust', AUTUMN_RUST, 'autumn'),
  entry('autumn-red', AUTUMN_RED, 'autumn'),
  entry('autumn-gold', AUTUMN_GOLD, 'autumn'),
  entry('charcoal', CHARCOAL, 'metal'),
  entry('slate', SLATE, 'metal'),
  entry('steel', STEEL, 'metal'),
  entry('chrome', CHROME, 'metal'),
  entry('plum-deep', PLUM_DEEP, 'fabric'),
  entry('plum', PLUM, 'fabric'),
  entry('magenta', MAGENTA, 'fabric'),
  entry('candy-pink', CANDY_PINK, 'fabric'),
  entry('water-blue', WATER_BLUE, 'glass'),
  entry('sky-blue', SKY_BLUE, 'glass'),
  entry('glass-light', GLASS_LIGHT, 'glass'),
]);

const packRgb = (r: number, g: number, b: number): number => (r << 16) | (g << 8) | b;

const PALETTE_KEYS: ReadonlySet<number> = new Set(
  HOLLOWMERE_PALETTE.map(({ rgb: [r, g, b] }) => packRgb(r, g, b)),
);

const isChannel = (c: number): boolean => Number.isInteger(c) && c >= 0 && c <= 255;

/**
 * True when `rgb` is exactly one of the Hollowmere_Palette colors (Req 29.5, 29.11).
 * Alpha is not part of the check: callers skip fully transparent pixels and
 * pass only the RGB of semi-transparent ones.
 */
export function isPaletteColor(rgb: readonly [number, number, number]): boolean {
  const [r, g, b] = rgb;
  if (!isChannel(r) || !isChannel(g) || !isChannel(b)) return false;
  return PALETTE_KEYS.has(packRgb(r, g, b));
}
