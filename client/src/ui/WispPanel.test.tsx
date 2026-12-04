import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import styles from '../styles.css?raw';
import { WispPanelView } from './WispPanel';
import { TOUR_END, wispOptions } from './wisp-dialogue';

const noop = () => undefined;

describe('WispPanelView (Req 63.3, 63.4)', () => {
  it("shows Wisp's line, large option buttons, and a close button", () => {
    const html = renderToStaticMarkup(
      <WispPanelView
        view={{ screen: 'menu', line: 'Welcome back, Ada! How can I help?' }}
        options={wispOptions(true)}
        onOption={noop}
        onTour={noop}
        onClose={noop}
      />,
    );
    expect(html).toContain('role="dialog"');
    expect(html).toContain('Welcome back, Ada! How can I help?');
    expect(html).toContain('aria-label="Close Wisp"');
    expect(html.match(/class="haunted-button wisp-option"/g)).toHaveLength(6);
    expect(html).toContain('>Restart the tutorial</button>');
  });

  it('pages the tour with Back and Next, and Done with the goodbye line on the last page', () => {
    const first = renderToStaticMarkup(
      <WispPanelView
        view={{ screen: 'tour', page: 0 }}
        options={[]}
        onOption={noop}
        onTour={noop}
        onClose={noop}
      />,
    );
    expect(first).toContain('Page 1 of 4');
    expect(first).toContain('>Next</button>');
    expect(first).not.toContain(TOUR_END);
    const last = renderToStaticMarkup(
      <WispPanelView
        view={{ screen: 'tour', page: 3 }}
        options={[]}
        onOption={noop}
        onTour={noop}
        onClose={noop}
      />,
    );
    expect(last).toContain('Page 4 of 4');
    expect(last).toContain(TOUR_END.replace("'", '&#x27;'));
    expect(last).toContain('>Done</button>');
  });

  it('makes every option at least 44 px tall', () => {
    const rule = /\.wisp-option \{[^}]*\}/.exec(styles)?.[0] ?? '';
    expect(rule).toMatch(/min-height: 44px/);
  });
});
