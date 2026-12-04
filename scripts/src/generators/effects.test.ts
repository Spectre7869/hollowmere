import { describe, expect, it } from 'vitest';
import { HOLLOWMERE_PALETTE } from '@hollowmere/shared';
import { CANDLE_FLAME_EFFECT, REQUIRED_EFFECTS } from '../asset-inventory';
import { captureGenerator } from '../capture';
import { pixelHex } from '../draw';
import {
  CANDLE_FLAME_SHEET,
  KNOCK_EFFECT_PATH,
  KNOCK_FRAMES,
  candleFlameStrip,
  effectsGenerator,
  knockStrip,
} from './effects';

const familyOf = new Map(HOLLOWMERE_PALETTE.map((e) => [e.hex, e.family]));

/** Opaque pixel colors of frame `f`, row-major, with null for transparent pixels. */
function frame(f: number): Array<string | null> {
  const img = candleFlameStrip();
  const { frameWidth, frameHeight } = CANDLE_FLAME_SHEET;
  const out: Array<string | null> = [];
  for (let y = 0; y < frameHeight; y++) {
    for (let x = 0; x < frameWidth; x++) out.push(pixelHex(img, f * frameWidth + x, y));
  }
  return out;
}

describe('Active_Speaker candle flame (Req 17.4, 17.9)', () => {
  it('is a required strip of 4 frames of 8x12, written by the effects generator', async () => {
    expect(REQUIRED_EFFECTS).toContain(CANDLE_FLAME_EFFECT);
    const fx = await captureGenerator(effectsGenerator);
    const img = fx.images.get(CANDLE_FLAME_EFFECT);
    expect([img?.width, img?.height]).toEqual([32, 12]);
    expect(CANDLE_FLAME_SHEET).toMatchObject({ frameWidth: 8, frameHeight: 12, frames: 4 });
  });

  it('uses only opaque candle-family colors, with the outline in ember red', () => {
    const img = candleFlameStrip();
    for (let y = 0; y < img.height; y++) {
      for (let x = 0; x < img.width; x++) {
        const [, , , a] = img.getPixel(x, y);
        const hex = pixelHex(img, x, y);
        if (hex === null) continue;
        expect(a).toBe(255);
        expect(familyOf.get(hex)).toBe('candle');
      }
    }
    // Every frame's bottom pixel row is the ember-red outline.
    for (let f = 0; f < 4; f++) {
      const bottom = frame(f)
        .slice(-8)
        .filter((h) => h !== null);
      expect(new Set(bottom)).toEqual(new Set(['#a8321c']));
    }
  });

  it('flickers: every frame differs from the static frame 0', () => {
    const still = frame(0);
    for (let f = 1; f < 4; f++) expect(frame(f)).not.toEqual(still);
  });
});

describe('knock indicator (Req 55.4)', () => {
  const colors = (img = knockStrip(), x0 = 0, x1 = img.width): Set<string> => {
    const out = new Set<string>();
    for (let y = 0; y < img.height; y++)
      for (let x = x0; x < x1; x++) {
        const hex = pixelHex(img, x, y);
        if (hex !== null) out.add(hex);
      }
    return out;
  };

  it('is written by the effects generator as a 96×32 strip of three 32×32 frames', async () => {
    const fx = await captureGenerator(effectsGenerator);
    const img = fx.images.get(KNOCK_EFFECT_PATH);
    expect(KNOCK_EFFECT_PATH).toBe('effects/knock.png');
    expect([img?.width, img?.height]).toEqual([96, 32]);
    expect(KNOCK_FRAMES).toBe(3);
  });

  it('uses only gilt-gold, parchment, and void-black, in every frame', () => {
    const allowed = ['#d0a640', '#ecdcb0', '#0b0a14'];
    expect([...colors()].sort()).toEqual([...allowed].sort());
    for (let f = 0; f < 3; f++) {
      const c = colors(knockStrip(), f * 32, f * 32 + 32);
      expect([...c].sort()).toEqual([...allowed].sort());
    }
  });

  it('draws frame 1 complete on its own and is fully opaque or transparent', () => {
    const img = knockStrip();
    for (let y = 0; y < 32; y++)
      for (let x = 0; x < 96; x++) expect([0, 255]).toContain(img.getPixel(x, y)[3]);
    const ink = (f: number): number => {
      let n = 0;
      for (let y = 0; y < 32; y++)
        for (let x = 0; x < 32; x++) if (pixelHex(img, f * 32 + x, y) !== null) n++;
      return n;
    };
    expect(ink(0)).toBeGreaterThan(100);
    expect(ink(1)).toBeGreaterThan(ink(0));
    expect(ink(2)).toBeGreaterThan(ink(1));
  });

  it('is deterministic', () => {
    expect(Buffer.from(knockStrip().data).equals(Buffer.from(knockStrip().data))).toBe(true);
  });
});
