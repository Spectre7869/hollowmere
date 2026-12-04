import { describe, expect, it } from 'vitest';
import indexHtml from '../index.html?raw';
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

describe('landscape panels (Req 57.10, 58.3)', () => {
  const block = mediaBlock('(orientation: landscape) and (max-height: 500px) {');

  it('keeps side panels under half the width, leaving the Avatar strip', () => {
    const widths = block.match(/width: min\(380px, calc\(50% - 56px\)\)/g) ?? [];
    expect(widths.length).toBeGreaterThanOrEqual(2);
  });

  it("ends the panels on the Joystick's side above the Joystick", () => {
    const rule =
      /:root:has\(\.joystick\[data-position='left'\]\) \.world-screen \.people-panel,[^{]*\{[^}]*\}/.exec(
        block,
      )?.[0] ?? '';
    expect(rule).toContain(
      ":root:has(.joystick[data-position='left']) .world-screen .members-panel",
    );
    expect(rule).toContain(":root:has(.joystick[data-position='right']) .world-screen .chat-panel");
    expect(rule).toContain(
      ":root:has(.joystick[data-position='right']) .world-screen .settings-panel",
    );
    // 64 px above the bottom edge plus the Joystick's size, plus a gap.
    expect(rule).toMatch(
      /bottom: calc\(72px \+ var\(--joystick-size\) \+ env\(safe-area-inset-bottom, 0px\)\)/,
    );
  });
});

describe('chrome height and safe area (Req 60.1)', () => {
  it('writes every viewport-height rule as a 100vh fallback, then 100dvh', () => {
    const lines = styles.split('\n');
    const vh = lines.flatMap((line, i) => (/\b100vh\b/.test(line) ? [i] : []));
    expect(vh.length).toBeGreaterThan(0);
    for (const i of vh) {
      expect(lines[i + 1], lines[i]).toBe(lines[i]!.replace('100vh', '100dvh'));
    }
    const dvh = lines.filter((line) => /\b100dvh\b/.test(line));
    expect(dvh).toHaveLength(vh.length);
  });

  it('lets the page run under the notches with viewport-fit=cover', () => {
    expect(indexHtml).toMatch(/<meta name="viewport" content="[^"]*viewport-fit=cover[^"]*"/);
  });

  it('adds the safe-area insets to the toolbar, the top stack, and the Joystick', () => {
    const rule = (selector: string) =>
      new RegExp(`${selector.replace(/[.[\]'=]/g, '\\$&')} \\{[^}]*\\}`).exec(styles)?.[0] ?? '';
    expect(rule('.media-controls')).toMatch(
      /bottom: calc\(16px \+ env\(safe-area-inset-bottom, 0px\)\)/,
    );
    expect(rule('.world-top')).toMatch(/top: calc\(8px \+ env\(safe-area-inset-top, 0px\)\)/);
    expect(rule('.joystick')).toMatch(/env\(safe-area-inset-bottom, 0px\)/);
    expect(rule(".joystick[data-position='left']")).toMatch(/env\(safe-area-inset-left, 0px\)/);
    expect(rule(".joystick[data-position='right']")).toMatch(/env\(safe-area-inset-right, 0px\)/);
    const narrow = mediaBlock('(max-width: 767px)');
    expect(narrow).toMatch(/left: calc\([^;]*env\(safe-area-inset-left, 0px\)\)/);
    expect(narrow).toMatch(/right: calc\(8px \+ env\(safe-area-inset-right, 0px\)\)/);
  });
});

