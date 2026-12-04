import { describe, expect, it } from 'vitest';
import { REACTION_ICONS } from '@hollowmere/shared';
import { CANDLE_FLAME, flamePlacement } from './speaker-flame';
import { labelLayout } from './avatar-labels';
import {
  KNOCK_INDICATOR_MS,
  knockFrameAt,
  QUICK_ICON_SIZE,
  QUICK_ICON_X,
  QUICK_ICON_Y,
  REACTION_SHOW_MS,
  REACTION_SLOT_OFFSETS,
  REACTION_STACK_LIMIT,
  reactionIconPath,
  reactionShowing,
  reactionSlotOffset,
  WAVE_ICON_MS,
  waveIconOffset,
} from './quick-icons';

describe('wave icon timing (Req 44.2, 44.6)', () => {
  it('shows for 2 s within the 200 ms tolerance', () => {
    expect(WAVE_ICON_MS).toBeGreaterThanOrEqual(1800);
    expect(WAVE_ICON_MS).toBeLessThanOrEqual(2200);
    for (const lightsOn of [false, true]) {
      expect(waveIconOffset(0, lightsOn)).not.toBeNull();
      expect(waveIconOffset(1799, lightsOn)).not.toBeNull();
      expect(waveIconOffset(2200, lightsOn)).toBeNull();
    }
  });

  it('wiggles by at most 1 px normally and never moves in Lights_On_Mode', () => {
    const normal = new Set<number | null>();
    for (let t = 0; t < WAVE_ICON_MS; t += 10) {
      normal.add(waveIconOffset(t, false));
      expect(waveIconOffset(t, true)).toBe(0);
    }
    expect([...normal].sort()).toEqual([0, 1]);
  });
});

describe('knock indicator timing (Req 45.3, 45.8)', () => {
  it('shows for 3 s within the 300 ms tolerance', () => {
    expect(KNOCK_INDICATOR_MS).toBeGreaterThanOrEqual(2700);
    expect(KNOCK_INDICATOR_MS).toBeLessThanOrEqual(3300);
    for (const lightsOn of [false, true]) {
      expect(knockFrameAt(2699, lightsOn)).not.toBeNull();
      expect(knockFrameAt(3300, lightsOn)).toBeNull();
    }
  });

  it('plays all three frames normally and only the first frame in Lights_On_Mode', () => {
    const normal = new Set<number | null>();
    for (let t = 0; t < KNOCK_INDICATOR_MS; t += 10) {
      normal.add(knockFrameAt(t, false));
      expect(knockFrameAt(t, true)).toBe(0);
    }
    expect([...normal].sort()).toEqual([0, 1, 2]);
  });

  it('treats negative and NaN times as the start', () => {
    expect(knockFrameAt(-50, false)).toBe(0);
    expect(knockFrameAt(Number.NaN, true)).toBe(0);
    expect(waveIconOffset(-50, false)).toBe(0);
  });
});

describe('reaction timing and slots (Req 47.4, 47.5)', () => {
  it('shows for 2 s within the 200 ms tolerance', () => {
    expect(REACTION_SHOW_MS).toBeGreaterThanOrEqual(1800);
    expect(REACTION_SHOW_MS).toBeLessThanOrEqual(2200);
    expect(reactionShowing(0)).toBe(true);
    expect(reactionShowing(1799)).toBe(true);
    expect(reactionShowing(2200)).toBe(false);
  });

  it('gives the six slots six different horizontal offsets that wrap', () => {
    expect(REACTION_STACK_LIMIT).toBe(6);
    expect(new Set(REACTION_SLOT_OFFSETS).size).toBe(6);
    for (let s = 0; s < 6; s++) expect(reactionSlotOffset(s + 6)).toBe(reactionSlotOffset(s));
  });

  it('keeps every slot near the Avatar', () => {
    for (const dx of REACTION_SLOT_OFFSETS) {
      expect(QUICK_ICON_X + dx).toBeGreaterThanOrEqual(-QUICK_ICON_SIZE / 2);
      expect(QUICK_ICON_X + dx + QUICK_ICON_SIZE).toBeLessThanOrEqual(32 + QUICK_ICON_SIZE / 2);
    }
  });

  it('names one asset per Reaction icon', () => {
    expect(REACTION_ICONS.map(reactionIconPath)).toContain('icons/reactions/thumbs-up.png');
  });
});

describe('icon layout', () => {
  it('sits above the name tag and the flame slot', () => {
    // A tag as tall as the 7 px font allows (text up to 9 px plus 1 px padding each side).
    const { tag } = labelLayout(0, 0, 40, 9);
    const flame = flamePlacement(tag);
    expect(QUICK_ICON_Y + QUICK_ICON_SIZE).toBeLessThanOrEqual(flame.y);
    expect(flame.y + CANDLE_FLAME.frameHeight).toBeLessThanOrEqual(tag.y);
  });
});
