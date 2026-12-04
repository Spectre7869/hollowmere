import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { AppNotification } from '@hollowmere/shared';
import { NotificationLettersView, RING_DISMISS_LABEL, RING_GO_LABEL } from './NotificationLetters';

const noop = () => undefined;
const render = (visible: AppNotification[]) =>
  renderToStaticMarkup(
    <NotificationLettersView visible={visible} onActivate={noop} onDismiss={noop} onGo={noop} />,
  );

describe('NotificationLettersView Ring_Letter (Req 46.2)', () => {
  it('shows the invitation with one Go wax seal and a dismiss control', () => {
    const html = render([
      {
        id: 'ring:ada:0',
        kind: 'ring',
        text: 'Ada invites you to Lounge',
        action: { type: 'go', userId: 'ada' },
        lifetimeMs: 30_000,
        createdAt: 0,
        shownAt: 0,
      },
    ]);
    expect(html).toContain('<span>Ada invites you to Lounge</span>');
    expect(html.match(/class="wax-seal-button"/g)).toHaveLength(1);
    expect(html).toContain(`data-action="go">${RING_GO_LABEL}</button>`);
    expect(html).toContain(`data-action="dismiss">${RING_DISMISS_LABEL}</button>`);
  });

  it('draws generic letters as before and skips a letter of an unknown kind', () => {
    const html = render([
      { id: 'n1', kind: 'generic', text: 'Bo waved at you', createdAt: 0, shownAt: 0 },
      {
        id: 'd1',
        kind: 'desk' as AppNotification['kind'],
        text: 'Your desk was reassigned',
        createdAt: 0,
        shownAt: 0,
      },
    ]);
    expect(html).toContain('Bo waved at you');
    expect(html).not.toContain('Your desk was reassigned');
    expect(html).not.toContain('data-action="go"');
  });
});
