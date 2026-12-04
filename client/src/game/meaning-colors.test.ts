import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  CANDLE_AMBER,
  CANDLE_ORANGE,
  EMBER_RED,
  FLAME_YELLOW,
  GHOST_GLOW,
  GHOSTLY_CYAN,
  SPIRIT_TEAL,
} from '@hollowmere/shared';
import {
  ACTIVE_COLORS,
  ENVIRONMENT_LIGHT,
  LOCAL_AVATAR_HIGHLIGHT,
  SYSTEM_COLORS,
} from './meaning-colors';

const SRC = fileURLToPath(new URL('..', import.meta.url));

/** The candle-orange and ghostly-cyan families, as identifiers, hex values, and palette ids. */
const FAMILIES = [
  { id: 'candle-orange', hex: CANDLE_ORANGE, constant: 'CANDLE_ORANGE' },
  { id: 'candle-amber', hex: CANDLE_AMBER, constant: 'CANDLE_AMBER' },
  { id: 'flame-yellow', hex: FLAME_YELLOW, constant: 'FLAME_YELLOW' },
  { id: 'ember-red', hex: EMBER_RED, constant: 'EMBER_RED' },
  { id: 'ghostly-cyan', hex: GHOSTLY_CYAN, constant: 'GHOSTLY_CYAN' },
  { id: 'ghost-glow', hex: GHOST_GLOW, constant: 'GHOST_GLOW' },
  { id: 'spirit-teal', hex: SPIRIT_TEAL, constant: 'SPIRIT_TEAL' },
];

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) sourceFiles(path, out);
    else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) out.push(path);
  }
  return out;
}

describe('meaning colors', () => {
  it('maps each family to its palette values', () => {
    expect(ACTIVE_COLORS.flame).toBe(CANDLE_ORANGE);
    expect(LOCAL_AVATAR_HIGHLIGHT.color).toBe(CANDLE_ORANGE);
    expect(SYSTEM_COLORS.glow).toBe(GHOSTLY_CYAN);
    expect(ENVIRONMENT_LIGHT.halo).toBe(CANDLE_AMBER);
  });

  it('hard-codes no candle-orange or ghostly-cyan color in client TypeScript outside the central module', () => {
    const found: string[] = [];
    for (const file of sourceFiles(SRC)) {
      const rel = relative(SRC, file).split(sep).join('/');
      if (rel === 'game/meaning-colors.ts') continue;
      const text = readFileSync(file, 'utf8');
      for (const f of FAMILIES) {
        const patterns = [
          new RegExp(`\\b${f.constant}\\b`),
          new RegExp(f.hex, 'i'),
          new RegExp(`['"]${f.id}['"]`),
        ];
        if (patterns.some((p) => p.test(text))) found.push(`${rel}: ${f.id}`);
      }
    }
    expect(found).toEqual([]);
  });

  /**
   * CSS cannot import the module, so the stylesheet's uses are limited to the known rules:
   * the Active_Speaker frame glow (candle orange), environment scenery in the lantern
   * loader (candle colors), and system or interactive state in cyan (the whiteboard syncing
   * notice and the "on" state of the settings switch and of the Lights On icon button).
   */
  it('uses the meaning color variables in styles.css only in the allowed rules', () => {
    const allowed = [
      /^\.lantern__/,
      /^\.portrait-frame--speaking$/,
      /^\.whiteboard-panel__syncing$/,
      /^\.settings-switch__button\[aria-checked='true'\]$/,
      /^\.lights-on-icon\[aria-pressed='true'\]$/,
    ];
    const lines = readFileSync(join(SRC, 'styles.css'), 'utf8').split(/\r?\n/);
    const uses =
      /--hm-(candle-orange|candle-amber|flame-yellow|ember-red|ghostly-cyan|ghost-glow|spirit-teal)/;
    const bad: string[] = [];
    let selector = '';
    for (const [i, line] of lines.entries()) {
      const open = /^([^\s/*@}][^{]*)\{\s*$/.exec(line);
      if (open !== null) selector = (open[1] ?? '').trim();
      if (uses.test(line) && !allowed.some((a) => a.test(selector))) {
        bad.push(`line ${i + 1} in ${selector}`);
      }
    }
    expect(bad).toEqual([]);
  });
});
