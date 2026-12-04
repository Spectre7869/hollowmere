/**
 * PNG decoder for the asset check script (Req 29.11, 29.13).
 *
 * Decodes non-interlaced 8-bit PNGs of every color type (greyscale, RGB,
 * indexed with 1/2/4/8-bit palettes, greyscale+alpha, RGBA), including `tRNS`
 * transparency, into a `PixelImage` of RGBA bytes. The Asset_Generator only
 * writes 8-bit RGBA, so anything else is a file that did not come from it; the
 * check still reads the common formats so it can report their colors.
 * Unsupported files (16-bit, interlaced) return an error instead of throwing.
 */
import { inflateSync } from 'node:zlib';
import { err, ok, type Result } from '@hollowmere/shared';
import { PNG_SIGNATURE, PixelImage } from './png';

/** Channels per pixel for each PNG color type. */
const CHANNELS: Readonly<Record<number, number>> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

interface Header {
  width: number;
  height: number;
  bitDepth: number;
  colorType: number;
  interlace: number;
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

/** Reverses the per-scanline filters in place and returns the unfiltered rows. */
function unfilter(
  raw: Uint8Array,
  stride: number,
  height: number,
  bpp: number,
): Result<Uint8Array> {
  if (raw.length < (stride + 1) * height) return err('IDAT', 'image data is truncated');
  const out = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)] ?? 0;
    const src = y * (stride + 1) + 1;
    const row = y * stride;
    const prev = row - stride;
    for (let i = 0; i < stride; i++) {
      const x = raw[src + i] ?? 0;
      const a = i >= bpp ? (out[row + i - bpp] ?? 0) : 0;
      const b = y > 0 ? (out[prev + i] ?? 0) : 0;
      const c = y > 0 && i >= bpp ? (out[prev + i - bpp] ?? 0) : 0;
      let v: number;
      switch (filter) {
        case 0:
          v = x;
          break;
        case 1:
          v = x + a;
          break;
        case 2:
          v = x + b;
          break;
        case 3:
          v = x + ((a + b) >> 1);
          break;
        case 4:
          v = x + paeth(a, b, c);
          break;
        default:
          return err(`row ${y}`, `unknown filter type ${filter}`);
      }
      out[row + i] = v & 0xff;
    }
  }
  return ok(out);
}

/** Decodes a PNG file into RGBA pixels. */
export function decodePng(bytes: Uint8Array): Result<PixelImage> {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (buf.length < 8 || !buf.subarray(0, 8).equals(PNG_SIGNATURE)) {
    return err('signature', 'not a PNG file');
  }

  let header: Header | undefined;
  let palette: Uint8Array | undefined;
  let trns: Uint8Array | undefined;
  const idat: Buffer[] = [];
  let offset = 8;
  let ended = false;
  while (offset + 8 <= buf.length) {
    const len = buf.readUInt32BE(offset);
    const type = buf.toString('ascii', offset + 4, offset + 8);
    const end = offset + 8 + len;
    if (end + 4 > buf.length) return err(type, 'chunk is truncated');
    const payload = buf.subarray(offset + 8, end);
    if (type === 'IHDR') {
      if (len !== 13) return err('IHDR', 'invalid header length');
      header = {
        width: payload.readUInt32BE(0),
        height: payload.readUInt32BE(4),
        bitDepth: payload[8] ?? 0,
        colorType: payload[9] ?? 0,
        interlace: payload[12] ?? 0,
      };
    } else if (type === 'PLTE') {
      palette = payload;
    } else if (type === 'tRNS') {
      trns = payload;
    } else if (type === 'IDAT') {
      idat.push(payload);
    } else if (type === 'IEND') {
      ended = true;
      break;
    }
    offset = end + 4;
  }

  if (!header) return err('IHDR', 'missing header');
  if (!ended) return err('IEND', 'missing end chunk');
  const { width, height, bitDepth, colorType, interlace } = header;
  if (width < 1 || height < 1) return err('IHDR', `invalid size ${width}x${height}`);
  const channels = CHANNELS[colorType];
  if (channels === undefined) return err('IHDR', `unknown color type ${colorType}`);
  const depthOk = colorType === 3 ? [1, 2, 4, 8].includes(bitDepth) : bitDepth === 8;
  if (!depthOk) {
    return err('IHDR', `unsupported bit depth ${bitDepth} for color type ${colorType}`);
  }
  if (interlace !== 0) return err('IHDR', 'interlaced PNGs are not supported');
  if (colorType === 3 && !palette) return err('PLTE', 'indexed PNG has no palette');

  let raw: Uint8Array;
  try {
    raw = inflateSync(Buffer.concat(idat));
  } catch (e) {
    return err('IDAT', `cannot inflate image data: ${e instanceof Error ? e.message : String(e)}`);
  }

  const bitsPerPixel = channels * bitDepth;
  const stride = Math.ceil((width * bitsPerPixel) / 8);
  const bpp = Math.max(1, bitsPerPixel >> 3);
  const rows = unfilter(raw, stride, height, bpp);
  if (!rows.ok) return rows;
  const px = rows.value;

  const image = new PixelImage(width, height);
  const out = image.data;
  const trnsGrey = colorType === 0 && trns && trns.length >= 2 ? (trns[1] ?? -1) : -1;
  const trnsRgb =
    colorType === 2 && trns && trns.length >= 6
      ? [trns[1] ?? -1, trns[3] ?? -1, trns[5] ?? -1]
      : undefined;

  for (let y = 0; y < height; y++) {
    const row = y * stride;
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      let r: number, g: number, b: number, a: number;
      if (colorType === 3) {
        const bitPos = x * bitDepth;
        const byte = px[row + (bitPos >> 3)] ?? 0;
        const shift = 8 - bitDepth - (bitPos & 7);
        const index = (byte >> shift) & ((1 << bitDepth) - 1);
        const pal = palette as Uint8Array;
        if (index * 3 + 2 >= pal.length) {
          return err(`pixel(${x},${y})`, `palette index ${index} is out of range`);
        }
        r = pal[index * 3] ?? 0;
        g = pal[index * 3 + 1] ?? 0;
        b = pal[index * 3 + 2] ?? 0;
        a = trns && index < trns.length ? (trns[index] ?? 255) : 255;
      } else {
        const i = row + x * channels;
        if (colorType === 0 || colorType === 4) {
          r = g = b = px[i] ?? 0;
          a = colorType === 4 ? (px[i + 1] ?? 0) : r === trnsGrey ? 0 : 255;
        } else {
          r = px[i] ?? 0;
          g = px[i + 1] ?? 0;
          b = px[i + 2] ?? 0;
          if (colorType === 6) a = px[i + 3] ?? 0;
          else a = trnsRgb && r === trnsRgb[0] && g === trnsRgb[1] && b === trnsRgb[2] ? 0 : 255;
        }
      }
      out[o] = r;
      out[o + 1] = g;
      out[o + 2] = b;
      out[o + 3] = a;
    }
  }
  return ok(image);
}
