import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SHORTCUT_LIST } from './shortcuts';
import { SHORTCUTS_TITLE, ShortcutsCard } from './ShortcutsCard';

describe('ShortcutsCard (Req 61.3)', () => {
  it('lists every shortcut on a parchment card with a "✕" close button', () => {
    const html = renderToStaticMarkup(<ShortcutsCard onClose={() => {}} />);
    expect(html).toContain('role="dialog"');
    expect(html).toContain(SHORTCUTS_TITLE);
    expect(html).toContain(`aria-label="Close ${SHORTCUTS_TITLE}"`);
    expect(html.match(/<kbd>/g)).toHaveLength(SHORTCUT_LIST.length);
    for (const s of SHORTCUT_LIST) expect(html).toContain(s.does);
  });
});
