import { describe, expect, it } from 'vitest';
import {
  clampOffset,
  DRAG_THRESHOLD_PX,
  loadVideoPosition,
  moveDrag,
  naturalBox,
  startDrag,
  VIDEO_POSITION_STORAGE_KEY,
  VideoPositionStore,
  ZERO_OFFSET,
} from './video-position';

const mem = (initial: Record<string, string> = {}) => {
  const data = { ...initial };
  return {
    data,
    getItem: (k: string) => data[k] ?? null,
    setItem: (k: string, v: string) => void (data[k] = v),
  };
};

describe('dragging the Portrait_Bar (Req 60.7)', () => {
  it('starts a drag only after the pointer moves more than 6 px, so taps still enlarge', () => {
    expect(DRAG_THRESHOLD_PX).toBe(6);
    const s = startDrag(1, 100, 100, { x: 10, y: 0 });
    expect(moveDrag(s, 104, 104).offset).toBeNull(); // 5.7 px
    expect(moveDrag(s, 106, 100).offset).toBeNull(); // exactly 6 px
    const moved = moveDrag(s, 107, 100);
    expect(moved.offset).toEqual({ x: 17, y: 0 });
    expect(moved.state.dragging).toBe(true);
    // Once dragging, small moves follow the pointer too.
    expect(moveDrag(moved.state, 101, 101).offset).toEqual({ x: 11, y: 1 });
  });

  it('keeps the bar inside the viewport', () => {
    const natural = { left: 100, top: 8, right: 300, bottom: 140 };
    const viewport = { width: 400, height: 800 };
    expect(clampOffset({ x: 50, y: 200 }, natural, viewport)).toEqual({ x: 50, y: 200 });
    expect(clampOffset({ x: -500, y: -500 }, natural, viewport)).toEqual({ x: -100, y: -8 });
    expect(clampOffset({ x: 500, y: 2000 }, natural, viewport)).toEqual({ x: 100, y: 660 });
    // After a rotation to a smaller viewport, a saved offset is pulled back on screen.
    expect(clampOffset({ x: 100, y: 660 }, natural, { width: 320, height: 400 })).toEqual({
      x: 20,
      y: 260,
    });
  });

  it('keeps the start edge in view for a bar wider than the viewport', () => {
    const wide = { left: -20, top: 0, right: 500, bottom: 100 };
    expect(clampOffset({ x: 0, y: 0 }, wide, { width: 400, height: 800 }).x).toBe(20);
  });

  it('measures the unmoved box from the moved one', () => {
    expect(naturalBox({ left: 150, top: 58, right: 350, bottom: 190 }, { x: 50, y: 50 })).toEqual({
      left: 100,
      top: 8,
      right: 300,
      bottom: 140,
    });
  });
});

describe('saved video position (Req 60.7)', () => {
  it('saves the offset and resets it to the top center', () => {
    const storage = mem();
    const store = new VideoPositionStore(storage);
    expect(store.getSnapshot()).toEqual(ZERO_OFFSET);
    store.set({ x: 12, y: 40 });
    expect(JSON.parse(storage.data[VIDEO_POSITION_STORAGE_KEY]!)).toEqual({ x: 12, y: 40 });
    expect(new VideoPositionStore(storage).getSnapshot()).toEqual({ x: 12, y: 40 });
    let calls = 0;
    store.subscribe(() => calls++);
    store.reset();
    expect(store.getSnapshot()).toEqual({ x: 0, y: 0 });
    expect(calls).toBe(1);
  });

  it('treats bad storage as the top center', () => {
    expect(loadVideoPosition(mem({ [VIDEO_POSITION_STORAGE_KEY]: '{"x":"a"}' }))).toEqual(
      ZERO_OFFSET,
    );
    expect(loadVideoPosition(mem({ [VIDEO_POSITION_STORAGE_KEY]: 'nope' }))).toEqual(ZERO_OFFSET);
    expect(loadVideoPosition(null)).toEqual(ZERO_OFFSET);
  });
});
