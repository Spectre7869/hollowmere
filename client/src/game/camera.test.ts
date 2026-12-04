import { describe, expect, it } from 'vitest';
import {
  chooseZoom,
  computeCamera,
  defaultView,
  FAR_ZOOM,
  MEDIUM_ZOOM,
  toPhaserScroll,
  viewZoom,
  visibleWorldSize,
} from './camera';

describe('chooseZoom', () => {
  const tilesAcross = (width: number): number => width / (chooseZoom(width, 32) * 32);

  it('uses 2x at 1280 px with 32-px Tiles, showing 20 Tiles across', () => {
    expect(chooseZoom(1280, 32)).toBe(2);
    expect(tilesAcross(1280)).toBe(20);
  });

  it('keeps 2x up to 30 Tiles across (1920 px)', () => {
    expect(chooseZoom(1920, 32)).toBe(2);
    expect(chooseZoom(1921, 32)).toBe(3);
  });

  it('steps up on wide screens so 20-30 Tiles stay visible', () => {
    expect(chooseZoom(2560, 32)).toBe(3);
    expect(chooseZoom(3840, 32)).toBe(4);
    for (const width of [1280, 1366, 1600, 1920, 2200, 2560, 3000, 3440, 3840, 5120, 7680]) {
      const tiles = tilesAcross(width);
      expect(tiles).toBeGreaterThanOrEqual(20);
      expect(tiles).toBeLessThanOrEqual(30);
    }
  });

  it('never goes below 2x on narrow or mobile widths', () => {
    expect(chooseZoom(375, 32)).toBe(2);
    expect(chooseZoom(800, 32)).toBe(2);
  });

  it('returns an integer for any width', () => {
    for (const width of [333, 1001, 1279, 2047, 4097]) {
      expect(Number.isInteger(chooseZoom(width, 32))).toBe(true);
    }
  });

  it('falls back to 2x for invalid sizes', () => {
    expect(chooseZoom(0, 32)).toBe(2);
    expect(chooseZoom(-100, 32)).toBe(2);
    expect(chooseZoom(Number.NaN, 32)).toBe(2);
    expect(chooseZoom(1280, 0)).toBe(2);
  });
});

describe('zoomed camera placement', () => {
  const map = { width: 60 * 32, height: 46 * 32 };
  const screen = { width: 1280, height: 720 };
  const zoom = 2;
  // Phaser 3 screen → world for a camera at (0,0) with origin 0.5 (BaseCamera.getWorldPoint).
  const screenToWorld = (scroll: { x: number; y: number }, sx: number, sy: number) => ({
    x: scroll.x + screen.width / 2 + (sx - screen.width / 2) / zoom,
    y: scroll.y + screen.height / 2 + (sy - screen.height / 2) / zoom,
  });

  it('visible world extent is the screen divided by the zoom', () => {
    expect(visibleWorldSize(screen, 2)).toEqual({ width: 640, height: 360 });
  });

  it('leaves the scroll unchanged at zoom 1', () => {
    expect(toPhaserScroll({ x: 100, y: 50 }, screen, 1)).toEqual({ x: 100, y: 50 });
  });

  it('puts the Avatar at the screen center under zoom', () => {
    const avatar = { x: 900, y: 700 };
    const topLeft = computeCamera(map, visibleWorldSize(screen, zoom), avatar);
    const scroll = toPhaserScroll(topLeft, screen, zoom);
    expect(screenToWorld(scroll, screen.width / 2, screen.height / 2)).toEqual(avatar);
  });

  it('clamps to Map edges under zoom so nothing outside the Map shows', () => {
    const view = visibleWorldSize(screen, zoom);
    for (const avatar of [
      { x: 16, y: 16 },
      { x: map.width - 16, y: map.height - 16 },
    ]) {
      const scroll = toPhaserScroll(computeCamera(map, view, avatar), screen, zoom);
      const tl = screenToWorld(scroll, 0, 0);
      const br = screenToWorld(scroll, screen.width, screen.height);
      expect(tl.x).toBeGreaterThanOrEqual(0);
      expect(tl.y).toBeGreaterThanOrEqual(0);
      expect(br.x).toBeLessThanOrEqual(map.width);
      expect(br.y).toBeLessThanOrEqual(map.height);
    }
    const corner = toPhaserScroll(computeCamera(map, view, { x: 16, y: 16 }), screen, zoom);
    expect(screenToWorld(corner, 0, 0)).toEqual({ x: 0, y: 0 });
  });
});

