import type { AssetLoader } from './asset-loader';

/**
 * Fonts bundled with the repository. Font files live in `client/public/fonts/` and are served
 * at `<base>fonts/`; they are never fetched from a third-party origin (Req 29.10).
 *
 * Pirata One (gothic headings) and Lora (body text), both SIL OFL 1.1, Latin subset; see
 * client/public/fonts/LICENSES.md. styles.css declares the same faces with font-display: swap;
 * loading them here as well lets the app report a failure. Whenever a font fails to load, the
 * CSS stacks fall back to system serif fonts.
 */
export interface BundledFont {
  family: string;
  /** Path relative to `client/public/fonts/`, for example `lora-latin-400-normal.woff2`. */
  file: string;
  descriptors?: FontFaceDescriptors;
}

export const BUNDLED_FONTS: readonly BundledFont[] = [
  {
    family: 'Pirata One',
    file: 'pirata-one-latin-400-normal.woff2',
    descriptors: { weight: '400', style: 'normal', display: 'swap' },
  },
  {
    family: 'Lora',
    file: 'lora-latin-400-normal.woff2',
    descriptors: { weight: '400', style: 'normal', display: 'swap' },
  },
  {
    family: 'Lora',
    file: 'lora-latin-700-normal.woff2',
    descriptors: { weight: '700', style: 'normal', display: 'swap' },
  },
];

/** Loads every bundled font. Failures are reported and the system fallback stays in use. */
export async function loadBundledFonts(
  loader: AssetLoader,
  onError: (message: string) => void = (m) => console.warn(m),
): Promise<void> {
  await Promise.all(
    BUNDLED_FONTS.map(async (font) => {
      const result = await loader.loadFont(font.family, font.file, font.descriptors);
      if (!result.ok) onError(result.error.message);
    }),
  );
}
