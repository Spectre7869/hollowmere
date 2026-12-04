import { HOLLOWMERE_PALETTE } from '@hollowmere/shared';

/**
 * CSS custom properties for the Hollowmere_Palette, so stylesheets use palette colors only:
 * `--hm-{id}` is the hex color and `--hm-{id}-rgb` is `r g b` for alpha use, as in
 * `rgb(var(--hm-candle-amber-rgb) / 40%)`.
 */
export function paletteCssVariables(): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const entry of HOLLOWMERE_PALETTE) {
    vars[`--hm-${entry.id}`] = entry.hex;
    vars[`--hm-${entry.id}-rgb`] = entry.rgb.join(' ');
  }
  return vars;
}

/** Sets the palette variables on `target` (the document root in the app). */
export function applyPaletteVariables(target: { setProperty(name: string, value: string): void }) {
  for (const [name, value] of Object.entries(paletteCssVariables()))
    target.setProperty(name, value);
}
