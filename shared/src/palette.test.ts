import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  BONE,
  BRUISED_PURPLE,
  CANDLE_ORANGE,
  GHOSTLY_CYAN,
  HOLLOWMERE_PALETTE,
  MIDNIGHT_BLUE,
  MOSS_GREEN,
  hexToRgb,
  isPaletteColor,
} from './palette';
import * as palette from './palette';

const ROW = /^\| ([a-z-]+) \| (#[0-9a-f]{6}) \| ([a-z]+) \|/;

function readSteeringPalette(): { id: string; hex: string; family: string }[] {
  const md = readFileSync(
    new URL('../../.kiro/steering/art-direction.md', import.meta.url),
    'utf8',
  );
  return md
    .split(/\r?\n/)
    .map((line) => ROW.exec(line))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => ({ id: m[1]!, hex: m[2]!, family: m[3]! }));
}

const constantName = (id: string): string => id.toUpperCase().replace(/-/g, '_');

describe('palette', () => {
  it('mirrors every row of the art-direction.md palette table in order', () => {
    const steering = readSteeringPalette();
    expect(steering).toHaveLength(64);
    expect(HOLLOWMERE_PALETTE.map(({ id, hex, family }) => ({ id, hex, family }))).toEqual(
      steering,
    );
  });

  it('has unique ids and unique hex values', () => {
    const ids = HOLLOWMERE_PALETTE.map((e) => e.id);
    const hexes = HOLLOWMERE_PALETTE.map((e) => e.hex);
    expect(new Set(ids).size).toBe(64);
    expect(new Set(hexes).size).toBe(64);
  });

  it('includes the required families', () => {
    const families = new Set(HOLLOWMERE_PALETTE.map((e) => e.family));
    for (const family of ['base', 'nature', 'highlight', 'candle', 'spirit'] as const) {
      expect(families.has(family), family).toBe(true);
    }
  });

  it('exports a named constant per palette id', () => {
    const exported = palette as unknown as Record<string, unknown>;
    for (const { id, hex } of HOLLOWMERE_PALETTE) {
      expect(exported[constantName(id)], id).toBe(hex);
    }
  });

  it('exposes the meaning colors used by status dots and accents', () => {
    expect(MOSS_GREEN).toBe('#5a9a3e');
    expect(BRUISED_PURPLE).toBe('#5e3a80');
    expect(BONE).toBe('#f0e6cc');
    expect(MIDNIGHT_BLUE).toBe('#263463');
    expect(CANDLE_ORANGE).toBe('#f28a1e');
    expect(GHOSTLY_CYAN).toBe('#4fe0d6');
  });

  it('accepts every palette entry', () => {
    for (const { hex, rgb } of HOLLOWMERE_PALETTE) {
      expect(rgb).toEqual(hexToRgb(hex));
      expect(isPaletteColor([rgb[0], rgb[1], rgb[2]]), hex).toBe(true);
    }
  });

  it('rejects colors that are not in the palette', () => {
    expect(isPaletteColor([0, 0, 0])).toBe(false);
    expect(isPaletteColor([255, 255, 255])).toBe(false);
    // One channel off from moss-green (#5a9a3e).
    expect(isPaletteColor([0x5a, 0x9a, 0x3f])).toBe(false);
  });

  it('rejects out-of-range and non-integer channels', () => {
    expect(isPaletteColor([0x5a, 0x9a, 0x3e + 0.5])).toBe(false);
    expect(isPaletteColor([-1, 0, 0])).toBe(false);
    expect(isPaletteColor([256 + 0x5a, 0x9a, 0x3e])).toBe(false);
    expect(isPaletteColor([Number.NaN, 0x9a, 0x3e])).toBe(false);
  });
});
