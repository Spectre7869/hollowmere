import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  LINK_BLOCKED_MESSAGE,
  LINK_FRAME_SANDBOX,
  LINK_NEW_TAB_LABEL,
  LINK_UNAVAILABLE_MESSAGE,
  LinkPanel,
  LinkPanelView,
} from './LinkPanel';
import type { LinkPanelState } from './link-panel-state';

const URL_OK = 'https://example.com/docs?a=1&b=2';
const ESCAPED = 'https://example.com/docs?a=1&amp;b=2';

const view = (state: LinkPanelState): string =>
  renderToStaticMarkup(<LinkPanelView objectId="shelf-1" state={state} onClose={() => {}} />);

const count = (html: string, needle: string): number => html.split(needle).length - 1;

describe('LinkPanelView (Req 24.1–24.5)', () => {
  it('frames the page in a sandbox with the URL header and the new-tab seal', () => {
    const html = view({ kind: 'loading', url: URL_OK, openedAt: 0 });
    expect(html).toContain(`<p class="link-panel__url" title="${ESCAPED}">${ESCAPED}</p>`);
    expect(html).toContain(`src="${ESCAPED}"`);
    expect(html).toContain(`sandbox="${LINK_FRAME_SANDBOX}"`);
    expect(LINK_FRAME_SANDBOX.split(' ').sort()).toEqual([
      'allow-forms',
      'allow-popups',
      'allow-same-origin',
      'allow-scripts',
    ]);
    expect(html).toContain('referrerPolicy="no-referrer"');
    // No permissions are delegated to the frame (camera, microphone, ...).
    expect(html).not.toMatch(/<iframe[^>]*\sallow=/);
    expect(html).toContain(
      `<a class="wax-seal-button" href="${ESCAPED}" target="_blank" rel="noopener noreferrer">`,
    );
    expect(html).toContain(LINK_NEW_TAB_LABEL);
    expect(html).toContain('role="status"');
  });

  it('has exactly one wax seal (the new-tab action) and a secondary Close button', () => {
    const html = view({ kind: 'loaded', url: URL_OK });
    expect(count(html, 'class="wax-seal-button"')).toBe(1);
    expect(html).toContain('<button type="button" class="haunted-button">Close</button>');
    expect(html).toContain('<iframe');
    expect(html).not.toContain('role="status"');
  });

  it('replaces the frame with "cannot be shown" and keeps the new-tab action', () => {
    for (const reason of ['refused', 'error', 'timeout', 'same-origin'] as const) {
      const html = view({ kind: 'blocked', url: URL_OK, reason });
      expect(html, reason).not.toContain('<iframe');
      expect(html).toContain(LINK_BLOCKED_MESSAGE);
      expect(html).toContain(`href="${ESCAPED}" target="_blank"`);
      expect(html).toContain(ESCAPED);
    }
  });

  it('shows the unavailable message with no frame, URL, or new-tab action', () => {
    const html = view({ kind: 'unavailable' });
    expect(html).toContain(LINK_UNAVAILABLE_MESSAGE);
    expect(html).not.toContain('<iframe');
    expect(html).not.toContain('<a ');
    expect(html).not.toContain('wax-seal');
    expect(html).not.toContain('link-panel__url');
    expect(html).toContain('>Close</button>');
  });
});

describe('LinkPanel', () => {
  it('opens in the loading state for a valid bookshelf URL', () => {
    const html = renderToStaticMarkup(
      <LinkPanel
        objectId="shelf-1"
        url={URL_OK}
        onClose={() => {}}
        now={() => 0}
        appOrigin="https://hollowmere.example"
      />,
    );
    expect(html).toContain('<iframe');
    expect(html).toContain('role="status"');
  });

  it('opens unavailable when the url property is missing or not https', () => {
    for (const url of [undefined, 'http://example.com']) {
      const html = renderToStaticMarkup(
        <LinkPanel
          objectId="shelf-1"
          url={url}
          onClose={() => {}}
          now={() => 0}
          appOrigin={null}
        />,
      );
      expect(html).toContain(LINK_UNAVAILABLE_MESSAGE);
      expect(html).not.toContain('<iframe');
    }
  });
});