const map = { width: 1792, height: 1472 };
const view = { width: 800, height: 600 };

describe('computeCamera', () => {
  it('centers the Avatar when it is away from the Map edges', () => {
    expect(computeCamera(map, view, { x: 900, y: 700 })).toEqual({ x: 500, y: 400 });
  });

  it('clamps to the top-left Map edge', () => {
    expect(computeCamera(map, view, { x: 16, y: 16 })).toEqual({ x: 0, y: 0 });
  });

  it('clamps to the bottom-right Map edge', () => {
    expect(computeCamera(map, view, { x: 1780, y: 1460 })).toEqual({ x: 992, y: 872 });
  });

  it('centers the Map on an axis where it is smaller than the viewport', () => {
    const small = { width: 320, height: 2000 };
    expect(computeCamera(small, view, { x: 16, y: 1000 })).toEqual({ x: -240, y: 700 });
  });

  it('centers the Map on both axes when it fits in the viewport', () => {
    expect(computeCamera({ width: 400, height: 200 }, view, { x: 390, y: 10 })).toEqual({
      x: -200,
      y: -200,
    });
  });

  it('uses offset 0 when the Map exactly matches the viewport', () => {
    expect(computeCamera({ width: 800, height: 600 }, view, { x: 10, y: 590 })).toEqual({
      x: 0,
      y: 0,
    });
  });
});

describe('View: Near / Medium / Far (Req 60.6)', () => {
  it('uses the Req 6.16 zoom for Near, 1.5 for Medium, and 1 for Far', () => {
    for (const width of [375, 1280, 1921, 3840]) {
      expect(viewZoom('near', width, 32)).toBe(chooseZoom(width, 32));
      expect(viewZoom('medium', width, 32)).toBe(1.5);
      expect(viewZoom('far', width, 32)).toBe(1);
    }
    expect(MEDIUM_ZOOM).toBe(1.5);
    expect(FAR_ZOOM).toBe(1);
    // Near is 2 at phone and laptop widths.
    expect(viewZoom('near', 390, 32)).toBe(2);
    expect(viewZoom('near', 1280, 32)).toBe(2);
  });

  it('gives 1.5 only for Medium, and whole numbers otherwise', () => {
    for (const width of [0, 333, 599, 1001, 2047, Number.NaN]) {
      expect(Number.isInteger(viewZoom('near', width, 32))).toBe(true);
      expect(Number.isInteger(viewZoom('far', width, 32))).toBe(true);
      expect(viewZoom('medium', width, 32)).toBe(1.5);
    }
  });

  it('defaults to Medium on touch-only devices and Near elsewhere', () => {
    expect(defaultView(true)).toBe('medium');
    expect(defaultView(false)).toBe('near');
  });

  it('puts the Avatar at the screen center and keeps the Map edges at zoom 1.5', () => {
    const map = { width: 60 * 32, height: 46 * 32 };
    const screen = { width: 390, height: 844 };
    const zoom = 1.5;
    const view = visibleWorldSize(screen, zoom);
    expect(view).toEqual({ width: 260, height: 844 / 1.5 });
    const avatar = { x: 900, y: 700 };
    const scroll = toPhaserScroll(computeCamera(map, view, avatar), screen, zoom);
    // Phaser screen → world for origin 0.5 (BaseCamera.getWorldPoint).
    const center = {
      x: scroll.x + screen.width / 2,
      y: scroll.y + screen.height / 2,
    };
    expect(center.x).toBeCloseTo(avatar.x);
    expect(center.y).toBeCloseTo(avatar.y);
    // Near the top-left corner the visible world starts at 0, 0.
    const corner = computeCamera(map, view, { x: 10, y: 10 });
    expect(corner).toEqual({ x: 0, y: 0 });
    const s = toPhaserScroll(corner, screen, zoom);
    expect(s.x + screen.width / 2 - screen.width / 2 / zoom).toBeCloseTo(0);
  });
});
