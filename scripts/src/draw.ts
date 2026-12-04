/**
 * Hard-edged pixel drawing helpers for generator scripts.
 *
 * Every helper writes whole pixels with palette colors through `PixelImage`;
 * nothing blends or anti-aliases, so shape edges stay crisp against
 * transparency (art-direction.md, Style Notes). Callers pass `#rrggbb`
 * constants from `@hollowmere/shared`.
 */
import { PixelImage } from './png';

const toHex = (r: number, g: number, b: number): string =>
  '#' + [r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('');

/** The `#rrggbb` color of an opaque or semi-transparent pixel, or null if fully transparent. */
export function pixelHex(img: PixelImage, x: number, y: number): string | null {
  if (x < 0 || y < 0 || x >= img.width || y >= img.height) return null;
  const [r, g, b, a] = img.getPixel(x, y);
  return a === 0 ? null : toHex(r, g, b);
}

export function isOpaque(img: PixelImage, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= img.width || y >= img.height) return false;
  return img.getPixel(x, y)[3] > 0;
}

const mod = (n: number, m: number): number => ((n % m) + m) % m;

/** Sets a pixel with wrap-around, for seamlessly tileable textures. */
export function setWrapped(img: PixelImage, x: number, y: number, hex: string, alpha = 255): void {
  img.setPixel(mod(x, img.width), mod(y, img.height), hex, alpha);
}

/** Fills the whole image with one color. */
export function fill(img: PixelImage, hex: string): void {
  img.fillRect(0, 0, img.width, img.height, hex);
}

/** One-pixel rectangle outline. */
export function strokeRect(
  img: PixelImage,
  x: number,
  y: number,
  w: number,
  h: number,
  hex: string,
): void {
  img.fillRect(x, y, w, 1, hex);
  img.fillRect(x, y + h - 1, w, 1, hex);
  img.fillRect(x, y, 1, h, hex);
  img.fillRect(x + w - 1, y, 1, h, hex);
}

/** Bresenham line between two integer points, inclusive. */
export function line(
  img: PixelImage,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  hex: string,
  alpha = 255,
): void {
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let e = dx + dy;
  let x = x0;
  let y = y0;
  for (;;) {
    img.setPixel(x, y, hex, alpha);
    if (x === x1 && y === y1) return;
    const e2 = 2 * e;
    if (e2 >= dy) {
      e += dy;
      x += sx;
    }
    if (e2 <= dx) {
      e += dx;
      y += sy;
    }
  }
}

/**
 * Filled disc. `cx`/`cy` may be fractional (e.g. 15.5 for the center of a
 * 32-pixel image); a pixel is inside when its center lies within `r`.
 */
export function fillCircle(
  img: PixelImage,
  cx: number,
  cy: number,
  r: number,
  hex: string,
  alpha = 255,
): void {
  forEachInCircle(img, cx, cy, r, (x, y) => img.setPixel(x, y, hex, alpha));
}

/** Ring of pixels whose centers lie between `rInner` (exclusive) and `rOuter` (inclusive). */
export function ring(
  img: PixelImage,
  cx: number,
  cy: number,
  rInner: number,
  rOuter: number,
  hex: string,
): void {
  forEachInCircle(img, cx, cy, rOuter, (x, y) => {
    if (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) > rInner) img.setPixel(x, y, hex);
  });
}

function forEachInCircle(
  img: PixelImage,
  cx: number,
  cy: number,
  r: number,
  fn: (x: number, y: number) => void,
): void {
  const x0 = Math.max(0, Math.floor(cx - r - 1));
  const x1 = Math.min(img.width - 1, Math.ceil(cx + r + 1));
  const y0 = Math.max(0, Math.floor(cy - r - 1));
  const y1 = Math.min(img.height - 1, Math.ceil(cy + r + 1));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) <= r) fn(x, y);
    }
  }
}

/**
 * Builds an image from rows of characters. Each character is looked up in
 * `legend` (char -> `#rrggbb`); `.` is always transparent. Throws on ragged
 * rows or unknown characters so typos fail the generator run.
 */
export function fromAscii(
  rows: readonly string[],
  legend: Readonly<Record<string, string>>,
): PixelImage {
  const height = rows.length;
  const width = rows[0]?.length ?? 0;
  const img = new PixelImage(width, height);
  rows.forEach((row, y) => {
    if (row.length !== width) {
      throw new RangeError(`fromAscii: row ${y} has ${row.length} chars, expected ${width}`);
    }
    for (let x = 0; x < width; x++) {
      const ch = row[x] as string;
      if (ch === '.') continue;
      const hex = legend[ch];
      if (hex === undefined)
        throw new RangeError(`fromAscii: unknown char "${ch}" at (${x}, ${y})`);
      img.setPixel(x, y, hex);
    }
  });
  return img;
}

/**
 * Adds a one-pixel outline in `hex` on every transparent pixel that touches an
 * opaque one (8-neighborhood). Returns a new image.
 */
export function outline(img: PixelImage, hex: string): PixelImage {
  const out = copy(img);
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      if (isOpaque(img, x, y)) continue;
      let touches = false;
      for (let dy = -1; dy <= 1 && !touches; dy++) {
        for (let dx = -1; dx <= 1 && !touches; dx++) {
          if ((dx !== 0 || dy !== 0) && isOpaque(img, x + dx, y + dy)) touches = true;
        }
      }
      if (touches) out.setPixel(x, y, hex);
    }
  }
  return out;
}

export function copy(img: PixelImage): PixelImage {
  return new PixelImage(img.width, img.height, new Uint8Array(img.data));
}

/** Copies the non-transparent pixels of `src` onto `dst` at an offset. */
export function blit(dst: PixelImage, src: PixelImage, ox: number, oy: number): void {
  for (let y = 0; y < src.height; y++) {
    for (let x = 0; x < src.width; x++) {
      const [, , , a] = src.getPixel(x, y);
      const hex = pixelHex(src, x, y);
      if (hex !== null) dst.setPixel(x + ox, y + oy, hex, a);
    }
  }
}

/** Mirrors left to right. */
export function mirrorX(img: PixelImage): PixelImage {
  return remap(img, img.width, img.height, (x, y) => [img.width - 1 - x, y]);
}

/** Mirrors top to bottom. */
export function mirrorY(img: PixelImage): PixelImage {
  return remap(img, img.width, img.height, (x, y) => [x, img.height - 1 - y]);
}

/** Swaps the x and y axes (a horizontal strip becomes a vertical one). */
export function transpose(img: PixelImage): PixelImage {
  return remap(img, img.height, img.width, (x, y) => [y, x]);
}

function remap(
  img: PixelImage,
  width: number,
  height: number,
  source: (x: number, y: number) => readonly [number, number],
): PixelImage {
  const out = new PixelImage(width, height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [sx, sy] = source(x, y);
      const hex = pixelHex(img, sx, sy);
      if (hex !== null) out.setPixel(x, y, hex, img.getPixel(sx, sy)[3]);
    }
  }
  return out;
}

/**
 * Replaces colors by an explicit mapping, keeping alpha. Colors absent from
 * the mapping are kept. Returns a new image.
 */
export function mapColors(img: PixelImage, mapping: Readonly<Record<string, string>>): PixelImage {
  const out = copy(img);
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const hex = pixelHex(img, x, y);
      if (hex === null) continue;
      const to = mapping[hex];
      if (to !== undefined) out.setPixel(x, y, to, img.getPixel(x, y)[3]);
    }
  }
  return out;
}
