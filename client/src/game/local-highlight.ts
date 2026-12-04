/**
 * The local Avatar highlight (Req 30.5): a thin candle-orange ring under the local Avatar's
 * feet, so you can find yourself in a crowd. Candle orange means a human or active state,
 * and this is the "you" state. Only the local Avatar gets it, and it is steady (no flicker
 * or pulse), so it is the same in Lights_On_Mode. Pure: the ring's pixels in the Avatar's
 * 32×32 frame.
 */

/** Ring center and radii in the 32×32 Avatar frame: around the feet, inside the frame. */
export const LOCAL_HIGHLIGHT_RING = { cx: 16, cy: 27, rx: 9, ry: 4 } as const;

/** Pixels (x, y) of a 1-pixel ellipse outline, each listed once. */
export function localHighlightPixels(): Array<readonly [number, number]> {
  const { cx, cy, rx, ry } = LOCAL_HIGHLIGHT_RING;
  const seen = new Set<number>();
  const out: Array<readonly [number, number]> = [];
  const plot = (dx: number, dy: number): void => {
    const x = cx + dx;
    const y = cy + dy;
    const key = y * 64 + x;
    if (seen.has(key)) return;
    seen.add(key);
    out.push([x, y]);
  };
  for (let dx = -rx; dx <= rx; dx++) {
    const dy = Math.round(ry * Math.sqrt(1 - (dx / rx) ** 2));
    plot(dx, dy);
    plot(dx, -dy);
  }
  for (let dy = -ry; dy <= ry; dy++) {
    const dx = Math.round(rx * Math.sqrt(1 - (dy / ry) ** 2));
    plot(dx, dy);
    plot(-dx, dy);
  }
  return out;
}
