import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import styles from '../styles.css?raw';
import { MovablePortraitBar } from './MovablePortraitBar';
import { RESET_VIDEO_LABEL, VideoResetRow } from './SettingsPanel';
import { VideoPositionStore } from './video-position';

const storeAt = (x: number, y: number) =>
  new VideoPositionStore({ getItem: () => JSON.stringify({ x, y }), setItem: () => {} });

describe('MovablePortraitBar (Req 60.7)', () => {
  it('moves the bar by its saved offset, and not at all at the top center', () => {
    const moved = renderToStaticMarkup(
      <MovablePortraitBar store={storeAt(12, 40)}>
        <div className="portrait-bar" />
      </MovablePortraitBar>,
    );
    expect(moved).toContain('transform:translate(12px, 40px)');
    expect(moved).toContain('<div class="portrait-bar"></div>');
    const home = renderToStaticMarkup(
      <MovablePortraitBar store={storeAt(0, 0)}>
        <div className="portrait-bar" />
      </MovablePortraitBar>,
    );
    expect(home).toBe('<div class="portrait-mover"><div class="portrait-bar"></div></div>');
  });

  it('takes the finger drag itself', () => {
    const rule = /\.portrait-mover \{[^}]*\}/.exec(styles)?.[0] ?? '';
    expect(rule).toMatch(/touch-action: none/);
  });

  it('has a "Reset video position" button that returns it to the top center', () => {
    const store = storeAt(12, 40);
    expect(renderToStaticMarkup(<VideoResetRow store={store} />)).toContain(
      `>${RESET_VIDEO_LABEL}</button>`,
    );
    store.reset();
    expect(store.getSnapshot()).toEqual({ x: 0, y: 0 });
  });
});
