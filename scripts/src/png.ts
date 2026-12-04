/**
 * Palette-limited PNG writer for the Asset_Generator (Req 29.1, 29.3, 29.5).
 *
 * Images are plain RGBA pixel grids with hard edges: there is no drawing API
 * that blends or anti-aliases. `encodePng` rejects any non-transparent pixel
 * whose RGB is not in the Hollowmere_Palette, so a generator cannot write an
 * off-palette color. Output is deterministic: no timestamps or metadata chunks,
 * fixed filter and compression settings, and fully transparent pixels are
 * normalized to RGBA 0,0,0,0.
 */
import { deflateSync } from 'node:zlib';
import { err, hexToRgb, isPaletteColor, ok, type Result } from '@hollowmere/shared';

const HEX_RE = /^#[0-9a-f]{6}$/;

export class PixelImage {
  readonly width: number;
  readonly height: number;
  /** RGBA bytes, row-major, 4 bytes per pixel. */
  readonly data: Uint8Array;

  constructor(width: number, height: number, data?: Uint8Array) {
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
      throw new RangeError(`PixelImage: invalid size ${width}x${height}`);
    }
    if (data && data.length !== width * height * 4) {
      throw new RangeError(
        `PixelImage: data length ${data.length} does not match ${width}x${height}`,
      );
    }
    this.width = width;
    this.height = height;
    this.data = data ?? new Uint8Array(width * height * 4);
  }

  /**
   * Sets one pixel to a `#rrggbb` color with an optional alpha (0–255).
   * Out-of-bounds writes are ignored so shapes can be clipped at the edge.
   */
  setPixel(x: number, y: number, hex: string, alpha = 255): void {
    if (!Number.isInteger(x) || !Number.isInteger(y)) {
      throw new RangeError(`setPixel: non-integer coordinate (${x}, ${y})`);
    }
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    const [r, g, b] = parseHex(hex);
    if (!Number.isInteger(alpha) || alpha < 0 || alpha > 255) {
      throw new RangeError(`setPixel: invalid alpha ${alpha}`);
    }
    const i = (y * this.width + x) * 4;
    this.data[i] = r;
    this.data[i + 1] = g;
    this.data[i + 2] = b;
    this.data[i + 3] = alpha;
  }

  /** Fills an axis-aligned rectangle; clipped to the image bounds. */
  fillRect(x: number, y: number, w: number, h: number, hex: string, alpha = 255): void {
    for (let py = y; py < y + h; py++) {
      for (let px = x; px < x + w; px++) this.setPixel(px, py, hex, alpha);
    }
  }

  /** Returns `[r, g, b, a]` at a pixel. */
  getPixel(x: number, y: number): [number, number, number, number] {
    const i = (y * this.width + x) * 4;
    const d = this.data;
    return [d[i] ?? 0, d[i + 1] ?? 0, d[i + 2] ?? 0, d[i + 3] ?? 0];
  }
}

function parseHex(hex: string): readonly [number, number, number] {
  const lower = hex.toLowerCase();
  if (!HEX_RE.test(lower)) throw new RangeError(`invalid color "${hex}", expected #rrggbb`);
  return hexToRgb(lower);
}

const toHex = (r: number, g: number, b: number): string =>
  '#' + [r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('');

/**
 * Checks every pixel against the Hollowmere_Palette. Fully transparent pixels
 * are exempt; semi-transparent ones must still use a palette RGB.
 */
export function validatePaletteImage(image: PixelImage): Result<PixelImage> {
  const { width, height } = image;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b, a] = image.getPixel(x, y);
      if (a === 0) continue;
      if (!isPaletteColor([r, g, b])) {
        return err(
          `pixel(${x},${y})`,
          `color ${toHex(r, g, b)} (alpha ${a}) is not in the Hollowmere_Palette`,
        );
      }
    }
  }
  return ok(image);
}

const CRC_TABLE: Uint32Array = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = (CRC_TABLE[(c ^ (bytes[i] ?? 0)) & 0xff] ?? 0) ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, payload: Uint8Array): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), payload]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(payload.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

export const PNG_SIGNATURE: Buffer = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Encodes an image as an 8-bit RGBA PNG, or returns the first off-palette pixel. */
export function encodePng(image: PixelImage): Result<Buffer> {
  const valid = validatePaletteImage(image);
  if (!valid.ok) return valid;

  const { width, height, data } = image;
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter method
  ihdr[12] = 0; // no interlace

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter type None
    for (let x = 0; x < width; x++) {
      const src = y * stride + x * 4;
      const dst = rowStart + 1 + x * 4;
      if (data[src + 3] === 0) continue; // canonical transparent pixel: 0,0,0,0
      raw[dst] = data[src] ?? 0;
      raw[dst + 1] = data[src + 1] ?? 0;
      raw[dst + 2] = data[src + 2] ?? 0;
      raw[dst + 3] = data[src + 3] ?? 0;
    }
  }

  const idat = deflateSync(raw, { level: 9 });
  return ok(
    Buffer.concat([
      PNG_SIGNATURE,
      chunk('IHDR', ihdr),
      chunk('IDAT', idat),
      chunk('IEND', new Uint8Array(0)),
    ]),
  );
}
