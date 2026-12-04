import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createEventBus, type ClientEvents } from '../bus';
import {
  createJoystickPosition,
  createJoystickSize,
  MovementSettingStore,
  MOVEMENT_STORAGE_KEY,
} from '../settings';
import styles from '../styles.css?raw';
import { Joystick, joystickVisible } from './Joystick';

const storeWith = (value: string | null) =>
  new MovementSettingStore({
    getItem: (k) => (k === MOVEMENT_STORAGE_KEY ? value : null),
    setItem: () => {},
  });

describe('Joystick (Req 57.1, 57.2, 57.5, 58.1, 58.2)', () => {
  const bus = createEventBus<ClientEvents>();

  it('shows only on touch-only devices with the Joystick setting', () => {
    expect(joystickVisible(true, 'joystick')).toBe(true);
    expect(joystickVisible(true, 'tap')).toBe(false);
    expect(joystickVisible(false, 'joystick')).toBe(false);
    expect(joystickVisible(false, 'tap')).toBe(false);
  });

  it('renders the base and knob on a touch-only device', () => {
    const html = renderToStaticMarkup(
      <Joystick bus={bus} store={storeWith(null)} touchOnly={true} />,
    );
    expect(html).toContain('class="joystick"');
    expect(html).toContain('joystick__knob');
    expect(html).toContain('aria-hidden="true"');
    expect(html.match(/haunted-panel__corner--/g)).toHaveLength(4);
  });

  it('renders nothing on a mouse or keyboard device', () => {
    expect(
      renderToStaticMarkup(<Joystick bus={bus} store={storeWith(null)} touchOnly={false} />),
    ).toBe('');
  });

  it('renders nothing when the setting is Tap to move', () => {
    expect(
      renderToStaticMarkup(<Joystick bus={bus} store={storeWith('tap')} touchOnly={true} />),
    ).toBe('');
  });

  it('sits on the right by default, faint until touched', () => {
    const html = renderToStaticMarkup(
      <Joystick bus={bus} store={storeWith(null)} touchOnly={true} />,
    );
    expect(html).toContain('data-position="right"');
    expect(html).toContain('data-active="false"');
  });

  it('follows the saved position', () => {
    const left = createJoystickPosition({ getItem: () => 'left', setItem: () => {} });
    const html = renderToStaticMarkup(
      <Joystick bus={bus} store={storeWith(null)} position={left} touchOnly={true} />,
    );
    expect(html).toContain('data-position="left"');
  });

  it('is sized by --joystick-size, above the toolbar and the safe area, at opacity 0.7 until touched (Req 58.2, 60.5)', () => {
    const rule = /\.joystick \{[^}]*\}/.exec(styles)?.[0] ?? '';
    expect(rule).toMatch(/width: var\(--joystick-size\)/);
    expect(rule).toMatch(/height: var\(--joystick-size\)/);
    expect(rule).toMatch(/bottom: calc\(64px \+ env\(safe-area-inset-bottom, 0px\)\)/);
    expect(rule).toMatch(/opacity: 0\.7/);
    expect(rule).toMatch(/touch-action: none/);
    expect(rule).toMatch(/border: 3px solid var\(--hm-dark-wood\)/);
    expect(styles).toMatch(/\.joystick\[data-active='true'\] \{\s*opacity: 1;/);
    expect(styles).toMatch(
      /\.joystick\[data-position='left'\] \{\s*left: calc\(16px \+ env\(safe-area-inset-left, 0px\)\);/,
    );
    expect(styles).toMatch(
      /\.joystick\[data-position='middle'\] \{\s*left: calc\(50% - var\(--joystick-size\) \/ 2\);/,
    );
    expect(styles).toMatch(
      /\.joystick\[data-position='right'\] \{\s*right: calc\(16px \+ env\(safe-area-inset-right, 0px\)\);/,
    );
  });

  it('has a round iron knob with a 1 px darker outline and a top-left highlight', () => {
    const knob = /\.joystick__knob \{[^}]*\}/.exec(styles)?.[0] ?? '';
    expect(knob).toMatch(/border-radius: 50%/);
    expect(knob).toMatch(/border: 1px solid var\(--hm-iron-dark\)/);
    expect(knob).toMatch(/border-radius: 50%/);
    expect(knob).toMatch(/background: var\(--hm-iron-grey\)/);
    expect(knob).toMatch(/box-shadow: inset 3px 3px 0 -1px var\(--hm-stone-grey\)/);
  });
});

describe('Joystick size (Req 60.5)', () => {
  const bus = createEventBus<ClientEvents>();
  const store = new MovementSettingStore(null);

  it('marks the size, Medium by default', () => {
    expect(renderToStaticMarkup(<Joystick bus={bus} store={store} touchOnly />)).toContain(
      'data-size="medium"',
    );
    const large = createJoystickSize({ getItem: () => 'large', setItem: () => {} });
    expect(
      renderToStaticMarkup(<Joystick bus={bus} store={store} size={large} touchOnly />),
    ).toContain('data-size="large"');
  });

  it('sizes the Joystick 96, 120, or 144 px through --joystick-size', () => {
    expect(styles).toMatch(/:root \{\s*--joystick-size: 120px;\s*\}/);
    expect(styles).toMatch(
      /:root:has\(\.joystick\[data-size='small'\]\) \{\s*--joystick-size: 96px;/,
    );
    expect(styles).toMatch(
      /:root:has\(\.joystick\[data-size='large'\]\) \{\s*--joystick-size: 144px;/,
    );
    const knob = /\.joystick__knob \{[^}]*\}/.exec(styles)?.[0] ?? '';
    expect(knob).toMatch(/width: calc\(var\(--joystick-size\) \* 0\.42\)/);
  });
});