describe('game feel on touch (Req 60.2)', () => {
  const rule = (head: string) => {
    const at = styles.indexOf(`${head} {`);
    return at < 0 ? '' : styles.slice(at, styles.indexOf('}', at) + 1);
  };

  it('turns off selection, callouts, tap flashes, and double-tap zoom on the body and World', () => {
    const block = rule('body,\n.world-screen');
    for (const decl of [
      'user-select: none',
      '-webkit-user-select: none',
      '-webkit-touch-callout: none',
      '-webkit-tap-highlight-color: transparent',
      'touch-action: manipulation',
    ]) {
      expect(block).toContain(decl);
    }
  });

  it('gives every gesture on the canvas to the World', () => {
    expect(rule('.game-canvas')).toContain('touch-action: none');
    expect(rule('.game-canvas canvas')).toContain('touch-action: none');
  });

  it('keeps text inputs and chat message text selectable', () => {
    const block = rule("input,\ntextarea,\n[contenteditable='true'],\n.chat-message__body");
    expect(block).toContain('user-select: text');
    expect(block).toContain('-webkit-user-select: text');
  });
});

describe('touch toolbar buttons (Req 60.5)', () => {
  it('are at least 44x44 on touch-only devices', () => {
    expect(styles).toMatch(
      /html\[data-touch-only='true'\] \.media-controls \.media-controls__toggle \{[^}]*min-width: 44px;[^}]*min-height: 44px;/,
    );
  });
});

describe('no gap above the toolbar on touch-only devices (Req 60.8)', () => {
  it('puts the toolbar top at 8 px plus 44 px buttons above the safe area', () => {
    expect(styles).toMatch(
      /html\[data-touch-only='true'\] \{\s*--toolbar-top: calc\(52px \+ env\(safe-area-inset-bottom, 0px\)\);/,
    );
    expect(styles).toMatch(
      /html\[data-touch-only='true'\] \.media-controls \{\s*bottom: calc\(8px \+ env\(safe-area-inset-bottom, 0px\)\);/,
    );
  });

  it('ends every open panel at the toolbar top', () => {
    const at = styles.indexOf("html[data-touch-only='true'] .world-screen .chat-panel,");
    const rule = styles.slice(at, styles.indexOf('}', at) + 1);
    for (const panel of ['people-panel', 'members-panel', 'settings-panel']) {
      expect(rule).toContain(`html[data-touch-only='true'] .world-screen .${panel}`);
    }
    expect(rule).toMatch(/bottom: var\(--toolbar-top\);/);
    // The Menu sheet sits directly on the toolbar.
    expect(/\.menu-sheet \{[^}]*\}/.exec(styles)?.[0]).toMatch(/bottom: 100%;/);
  });
});

describe('Space name box and candy chip (Req 60.9)', () => {
  it('starts the toolbar to the right of the Space name box on laptops', () => {
    const toolbar = /\.media-controls \{[^}]*\}/.exec(styles)?.[0] ?? '';
    expect(toolbar).toMatch(/left: calc\(var\(--space-box-right, 0px\) \+ 8px/);
    expect(toolbar).toMatch(/pointer-events: none/);
    expect(styles).toMatch(/\.media-controls > \* \{\s*pointer-events: auto;/);
    expect(mediaBlock('(max-width: 767px)')).toMatch(/left: calc\(var\(--space-box-right, 0px\)/);
  });

  it('shows only the chip at the top-left on touch-only devices, above the top stack', () => {
    const at = (head: string) => {
      const i = styles.indexOf(`${head} {`);
      return i < 0 ? '' : styles.slice(i, styles.indexOf('}', i) + 1);
    };
    const box = at("html[data-touch-only='true'] .world-space-name");
    expect(box).toMatch(/top: calc\(8px \+ env\(safe-area-inset-top, 0px\)\)/);
    expect(box).toMatch(/bottom: auto/);
    expect(box).toMatch(/display: flex/);
    expect(at("html[data-touch-only='true'] .world-space-name__text")).toMatch(/display: none/);
    expect(at("html[data-touch-only='true'] .world-top")).toMatch(
      /top: calc\(44px \+ env\(safe-area-inset-top, 0px\)\)/,
    );
    // Shown in basic mode too: this rule comes after the basic-mode rule that hid the box.
    expect(styles.lastIndexOf("html[data-touch-only='true'] .world-space-name {")).toBeGreaterThan(
      styles.indexOf("html[data-mode='basic'] .world-space-name {"),
    );
  });
});
