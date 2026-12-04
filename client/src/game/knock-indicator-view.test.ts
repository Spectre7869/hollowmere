import { describe, expect, it } from 'vitest';
import type { Area, GameMap } from '@hollowmere/shared';
import { KnockIndicatorView } from './knock-indicator-view';
import { KNOCK_TEXTURE_KEY } from './quick-icons';
import { recordingFactory } from './test-icons';

/**
 * A 9×9 map: a private room "Den" (cols 1–3, rows 2–4) closed by walls except a doorway at
 * (2, 5), and a public "Hall" to the right.
 */
function testMap(): GameMap {
  const width = 9;
  const height = 9;
  const walls = new Array<number>(width * height).fill(0);
  const set = (col: number, row: number) => (walls[row * width + col] = 1);
  for (let col = 0; col <= 8; col++) {
    set(col, 0);
    set(col, 1);
    if (col !== 2) set(col, 5);
  }
  for (let row = 2; row <= 4; row++) {
    set(0, row);
    set(4, row);
  }
  const zero = () => new Array<number>(width * height).fill(0);
  const areas: Area[] = [
    { name: 'Den', type: 'private', col: 1, row: 2, w: 3, h: 3 },
    { name: 'Hall', type: 'public', col: 5, row: 2, w: 4, h: 3 },
  ];
  return {
    width,
    height,
    tileSize: 32,
    layers: { floor: zero(), walls, objects: zero(), aboveAvatar: zero(), effects: zero() },
    objects: [],
    areas,
  };
}

describe('KnockIndicatorView (Req 45.3, 45.8)', () => {
  it('draws on the first Door_Tile and removes the indicator after 3 s', () => {
    const { factory, made, live } = recordingFactory();
    const view = new KnockIndicatorView(testMap(), factory);
    view.show('Den', 500, false);
    expect(made).toHaveLength(1);
    expect(made[0]!.texture).toBe(KNOCK_TEXTURE_KEY);
    expect({ x: made[0]!.x, y: made[0]!.y }).toEqual({ x: 2 * 32, y: 5 * 32 });
    view.update(3199, false);
    expect(live()).toHaveLength(1);
    view.update(3500, false);
    expect(live()).toHaveLength(0);
    expect(view.size).toBe(0);
  });

  it('animates all three frames normally', () => {
    const { factory, made } = recordingFactory();
    const view = new KnockIndicatorView(testMap(), factory);
    view.show('Den', 0, false);
    const frames = new Set<number>();
    for (let t = 0; t < 3000; t += 16) {
      view.update(t, false);
      frames.add(made[0]!.frame);
    }
    expect([...frames].sort()).toEqual([0, 1, 2]);
  });

  it('shows only frame 1 (the first frame), unmoving, in Lights_On_Mode', () => {
    const { factory, made } = recordingFactory();
    const view = new KnockIndicatorView(testMap(), factory);
    view.show('Den', 0, true);
    for (let t = 0; t < 3000; t += 16) {
      view.update(t, true);
      expect(made[0]!.frame).toBe(0);
      expect(made[0]!.alpha).toBe(1);
    }
    expect(made[0]!.positions).toBe(1);
  });

  it('restarts on a repeated knock and draws nothing for a non-private or unknown Area', () => {
    const { factory, made, live } = recordingFactory();
    const view = new KnockIndicatorView(testMap(), factory);
    view.show('Den', 0, false);
    view.show('Den', 2000, false);
    view.show('Hall', 0, false);
    view.show('Nowhere', 0, false);
    expect(made).toHaveLength(1);
    view.update(4000, false);
    expect(live()).toHaveLength(1);
    view.update(5000, false);
    expect(live()).toHaveLength(0);
  });

  it('destroys every indicator on shutdown', () => {
    const { factory, live } = recordingFactory();
    const view = new KnockIndicatorView(testMap(), factory);
    view.show('Den', 0, false);
    view.destroy();
    expect(live()).toHaveLength(0);
    expect(view.size).toBe(0);
  });
});
