import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import styles from '../styles.css?raw';
import { PhoneMenu, PhoneMenuSheetView } from './PhoneMenu';
import { MENU_TILES } from './phone-menu-state';

describe('PhoneMenu (Req 60.3)', () => {
  it('shows a Menu button on touch-only devices and nothing on laptops', () => {
    const html = renderToStaticMarkup(<PhoneMenu touchOnly />);
    expect(html).toContain('aria-label="Menu"');
    expect(html).toContain('aria-expanded="false"');
    expect(renderToStaticMarkup(<PhoneMenu touchOnly={false} />)).toBe('');
  });

  it('draws one large tile per control', () => {
    const html = renderToStaticMarkup(
      <PhoneMenuSheetView tiles={MENU_TILES.slice(0, 3)} onPick={() => {}} onClose={() => {}} />,
    );
    expect(html).toContain('class="menu-sheet"');
    expect(html.match(/class="haunted-button menu-sheet__tile"/g)).toHaveLength(3);
    expect(html).toContain('data-tile="people"');
    expect(html).toContain('<span>Devices</span>');
  });

  it('hides the moved controls on touch-only devices only, and keeps a Status menu', () => {
    expect(styles).toMatch(
      /html\[data-touch-only='true'\] \.media-controls \[data-menu-item\] \{\s*display: none;/,
    );
    expect(styles).toMatch(
      /html\[data-touch-only='true'\] \.media-controls \.status-selector:not\(:has\(\.status-selector__menu\)\) \{\s*display: none;/,
    );
    const tile = /\.menu-sheet__tile \{[^}]*\}/.exec(styles)?.[0] ?? '';
    expect(tile).toMatch(/min-height: 80px/);
  });
});
