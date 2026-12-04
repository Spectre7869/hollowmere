/**
 * Interaction_System rules that need no Phaser (Req 23): what the X and Escape keys do,
 * which Tile the selection is measured from, and how the glows and the "Press X" hint look.
 * The object choice itself is `interactionView` / `nearestInteractive` in `shared`.
 */
import { VOID_BLACK, type MapObject, type Tile } from '@hollowmere/shared';
import { SYSTEM_COLORS } from './meaning-colors';

export interface InteractKeyEvent {
  key: string;
  code?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
}

export interface InteractContext {
  /** A text field has focus: X is typed text, never an interaction (Req 23.6). */
  textFocused: boolean;
  /** The id of the object whose panel is open, or null when none is. */
  openObjectId: string | null;
  /** The object the hint marks (`interactionView`), or null when no hint is shown. */
  chosen: MapObject | null;
}

export type InteractAction =
  { type: 'open'; object: MapObject } | { type: 'close'; objectId: string } | null;

/** True for the X key, by character or by physical key. */
export function isInteractKey(e: InteractKeyEvent): boolean {
  return e.key === 'x' || e.key === 'X' || e.code === 'KeyX';
}

/**
 * What a key press does: X opens the chosen object's panel when the hint is shown, no
 * panel is open, and no text field has focus (Req 23.3, 23.6, 23.7); Escape closes the
 * open panel (Req 23.5). Anything else, or a modified key, does nothing.
 */
export function interactKeyAction(e: InteractKeyEvent, ctx: InteractContext): InteractAction {
  if (e.ctrlKey === true || e.metaKey === true || e.altKey === true) return null;
  if (e.key === 'Escape') {
    return ctx.openObjectId === null ? null : { type: 'close', objectId: ctx.openObjectId };
  }
  if (!isInteractKey(e) || ctx.textFocused || ctx.openObjectId !== null || ctx.chosen === null) {
    return null;
  }
  return { type: 'open', object: ctx.chosen };
}

/**
 * The Tile the selection is measured from: the Tile nearest the Avatar's drawn position
 * (in Tile units). While stepping it switches halfway through the 250 ms step, so the hint
 * follows the Avatar the moment it is drawn mostly on the new Tile.
 */
export function interactionTile(x: number, y: number): Tile {
  return { col: Math.round(x), row: Math.round(y) };
}

/**
 * Glow styles (Req 23.1, 23.2). Both use the ghostly-cyan system family. The default
 * glow is a thin, faint outline; the strengthened one is wider and brighter. Neither
 * pulses or flickers, so both are the same with Lights_On_Mode on (Req 23.1, 27).
 */
export const INTERACT_GLOW = {
  default: { color: SYSTEM_COLORS.glow, alpha: 0.35, widthPx: 1, fillAlpha: 0 },
  strong: {
    color: SYSTEM_COLORS.glow,
    alpha: 0.9,
    widthPx: 2,
    fillAlpha: 0.16,
    inner: SYSTEM_COLORS.highlight,
  },
} as const;

/**
 * "Press X" hint: void-black text on a ghostly-cyan label with a void-black outline
 * (contrast about 12:1), and a spirit-teal key cap behind the X.
 */
export const PRESS_X_HINT = {
  text: 'Press X',
  fill: SYSTEM_COLORS.glow,
  ink: VOID_BLACK,
  outline: VOID_BLACK,
  keyShade: SYSTEM_COLORS.shade,
  /** Map pixels; 14 screen px at the 2× zoom, like the name tags. */
  fontSizePx: 7,
  paddingX: 3,
  paddingY: 1,
  /** Gap between the hint's bottom edge and the object's top edge. */
  gapPx: 3,
} as const;

/**
 * Top-left of a hint `width` × `height` Map pixels centered above an object, kept inside
 * the Map: it moves below the object when there is no room above.
 */
export function hintPlacement(
  o: MapObject,
  width: number,
  height: number,
  tileSize: number,
  mapPixelWidth: number,
): { x: number; y: number } {
  const left = o.col * tileSize;
  const top = o.row * tileSize;
  const centerX = left + (o.w * tileSize) / 2;
  let x = Math.round(centerX - width / 2);
  x = Math.max(0, Math.min(x, mapPixelWidth - width));
  let y = top - PRESS_X_HINT.gapPx - height;
  if (y < 0) y = top + o.h * tileSize + PRESS_X_HINT.gapPx;
  return { x, y };
}
