import { hexToRgb, type Rgb } from './palette';

/** Minimum contrast for body text (WCAG 2.1 AA, Req 31.7). */
export const BODY_TEXT_MIN_CONTRAST = 4.5;
/** Minimum contrast for headings of 24 px or larger, and for focus indicators. */
export const LARGE_TEXT_MIN_CONTRAST = 3;

type ColorInput = string | Rgb;

function channels(color: ColorInput): Rgb {
  return typeof color === 'string' ? hexToRgb(color) : color;
}

/** WCAG 2.x relative luminance (0 to 1) of a `#rrggbb` color or an `[r, g, b]` triple. */
export function relativeLuminance(color: ColorInput): number {
  const [r, g, b] = channels(color).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * WCAG 2.x contrast ratio (1 to 21) between two opaque colors; symmetric in its arguments.
 */
export function contrastRatio(foreground: ColorInput, background: ColorInput): number {
  const a = relativeLuminance(foreground);
  const b = relativeLuminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
