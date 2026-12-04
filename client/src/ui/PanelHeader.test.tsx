import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import styles from '../styles.css?raw';
import { HauntedPanel } from './HauntedPanel';
import { DevicesPanel } from './MediaControls';
import { CLOSE_GLYPH, PanelHeader } from './PanelHeader';
import { PhoneMenuSheetView } from './PhoneMenu';
import { PostcardPanelView } from './Postcard';
import { SettingsPanel } from './SettingsPanel';
import { SettingsStore } from '../settings';
import { MENU_TILES } from './phone-menu-state';

const closeButton = (title: string) =>
  `aria-label="Close ${title}" title="Close ${title}">${CLOSE_GLYPH}</button>`;

describe('panel header (Req 60.4)', () => {
  it('puts the title and a "✕" close button in one row', () => {
    const html = renderToStaticMarkup(
      <PanelHeader title="People" titleId="t" onClose={() => {}} />,
    );
    expect(html).toMatch(
      /^<div class="panel-header"><h1 id="t" class="haunted-panel__title">People<\/h1>/,
    );
    expect(html).toContain(closeButton('People'));
  });

  it('is 44x44 and sticks to the top of a scrolling panel', () => {
    const header = /\.panel-header \{[^}]*\}/.exec(styles)?.[0] ?? '';
    expect(header).toMatch(/position: sticky/);
    expect(header).toMatch(/top: 0/);
    const close = /\.panel-header__close \{[^}]*\}/.exec(styles)?.[0] ?? '';
    expect(close).toMatch(/width: 44px/);
    expect(close).toMatch(/height: 44px/);
  });

  it('keeps the plain title when a panel has no close action', () => {
    const html = renderToStaticMarkup(
      <HauntedPanel title="Summoning" titleId="s">
        <p>x</p>
      </HauntedPanel>,
    );
    expect(html).not.toContain('panel-header');
  });

  it('heads the Settings, Devices, Postcard, and Menu panels', () => {
    const noop = () => {};
    expect(
      renderToStaticMarkup(<SettingsPanel onClose={noop} store={new SettingsStore()} />),
    ).toContain(closeButton('Settings'));
    expect(
      renderToStaticMarkup(
        <DevicesPanel id="d" onClose={noop}>
          <p>lists</p>
        </DevicesPanel>,
      ),
    ).toContain(closeButton('Devices'));
    const postcard = renderToStaticMarkup(
      <PostcardPanelView url="blob:x" canShare={false} onShare={noop} onClose={noop} />,
    );
    expect(postcard).toContain(closeButton('Ghost Postcard'));
    expect(postcard).not.toContain('>Close</button>');
    expect(
      renderToStaticMarkup(<PhoneMenuSheetView tiles={MENU_TILES} onPick={noop} onClose={noop} />),
    ).toContain(closeButton('Menu'));
  });
});
