import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import styles from '../styles.css?raw';
import { PRIVATE_AREA_LINE } from './area-banner-state';
import { AreaBannerView } from './AreaBanner';

describe('AreaBannerView (Req 58.8)', () => {
  it('shows the Area name, and the private line only for a Private_Area', () => {
    const lobby = renderToStaticMarkup(
      <AreaBannerView banner={{ name: 'Lobby', isPrivate: false, shownAt: 0, until: 3000 }} />,
    );
    expect(lobby).toContain('<span class="area-banner__name">Lobby</span>');
    expect(lobby).not.toContain(PRIVATE_AREA_LINE);
    expect(lobby).toContain('role="status"');
    const library = renderToStaticMarkup(
      <AreaBannerView banner={{ name: 'The Library', isPrivate: true, shownAt: 0, until: 3000 }} />,
    );
    expect(library).toContain(PRIVATE_AREA_LINE);
  });

  it('renders nothing without a banner', () => {
    expect(renderToStaticMarkup(<AreaBannerView banner={null} />)).toBe('');
  });

  it('takes no clicks and has no animation in Lights_On_Mode', () => {
    const rule = /\.area-banner \{[^}]*\}/.exec(styles)?.[0] ?? '';
    expect(rule).toMatch(/pointer-events: none/);
    expect(rule).toMatch(/background: var\(--hm-parchment\)/);
    expect(styles).toMatch(/html\[data-lights-on='true'\] \.area-banner \{\s*animation: none;/);
  });
});
