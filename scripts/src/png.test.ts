import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { BONE, GHOSTLY_CYAN, VOID_BLACK, hexToRgb } from '@hollowmere/shared';
import { PNG_SIGNATURE, PixelImage, encodePng } from './png';

interface DecodedPng {
  width: number;
  height: number;
  bitDepth: number;
  colorType: number;
  pixels: Buffer;
  chunkTypes: string[];
}

/** Minimal decoder for the writer's own output (RGBA, filter 0, one IDAT). */
function decode(png: Buffer): DecodedPng {
  expect(png.subarray(0, 8).equals(PNG_SIGNATURE)).toBe(true);
  let offset = 8;
  const chunkTypes: string[] = [];
  let ihdr: Buffer | undefined;
  const idat: Buffer[] = [];
  while (offset < png.length) {
    const len = png.readUInt32BE(offset);
    const type = png.toString('ascii', offset + 4, offset + 8);
    chunkTypes.push(type);
    const payload = png.subarray(offset + 8, offset + 8 + len);
    if (type === 'IHDR') ihdr = payload;
    if (type === 'IDAT') idat.push(payload);
    offset += 12 + len;
  }
  if (!ihdr) throw new Error('missing IHDR');
  const width = ihdr.readUInt32BE(0);
  const height = ihdr.readUInt32BE(4);
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * 4;
  const pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    expect(raw[y * (stride + 1)]).toBe(0);
    raw.copy(pixels, y * stride, y * (stride + 1) + 1, (y + 1) * (stride + 1));
  }
  return { width, height, bitDepth: ihdr[8] ?? -1, colorType: ihdr[9] ?? -1, pixels, chunkTypes };
}

describe('encodePng', () => {
  it('writes a valid RGBA PNG with the exact pixel values', () => {
    const img = new PixelImage(32, 32);
    img.fillRect(0, 0, 32, 32, VOID_BLACK);
    img.setPixel(5, 7, BONE);
    img.setPixel(6, 7, GHOSTLY_CYAN, 128);

    const result = encodePng(img);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const png = decode(result.value);
    expect(png.chunkTypes).toEqual(['IHDR', 'IDAT', 'IEND']);
    expect([png.width, png.height, png.bitDepth, png.colorType]).toEqual([32, 32, 8, 6]);

    const at = (x: number, y: number) => [
      ...png.pixels.subarray((y * 32 + x) * 4, (y * 32 + x) * 4 + 4),
    ];
    expect(at(5, 7)).toEqual([...hexToRgb(BONE), 255]);
    expect(at(6, 7)).toEqual([...hexToRgb(GHOSTLY_CYAN), 128]);
    expect(at(0, 0)).toEqual([...hexToRgb(VOID_BLACK), 255]);
  });

  it('is byte-identical for identical images', () => {
    const make = () => {
      const img = new PixelImage(8, 8);
      img.fillRect(2, 2, 4, 4, BONE);
      return encodePng(img);
    };
    const a = make();
    const b = make();
    expect(a.ok && b.ok && a.value.equals(b.value)).toBe(true);
  });

  it('rejects a non-transparent pixel whose RGB is not in the palette', () => {
    const img = new PixelImage(4, 4);
    img.setPixel(2, 3, '#ff00ff');
    const result = encodePng(img);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.field).toBe('pixel(2,3)');
    expect(result.error.message).toContain('#ff00ff');
  });

  it('rejects a semi-transparent pixel with an off-palette RGB', () => {
    const img = new PixelImage(2, 2);
    img.setPixel(1, 0, '#123456', 40);
    expect(encodePng(img).ok).toBe(false);
  });

  it('accepts fully transparent pixels of any RGB and writes them as 0,0,0,0', () => {
    const data = new Uint8Array(4 * 4);
    data.set([0xff, 0x00, 0xff, 0], 0); // off-palette but fully transparent
    const result = encodePng(new PixelImage(2, 2, data));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect([...decode(result.value).pixels.subarray(0, 4)]).toEqual([0, 0, 0, 0]);
  });
});

describe('PixelImage', () => {
  it('ignores out-of-bounds writes and rejects malformed colors', () => {
    const img = new PixelImage(2, 2);
    img.setPixel(5, 5, BONE);
    expect(img.data.every((b) => b === 0)).toBe(true);
    expect(() => img.setPixel(0, 0, 'red')).toThrow(RangeError);
  });
});
