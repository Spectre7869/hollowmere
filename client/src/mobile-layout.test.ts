import { describe, expect, it } from 'vitest';
import styles from './styles.css?raw';

/** The body of the first `@media` block whose query starts with `query`. */
function mediaBlock(query: string): string {
  const start = styles.indexOf(`@media ${query}`);
  if (start < 0) return '';
  let depth = 0;
  for (let i = styles.indexOf('{', start); i < styles.length; i++) {
    if (styles[i] === '{') depth++;
    else if (styles[i] === '}' && --depth === 0) return styles.slice(start, i + 1);
  }
  return '';
}

describe('narrow toolbar (Req 57.7, 57.8)', () => {
  const block = mediaBlock('(max-width: 767px)');

  it('applies below 768 px and to phones in landscape', () => {
    expect(block).toContain('(orientation: landscape) and (max-height: 500px)');
  });

  it('keeps one row of icon buttons that shrink to no less than 28 px', () => {
    expect(block).toMatch(/flex-wrap: nowrap/);
    expect(block).toMatch(/flex: 0 1 44px/);
    expect(block).toMatch(/min-width: 28px/);
    expect(block).toMatch(/min-height: 44px/);
  });

  it('hides the visible names (aria-label keeps them)', () => {
    expect(block).toMatch(/\.media-controls__state \{[^}]*clip-path: inset\(50%\)/);
  });

  it('opens the reaction tray above the bar, centered', () => {
    expect(block).toMatch(/\.reaction-picker \{\s*position: static;/);
    expect(block).toMatch(/\.reaction-picker__menu \{[^}]*bottom: calc\(100% \+ 8px\)/);
  });

  it('never lets basic mode wrap the toolbar again', () => {
    expect(styles).not.toMatch(/\.media-controls \{[^}]*flex-wrap: wrap/);
  });
});

describe('landscape panels (Req 57.10)', () => {
  const block = mediaBlock('(orientation: landscape) and (max-height: 500px) {');

  it('keeps side panels under half the width, leaving the Avatar strip', () => {
    const widths = block.match(/width: min\(380px, calc\(50% - 56px\)\)/g) ?? [];
    expect(widths.length).toBeGreaterThanOrEqual(2);
  });

  it('keeps the left panels above the Joystick corner', () => {
    expect(block).toMatch(/\.people-panel,[^{]*\.members-panel \{[^}]*bottom: 136px/);
    expect(block).toMatch(/\.joystick \{\s*bottom: 8px;/);
  });
});
