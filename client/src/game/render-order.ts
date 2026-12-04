/**
 * Avatar draw order for the World_Renderer (Req 6.2). Pure, so it can be tested without
 * Phaser; the World scene re-applies it every frame.
 */

export interface RenderOrderAvatar {
  /** User id. */
  id: string;
  /** Drawn Map position (any consistent unit, such as pixels). */
  x: number;
  y: number;
}

/** Code-unit string order, independent of locale, so every client sorts the same way. */
function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Returns a new array of the Avatars in back-to-front draw order: y ascending, then
 * x ascending, then User id ascending. The Avatar with greater y (then greater x, then
 * greater User id) draws in front. The order depends only on positions and ids, never
 * on input order, so it is stable between frames.
 */
export function renderOrder<T extends RenderOrderAvatar>(avatars: readonly T[]): T[] {
  return [...avatars].sort((a, b) => a.y - b.y || a.x - b.x || compareIds(a.id, b.id));
}
