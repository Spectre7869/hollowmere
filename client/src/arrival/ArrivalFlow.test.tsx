import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { err } from '@hollowmere/shared';
import { offlineAvatarAssets } from '../avatar/test-catalog';
import { initialArrivalState, type ArrivalScreen, type ArrivalState } from './arrival-machine';
import {
  ArrivalLayout,
  ArrivalScreens,
  type ArrivalActions,
  type CustomizerDeps,
} from './ArrivalFlow';
import styles from '../styles.css?raw';
import { ARRIVAL_MESSAGES } from './ArrivalMessage';
import type { JoinedSession } from './join-api';

const actions: ArrivalActions = {
  retry() {},
  completeCustomizer() {},
  completeMirror() {},
};

const session: JoinedSession = {
  spaceId: 'space-1',
  spaceName: 'Hollowmere Office',
  role: 'guest',
  reused: false,
  user: { id: 'u1', displayName: 'Casper', avatarConfig: null },
};

const customizer: CustomizerDeps = {
  avatar: offlineAvatarAssets(),
  save: async () => err('profile', 'not in tests'),
};

const render = (screen: ArrivalScreen) => {
  const state: ArrivalState = { ...initialArrivalState, screen, session, displayName: 'Casper' };
  return renderToStaticMarkup(
    <ArrivalScreens
      state={state}
      actions={actions}
      customizer={customizer}
      world={() => <div data-screen="world" />}
    />,
  );
};

const primaryButtons = (html: string) => html.match(/class="wax-seal-button"/g)?.length ?? 0;

describe('ArrivalScreens', () => {
  it('renders the lantern loader with no buttons', () => {
    const html = render('loader');
    expect(html).toContain('data-screen="loader"');
    expect(html).toContain('class="lantern"');
    expect(primaryButtons(html)).toBe(0);
  });

  it.each(['not-found', 'access-denied', 'join-failed', 'load-failed'] as const)(
    'renders the %s message with one retry seal and no customizer',
    (screen) => {
      const html = render(screen);
      expect(html).toContain(`data-screen="${screen}"`);
      expect(html).toContain(ARRIVAL_MESSAGES[screen].title);
      expect(html).toContain('Try again');
      expect(html).not.toContain('data-screen="customizer"');
      expect(primaryButtons(html)).toBe(1);
    },
  );

  it('renders one primary button on the customizer and mirror screens', () => {
    const html = render('customizer');
    expect(html).toContain('data-screen="customizer"');
    expect(primaryButtons(html)).toBe(1);
    expect(html).toContain('Continue');
    expect(primaryButtons(render('mirror'))).toBe(1);
    expect(render('mirror')).toContain('Join');
  });

  it('keeps the loader up if the customizer has no Avatar art yet', () => {
    const state: ArrivalState = { ...initialArrivalState, screen: 'customizer', session };
    const html = renderToStaticMarkup(
      <ArrivalScreens
        state={state}
        actions={actions}
        customizer={{ ...customizer, avatar: null }}
        world={() => null}
      />,
    );
    expect(html).toContain('data-screen="loader"');
  });

  it('renders the World content only on the world screen', () => {
    expect(render('world')).toBe('<div data-screen="world"></div>');
  });
});

describe('ArrivalLayout (Req 57.9)', () => {
  it('puts the Lights On strip in its own row after the screen, not over it', () => {
    const html = renderToStaticMarkup(
      <ArrivalLayout settings>
        <div className="arrival-screen">screen</div>
      </ArrivalLayout>,
    );
    const screenEnd = html.indexOf('screen</div></div>');
    expect(screenEnd).toBeGreaterThan(0);
    expect(html.indexOf('arrival-settings')).toBeGreaterThan(screenEnd);
    expect(html).toContain('Lights On Mode');
  });

  it('shows no strip on the World screen', () => {
    const html = renderToStaticMarkup(<ArrivalLayout settings={false}>world</ArrivalLayout>);
    expect(html).not.toContain('arrival-settings');
  });

  it('lays the strip out in flow, and the screen scrolls instead of running under it', () => {
    const strip = /\.arrival-settings \{[^}]*\}/.exec(styles)?.[0] ?? '';
    expect(strip).not.toMatch(/position: (fixed|absolute)/);
    const screen = /\.arrival-screen \{[^}]*\}/.exec(styles)?.[0] ?? '';
    expect(screen).toMatch(/overflow-y: auto/);
  });
});

describe('arrival headcount line (Req 61.8)', () => {
  it('shows the line above the Lights On strip', () => {
    const html = renderToStaticMarkup(
      <ArrivalLayout settings headcount="3 spirits are haunting the office right now">
        <div className="arrival-screen">screen</div>
      </ArrivalLayout>,
    );
    const line = html.indexOf('3 spirits are haunting the office right now');
    expect(line).toBeGreaterThan(html.indexOf('screen</div>'));
    expect(line).toBeLessThan(html.indexOf('arrival-settings'));
    expect(html).toContain('class="arrival-headcount"');
  });

  it('shows nothing without a headcount or on the World screen', () => {
    expect(renderToStaticMarkup(<ArrivalLayout settings>screen</ArrivalLayout>)).not.toContain(
      'arrival-headcount',
    );
    expect(
      renderToStaticMarkup(
        <ArrivalLayout settings={false} headcount="2 spirits are haunting the office right now">
          world
        </ArrivalLayout>,
      ),
    ).not.toContain('arrival-headcount');
  });
});
