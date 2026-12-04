import {
  BODY_TEXT_MIN_CONTRAST,
  HOLLOWMERE_PALETTE,
  LARGE_TEXT_MIN_CONTRAST,
  contrastRatio,
} from '@hollowmere/shared';
import { describe, expect, it } from 'vitest';
import styles from '../styles.css?raw';
import { paletteCssVariables } from './palette-vars';

const hex = (id: string): string => {
  const entry = HOLLOWMERE_PALETTE.find((e) => e.id === id);
  if (!entry) throw new Error(`No palette color ${id}`);
  return entry.hex;
};

describe('arrival UI styles', () => {
  it('use palette variables only, never raw color literals', () => {
    const vars = paletteCssVariables();
    const used = [...styles.matchAll(/var\((--hm-[a-z-]+)\)/g)].map((m) => m[1]!);
    expect(used.length).toBeGreaterThan(0);
    for (const name of used) expect(vars, name).toHaveProperty(name);
    // Strip comments, then look for hex, rgb(), or hsl() literals that bypass the palette.
    const code = styles.replace(/\/\*[\s\S]*?\*\//g, '');
    expect(code).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(code).not.toMatch(/(?:rgb|hsl)a?\(\s*\d/i);
  });

  it('keep every text/background pair at 4.5:1 or more', () => {
    const pairs: [text: string, background: string][] = [
      ['void-black', 'parchment'], // panel body text
      ['rot-wood-dark', 'parchment'], // panel headings
      ['blood-red', 'parchment'], // form errors
      ['void-black', 'bone-white'], // text field
      ['bone-white', 'wax-red'], // wax-seal label
      ['void-black', 'stone-grey'], // disabled seal label
      ['void-black', 'bone'], // secondary button label
      ['bone', 'midnight-deep'], // loader text
      ['bone', 'midnight-blue'], // loader text over the glow center
      ['void-black', 'ghost-glow'], // Whiteboard not-syncing indicator
      ['void-black', 'parchment-shadow'], // pressed Whiteboard tool button
    ];
    for (const [text, bg] of pairs) {
      expect(contrastRatio(hex(text), hex(bg)), `${text} on ${bg}`).toBeGreaterThanOrEqual(
        BODY_TEXT_MIN_CONTRAST,
      );
    }
  });

  it('keep body text at 14 px or larger', () => {
    const sizes = [...styles.matchAll(/font-size:\s*(\d+)px/g)].map((m) => Number(m[1]));
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(14);
  });

  it('keeps large headings at 24 px or larger and at 3:1 or more', () => {
    const block = /\.haunted-panel__title\s*\{([^}]*)\}/.exec(styles)?.[1] ?? '';
    expect(Number(/font-size:\s*(\d+)px/.exec(block)?.[1])).toBeGreaterThanOrEqual(24);
    expect(contrastRatio(hex('rot-wood-dark'), hex('parchment'))).toBeGreaterThanOrEqual(
      LARGE_TEXT_MIN_CONTRAST,
    );
  });

  it('declares the bundled fonts from this origin with font-display swap and fallbacks', () => {
    const faces = [...styles.matchAll(/@font-face\s*\{([^}]*)\}/g)].map((m) => m[1]!);
    expect(faces.length).toBeGreaterThanOrEqual(2);
    for (const face of faces) {
      expect(face).toMatch(/font-display:\s*swap/);
      expect(face).toMatch(/url\('\/fonts\/[a-z0-9-]+\.woff2'\)/);
    }
    expect(styles).toMatch(/--font-display:\s*'Pirata One',[^;]*\bserif;/);
    expect(styles).toMatch(/--font-body:\s*'Lora',[^;]*\bserif;/);
    expect(styles).not.toMatch(/https?:\/\//);
  });
});

describe('focus indicator (Req 31.3, 31.4)', () => {
  const rule = /(?:^|\n):focus-visible\s*\{([^}]*)\}/.exec(styles)?.[1] ?? '';

  it('has a global ring of at least 2 px', () => {
    expect(Number(/outline:\s*(\d+)px solid/.exec(rule)?.[1])).toBeGreaterThanOrEqual(2);
    expect(rule).toMatch(/box-shadow:\s*0 0 0 \d+px var\(--hm-bone-white\)/);
  });

  it('reads at 3:1 against both parchment and dark backgrounds', () => {
    const ring = /outline:\s*\d+px solid var\(--hm-([a-z-]+)\)/.exec(rule)?.[1] ?? '';
    const halo = /var\(--hm-([a-z-]+)\)/.exec(/box-shadow:[^;]*/.exec(rule)?.[0] ?? '')?.[1] ?? '';
    // Ring against the light panel, halo against the dark world and loader backgrounds.
    expect(contrastRatio(hex(ring), hex('parchment'))).toBeGreaterThanOrEqual(3);
    for (const dark of ['void-black', 'midnight-deep', 'midnight-blue', 'charcoal'])
      expect(contrastRatio(hex(halo), hex(dark)), dark).toBeGreaterThanOrEqual(3);
  });

  it('is not overridden by a weaker per-component outline', () => {
    const code = styles.replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of code.matchAll(/:focus-visible[^{]*\{([^}]*)\}/g)) {
      const outline = /outline:\s*(\d+)px solid var\(--hm-([a-z-]+)\)/.exec(m[1]!);
      if (outline === null) continue;
      expect(Number(outline[1])).toBeGreaterThanOrEqual(2);
      expect(contrastRatio(hex(outline[2]!), hex('parchment'))).toBeGreaterThanOrEqual(3);
    }
  });
});
