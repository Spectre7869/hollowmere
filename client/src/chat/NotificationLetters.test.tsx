import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { AppNotification } from '@hollowmere/shared';
import {
  KNOCK_LETTER_LABEL,
  TREAT_LABEL,
  TRICK_LABEL,
  maxLetters,
  NotificationLettersView,
  RING_DISMISS_LABEL,
  RING_GO_LABEL,
  TOUCH_MAX_LETTERS,
} from './NotificationLetters';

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

describe('letter limit on touch-only devices (Req 58.5)', () => {
  const letters: AppNotification[] = ['a', 'b', 'c'].map((id) => ({
    id,
    kind: 'generic',
    text: `Letter ${id}`,
    createdAt: 0,
    shownAt: 0,
  }));

  it('draws at most 2 letters on touch-only devices and 3 elsewhere', () => {
    expect(TOUCH_MAX_LETTERS).toBe(2);
    expect(maxLetters(true)).toBe(2);
    expect(maxLetters(false)).toBe(3);
    const touch = renderToStaticMarkup(
      <NotificationLettersView visible={letters} onActivate={noop} onDismiss={noop} max={2} />,
    );
    expect(touch).toContain('Letter a');
    expect(touch).toContain('Letter b');
    expect(touch).not.toContain('Letter c');
    expect(render(letters).match(/notice-letter__item/g)).toHaveLength(3);
  });
});

describe('Knock letter (Req 58.10)', () => {
  it('shows the offer with one Knock seal and a dismiss control', () => {
    const html = render([
      {
        id: 'knock-offer:1',
        kind: 'knock',
        text: 'Bo is in The Library. Knock?',
        action: { type: 'knock', areaId: 'The Library' },
        createdAt: 0,
        shownAt: 0,
      },
    ]);
    expect(html).toContain('<span>Bo is in The Library. Knock?</span>');
    expect(html.match(/class="wax-seal-button"/g)).toHaveLength(1);
    expect(html).toContain(`data-action="knock">${KNOCK_LETTER_LABEL}</button>`);
    expect(html).toContain(`data-action="dismiss">${RING_DISMISS_LABEL}</button>`);
  });
});

describe('Knock letter inside the room (Req 59.6)', () => {
  it('shows the knock with Treat and Trick buttons', () => {
    const html = render([
      {
        id: 'knock-heard:1',
        kind: 'trickortreat',
        text: 'Bo is knocking on The Library',
        action: { type: 'trickortreat', to: 'bo' },
        lifetimeMs: 15_000,
        createdAt: 0,
        shownAt: 0,
      },
    ]);
    expect(html).toContain('<span>Bo is knocking on The Library</span>');
    expect(html).toContain(`data-action="treat">${TREAT_LABEL}</button>`);
    expect(html).toContain(`data-action="trick">${TRICK_LABEL}</button>`);
    expect(html.match(/<button/g)).toHaveLength(2);
  });
});
