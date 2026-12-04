import { describe, expect, it } from 'vitest';
import {
  appendPoint,
  BOARD_WIDTH,
  MAX_STROKE_POINTS,
  readStroke,
  strokeHit,
  wrapText,
  type Stroke,
} from './whiteboard-model';

describe('whiteboard model', () => {
  it('appends rounded, clamped points and skips near-duplicates', () => {
    let p = appendPoint([], 10.4, -5);
    expect(p).toEqual([10, 0]);
    expect(appendPoint(p, 11, 0)).toBe(p);
    p = appendPoint(p, BOARD_WIDTH + 50, 3);
    expect(p).toEqual([10, 0, BOARD_WIDTH, 3]);
    const full = Array.from({ length: MAX_STROKE_POINTS * 2 }, (_, i) => i * 10);
    expect(appendPoint(full, 1, 1)).toBe(full);
  });

  it('hits a stroke within the eraser radius plus half the line width', () => {
    const s: Stroke = { id: 's', color: 'void-black', width: 4, points: [0, 0, 100, 0] };
    expect(strokeHit(s, 50, 13, 12)).toBe(true);
    expect(strokeHit(s, 50, 15, 12)).toBe(false);
    expect(strokeHit(s, 112, 0, 12)).toBe(true);
    const dot: Stroke = { ...s, points: [5, 5] };
    expect(strokeHit(dot, 5, 18, 12)).toBe(true);
  });

  it('reads only well-formed strokes', () => {
    expect(readStroke({ id: 'a', color: 'void-black', width: 4, points: [1, 2] })).not.toBeNull();
    expect(readStroke({ id: 'a', color: 'hot-pink', width: 4, points: [1, 2] })).toBeNull();
    expect(readStroke({ id: 'a', color: 'void-black', width: 4, points: [1] })).toBeNull();
    expect(readStroke({ id: 'a', color: 'void-black', width: 4, points: [1, 'x'] })).toBeNull();
  });

  it('wraps text at the line width', () => {
    const measure = (s: string): number => s.length * 10;
    expect(wrapText('aa bb cc', 50, measure)).toEqual(['aa bb', 'cc']);
    expect(wrapText('abcdefgh', 30, measure)).toEqual(['abc', 'def', 'gh']);
  });
});
