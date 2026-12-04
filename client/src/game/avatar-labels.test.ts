import { describe, expect, it } from 'vitest';
import {
  BONE,
  BRUISED_PURPLE,
  MIDNIGHT_BLUE,
  MOSS_GREEN,
  TILE_SIZE,
  VOID_BLACK,
} from '@hollowmere/shared';
import {
  FALLBACK_NAME,
  labelLayout,
  NAME_TAG_MAX_CHARS,
  NAME_TAG_STYLE,
  nameTagText,
  STATUS_DOT_STYLES,
} from './avatar-labels';

/** WCAG 2 relative luminance of a `#rrggbb` color. */
function luminance(hex: string): number {
  const channel = (i: number): number => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

describe('nameTagText', () => {
  it('shows every character of a 32-character name', () => {
    const name = 'A'.repeat(NAME_TAG_MAX_CHARS);
    expect(nameTagText(name)).toBe(name);
  });

  it('trims, and shows Guest for a User with no saved name', () => {
    expect(nameTagText('  Mina  ')).toBe('Mina');
    expect(nameTagText('   ')).toBe(FALLBACK_NAME);
    expect(nameTagText('')).toBe(FALLBACK_NAME);
  });

  it('caps longer names at 32 characters without splitting a character', () => {
    const name = '👻'.repeat(40);
    expect(Array.from(nameTagText(name))).toHaveLength(NAME_TAG_MAX_CHARS);
  });
});

describe('STATUS_DOT_STYLES', () => {
  it('uses one palette color per Status and a bone ring only for Do Not Disturb', () => {
    expect(STATUS_DOT_STYLES.available).toMatchObject({ fill: MOSS_GREEN, ring: null });
    expect(STATUS_DOT_STYLES.busy).toMatchObject({ fill: BRUISED_PURPLE, ring: null });
    expect(STATUS_DOT_STYLES.away).toMatchObject({ fill: BONE, ring: null });
    expect(STATUS_DOT_STYLES.dnd).toMatchObject({ fill: MIDNIGHT_BLUE, ring: BONE });
  });

  it('points at the generated status icons', () => {
    expect(STATUS_DOT_STYLES.dnd.icon).toBe('icons/status-dnd.png');
  });
});

describe('NAME_TAG_STYLE', () => {
  it('draws void-black text on bone at 4.5:1 or more', () => {
    expect(NAME_TAG_STYLE).toMatchObject({ fill: BONE, text: VOID_BLACK });
    const [hi, lo] = [luminance(BONE), luminance(VOID_BLACK)];
    expect((hi + 0.05) / (lo + 0.05)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('labelLayout', () => {
  it('centers the tag above the Avatar and the dot under it', () => {
    const { tag, dot } = labelLayout(64, 96, 20, 9);
    expect(tag.x + tag.width / 2).toBe(64 + TILE_SIZE / 2);
    expect(tag.y + tag.height).toBeLessThanOrEqual(96);
    expect(dot.x).toBe(64 + TILE_SIZE / 2);
    expect(dot.y).toBeGreaterThan(96 + TILE_SIZE / 2);
  });

  it('keeps the same offsets from the Avatar wherever it is drawn', () => {
    const a = labelLayout(0, 0, 33, 9);
    const b = labelLayout(320, 160, 33, 9);
    expect(b.tag.x - a.tag.x).toBe(320);
    expect(b.tag.y - a.tag.y).toBe(160);
    expect(b.dot.x - a.dot.x).toBe(320);
    expect(b.dot.y - a.dot.y).toBe(160);
  });
});
