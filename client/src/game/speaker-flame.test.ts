import { describe, expect, it } from 'vitest';
import { TILE_SIZE } from '@hollowmere/shared';
import { labelLayout } from './avatar-labels';
import { CANDLE_FLAME, flameFrame, flamePlacement } from './speaker-flame';

describe('flameFrame', () => {
  it('loops the flicker frames over time (Req 17.4)', () => {
    const seen = new Set<number>();
    for (let t = 0; t < 1000; t += 25) seen.add(flameFrame(t, false));
    expect([...seen].sort()).toEqual([0, 1, 2, 3]);
  });

  it('holds frame 0 in Lights_On_Mode, with no flicker (Req 17.9)', () => {
    for (let t = 0; t < 1000; t += 25) expect(flameFrame(t, true)).toBe(0);
  });
});

describe('flamePlacement', () => {
  it('sits centered above the name tag without touching it or the status dot', () => {
    const { tag, dot } = labelLayout(64, 96, 30, 9);
    const flame = flamePlacement(tag);
    expect(flame.x + CANDLE_FLAME.frameWidth / 2).toBe(64 + TILE_SIZE / 2);
    // The tag's outline starts 1 px above the tag; the flame ends 1 px above that.
    expect(flame.y + CANDLE_FLAME.frameHeight).toBe(tag.y - 2);
    expect(flame.y + CANDLE_FLAME.frameHeight).toBeLessThan(dot.y);
  });
});
