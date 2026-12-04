/**
 * Name tags and status dots attached to Avatars (Req 12.1–12.7). Pure: text, colors, and
 * layout in Map pixels, so the World scene only draws what this module returns.
 *
 * - The name tag shows every character of names up to 32 characters, centered above
 *   the Avatar (Req 12.1). A User who has not saved a name yet is shown as "Guest".
 * - The status dot is centered under the Avatar in one palette color per Status, with a
 *   bone ring for Do Not Disturb (Req 12.4). Its image is the generated status icon.
 * - Both are placed from the Avatar's drawn position every frame, so they keep the same
 *   offset while it moves (Req 12.3).
 */
import {
  BONE,
  BRUISED_PURPLE,
  MIDNIGHT_BLUE,
  MOSS_GREEN,
  TILE_SIZE,
  VOID_BLACK,
  type Status,
} from '@hollowmere/shared';

/** Longest name the tag shows in full (Req 3.6, 12.1). */
export const NAME_TAG_MAX_CHARS = 32;
/** Shown for a User who has not saved a name. */
export const FALLBACK_NAME = 'Guest';

/** Name tag colors: void-black ink on a bone label (contrast well above 4.5:1). */
export const NAME_TAG_STYLE = {
  fill: BONE,
  text: VOID_BLACK,
  outline: VOID_BLACK,
  /** Font size in Map pixels; 14 screen px at the minimum 2× zoom (art-direction.md). */
  fontSizePx: 7,
  paddingX: 2,
  paddingY: 1,
  /** Gap between the tag's bottom edge and the Avatar's top edge. */
  gapPx: 1,
} as const;

/** Font stack for name tags: the bundled body font, then the CSS fallback (styles.css). */
export const NAME_TAG_FONT_FAMILY = "'Hollowmere Body', Georgia, 'Times New Roman', serif";

/** Status dot image size in Map pixels: the 32×32 icon at half size, 1:1 texels at 2×. */
export const STATUS_DOT_SIZE_PX = 16;

export interface StatusDotStyle {
  /** Dot fill color from the Hollowmere_Palette. */
  fill: string;
  /** Outline ring color, only for Do Not Disturb. */
  ring: string | null;
  /** Generated icon, relative to `assets/`. */
  icon: string;
}

export const STATUS_DOT_STYLES: Readonly<Record<Status, StatusDotStyle>> = {
  available: { fill: MOSS_GREEN, ring: null, icon: 'icons/status-available.png' },
  busy: { fill: BRUISED_PURPLE, ring: null, icon: 'icons/status-busy.png' },
  away: { fill: BONE, ring: null, icon: 'icons/status-away.png' },
  dnd: { fill: MIDNIGHT_BLUE, ring: BONE, icon: 'icons/status-dnd.png' },
};

/** Phaser texture key of a Status dot icon. */
export function statusDotTextureKey(status: Status): string {
  return `status-dot:${status}`;
}

/**
 * The text of a name tag: the trimmed name, "Guest" when empty, and at most 32
 * characters (code points, so a character outside the BMP is never split).
 */
export function nameTagText(name: string): string {
  const trimmed = name.trim();
  if (trimmed === '') return FALLBACK_NAME;
  const chars = Array.from(trimmed);
  return chars.length <= NAME_TAG_MAX_CHARS ? trimmed : chars.slice(0, NAME_TAG_MAX_CHARS).join('');
}

export interface LabelLayout {
  /** Top-left of the name tag box. */
  tag: { x: number; y: number; width: number; height: number };
  /** Center of the status dot. */
  dot: { x: number; y: number };
}

/**
 * Where the tag and dot go for an Avatar whose 32×32 frame has its top-left at
 * (`avatarX`, `avatarY`), given the measured text size. All values are whole pixels.
 */
export function labelLayout(
  avatarX: number,
  avatarY: number,
  textWidth: number,
  textHeight: number,
): LabelLayout {
  const { paddingX, paddingY, gapPx } = NAME_TAG_STYLE;
  const width = Math.ceil(textWidth) + paddingX * 2;
  const height = Math.ceil(textHeight) + paddingY * 2;
  const centerX = avatarX + TILE_SIZE / 2;
  return {
    tag: {
      x: Math.round(centerX - width / 2),
      y: Math.round(avatarY - gapPx - height),
      width,
      height,
    },
    // Centered under the feet; the icon's dot overlaps the bottom edge of the frame.
    dot: { x: Math.round(centerX), y: Math.round(avatarY + TILE_SIZE + 2) },
  };
}
