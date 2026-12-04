import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createEventBus, type ClientEvents } from '../bus';
import {
  POSTCARD_BUTTON_LABEL,
  POSTCARD_ICON,
  PostcardButton,
  PostcardPanelView,
} from './Postcard';
import { MENU_TILES } from './phone-menu-state';

describe('Ghost Postcard chrome (Req 59.5)', () => {
  it('puts a named camera button in the toolbar', () => {
    const html = renderToStaticMarkup(
      <PostcardButton bus={createEventBus<ClientEvents>()} name="Ada" />,
    );
    expect(html).toContain(`aria-label="${POSTCARD_BUTTON_LABEL}"`);
    expect(html).toContain('media-controls__toggle');
    expect(html).toContain('aria-haspopup="dialog"');
  });

  it('offers Download, and Share only when the browser can share', () => {
    const view = (canShare: boolean) =>
      renderToStaticMarkup(
        <PostcardPanelView
          url="blob:x"
          canShare={canShare}
          onShare={() => {}}
          onClose={() => {}}
        />,
      );
    const plain = view(false);
    expect(plain).toContain('role="dialog"');
    expect(plain).toContain('src="blob:x"');
    expect(plain).toMatch(
      /<a class="haunted-button" href="blob:x" download="hollowmere-postcard.png">Download<\/a>/,
    );
    expect(plain).not.toContain('>Share<');
    expect(view(true)).toContain('>Share</button>');
  });
});

describe('postcard icon (Req 60.10)', () => {
  it('uses the Ghost reaction icon, never the camera icon', () => {
    expect(POSTCARD_ICON).toBe('icons/reactions/ghost.png');
    expect(POSTCARD_ICON).not.toMatch(/camera/);
    expect(MENU_TILES.find((t) => t.item === 'postcard')?.icon).toBe(POSTCARD_ICON);
  });
});
