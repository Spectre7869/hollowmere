import { describe, expect, it } from 'vitest';
import { BONE, IRON_GREY, VOID_BLACK, WAX_RED } from '@hollowmere/shared';
import { fromAscii, mapColors, mirrorX, outline, pixelHex, setWrapped, transpose } from './draw';
import { PixelImage } from './png';

describe('draw helpers', () => {
  it('fromAscii maps legend characters and leaves "." transparent', () => {
    const img = fromAscii(['w.', '.w'], { w: BONE });
    expect([pixelHex(img, 0, 0), pixelHex(img, 1, 0), pixelHex(img, 1, 1)]).toEqual([
      BONE,
      null,
      BONE,
    ]);
  });

  it('fromAscii rejects ragged rows and unknown characters', () => {
    expect(() => fromAscii(['ww', 'w'], { w: BONE })).toThrow(/row 1/);
    expect(() => fromAscii(['wz'], { w: BONE })).toThrow(/unknown char "z"/);
  });

  it('outline rings opaque pixels on all 8 neighbors without touching them', () => {
    const img = new PixelImage(3, 3);
    img.setPixel(1, 1, BONE);
    const out = outline(img, VOID_BLACK);
    expect(pixelHex(out, 1, 1)).toBe(BONE);
    for (const [x, y] of [
      [0, 0],
      [1, 0],
      [2, 2],
      [0, 1],
    ] as const) {
      expect(pixelHex(out, x, y)).toBe(VOID_BLACK);
    }
  });

  it('setWrapped wraps coordinates around the image edges', () => {
    const img = new PixelImage(4, 4);
    setWrapped(img, -1, 5, BONE);
    expect(pixelHex(img, 3, 1)).toBe(BONE);
  });

  it('mirrorX, transpose, and mapColors keep alpha and move pixels as expected', () => {
    const img = new PixelImage(3, 2);
    img.setPixel(0, 0, WAX_RED, 128);
    expect(pixelHex(mirrorX(img), 2, 0)).toBe(WAX_RED);
    const t = transpose(img);
    expect([t.width, t.height]).toEqual([2, 3]);
    const grey = mapColors(img, { [WAX_RED]: IRON_GREY });
    expect(pixelHex(grey, 0, 0)).toBe(IRON_GREY);
    expect(grey.getPixel(0, 0)[3]).toBe(128);
  });
});
