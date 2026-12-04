/**
 * Ghost Postcard (Req 59.5): pure layout and drawing of the postcard around a snapshot of
 * the World canvas. A gilded frame with a dark-wood inner line, the picture, then a
 * parchment band with the caption and the local User's name. Colors come from the
 * Hollowmere_Palette; the fonts are the bundled display and body fonts.
 */
import { HOLLOWMERE_PALETTE } from '@hollowmere/shared';

export const POSTCARD_CAPTION = 'Hollowmere · Kiroween 2026';
export const POSTCARD_FILE_NAME = 'hollowmere-postcard.png';
/** The gilded frame around the picture, in postcard pixels. */
export const POSTCARD_FRAME = 16;
/** The dark-wood line inside the gilded frame. */
export const POSTCARD_INNER_LINE = 3;
/** The caption and the name are at least this share of the postcard's height (Req 60.11). */
export const POSTCARD_MIN_TEXT_SHARE = 0.04;
/** The share the layout aims for, a little above the minimum. */
const TEXT_SHARE = 0.045;
/** The smallest caption and name sizes, for small snapshots. */
export const POSTCARD_MIN_CAPTION_PX = 28;
export const POSTCARD_MIN_NAME_PX = 18;
/** Space above, between, and below the two lines of the caption band. */
const BAND_PAD = 10;
/** Wider snapshots are scaled down to this picture width. */
export const POSTCARD_MAX_PICTURE_WIDTH = 1600;

const hex = (id: string): string => {
  const entry = HOLLOWMERE_PALETTE.find((e) => e.id === id);
  if (entry === undefined) throw new Error(`No palette color ${id}`);
  return entry.hex;
};

/** The postcard's colors, all Hollowmere_Palette entries. */
export const POSTCARD_COLORS = {
  frame: hex('gilt-gold'),
  line: hex('dark-wood'),
  band: hex('parchment'),
  caption: hex('rot-wood-dark'),
  name: hex('void-black'),
} as const;

export interface PostcardRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PostcardLayout {
  width: number;
  height: number;
  picture: PostcardRect;
  /** The caption band under the picture, inside the dark-wood line. */
  bandHeight: number;
  centerX: number;
  captionY: number;
  nameY: number;
  /** Font sizes in postcard pixels, each at least 4% of `height` (Req 60.11). */
  captionSize: number;
  nameSize: number;
}

/** Where everything goes for a snapshot `imageWidth` × `imageHeight` pixels. */
export function postcardLayout(imageWidth: number, imageHeight: number): PostcardLayout {
  const w = Number.isFinite(imageWidth) && imageWidth > 0 ? imageWidth : 1;
  const h = Number.isFinite(imageHeight) && imageHeight > 0 ? imageHeight : 1;
  const scale = Math.min(1, POSTCARD_MAX_PICTURE_WIDTH / w);
  const pw = Math.round(w * scale);
  const ph = Math.round(h * scale);
  const inset = POSTCARD_FRAME + POSTCARD_INNER_LINE;
  const width = pw + inset * 2;
  const bandTop = inset + ph + POSTCARD_INNER_LINE;
  // The text sizes depend on the height, which depends on the band that holds the text:
  // a few rounds settle it, since the text adds less than a tenth of its size back.
  let captionSize = POSTCARD_MIN_CAPTION_PX;
  let nameSize = POSTCARD_MIN_NAME_PX;
  const heightFor = (c: number, n: number) =>
    bandTop + c + n + BAND_PAD * 3 + POSTCARD_INNER_LINE + POSTCARD_FRAME;
  for (let i = 0; i < 8; i++) {
    const h = heightFor(captionSize, nameSize);
    captionSize = Math.max(POSTCARD_MIN_CAPTION_PX, Math.ceil(TEXT_SHARE * h));
    nameSize = Math.max(POSTCARD_MIN_NAME_PX, Math.ceil(TEXT_SHARE * h));
  }
  let height = heightFor(captionSize, nameSize);
  while (Math.min(captionSize, nameSize) < POSTCARD_MIN_TEXT_SHARE * height) {
    captionSize = Math.max(captionSize, Math.ceil(POSTCARD_MIN_TEXT_SHARE * height));
    nameSize = Math.max(nameSize, Math.ceil(POSTCARD_MIN_TEXT_SHARE * height));
    height = heightFor(captionSize, nameSize);
  }
  const bandHeight = captionSize + nameSize + BAND_PAD * 3;
  const captionY = bandTop + BAND_PAD + Math.round(captionSize * 0.8);
  return {
    width,
    height,
    picture: { x: inset, y: inset, width: pw, height: ph },
    bandHeight,
    centerX: width / 2,
    captionY,
    nameY: bandTop + BAND_PAD * 2 + captionSize + Math.round(nameSize * 0.8),
    captionSize,
    nameSize,
  };
}

/** The slice of `CanvasRenderingContext2D` the drawing uses, so tests can record it. */
export interface PostcardContext {
  fillStyle: string | CanvasGradient | CanvasPattern;
  font: string;
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
  imageSmoothingEnabled: boolean;
  fillRect(x: number, y: number, w: number, h: number): void;
  drawImage(image: CanvasImageSource, x: number, y: number, w: number, h: number): void;
  fillText(text: string, x: number, y: number, maxWidth?: number): void;
}

/** Draws the whole postcard for `image` and the local User's `name` (Req 59.5). */
export function drawPostcard(
  ctx: PostcardContext,
  image: CanvasImageSource,
  layout: PostcardLayout,
  name: string,
): void {
  const { width, height, picture: p } = layout;
  ctx.fillStyle = POSTCARD_COLORS.frame;
  ctx.fillRect(0, 0, width, height);
  // The dark-wood line around the picture and the caption band.
  const line = POSTCARD_INNER_LINE;
  const innerHeight = height - POSTCARD_FRAME * 2;
  ctx.fillStyle = POSTCARD_COLORS.line;
  ctx.fillRect(POSTCARD_FRAME, POSTCARD_FRAME, width - POSTCARD_FRAME * 2, innerHeight);
  ctx.fillStyle = POSTCARD_COLORS.band;
  ctx.fillRect(p.x, p.y + p.height + line, p.width, layout.bandHeight);
  // Pixel art stays crisp when the snapshot is scaled down.
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(image, p.x, p.y, p.width, p.height);
  const maxWidth = p.width - 24;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = POSTCARD_COLORS.caption;
  ctx.font = `${layout.captionSize}px 'Pirata One', 'Palatino Linotype', Georgia, serif`;
  ctx.fillText(POSTCARD_CAPTION, layout.centerX, layout.captionY, maxWidth);
  const trimmed = name.trim();
  if (trimmed !== '') {
    ctx.fillStyle = POSTCARD_COLORS.name;
    ctx.font = `${layout.nameSize}px 'Lora', Georgia, serif`;
    ctx.fillText(trimmed, layout.centerX, layout.nameY, maxWidth);
  }
}

/** The slice of `navigator` the share check uses. */
export interface ShareNavigator {
  share?: (data: ShareData) => Promise<void>;
  canShare?: (data: ShareData) => boolean;
}

/** "Share" shows only on touch-only devices whose browser can share this file (Req 59.5). */
export function canSharePostcard(
  nav: ShareNavigator | undefined,
  touchOnly: boolean,
  file: File | null,
): boolean {
  if (!touchOnly || nav === undefined || file === null || typeof nav.share !== 'function') {
    return false;
  }
  try {
    return typeof nav.canShare === 'function' && nav.canShare({ files: [file] });
  } catch {
    return false;
  }
}
