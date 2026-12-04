import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createEventBus, type ClientEvents } from '../bus';
import { MovementSettingStore, MOVEMENT_STORAGE_KEY } from '../settings';
import styles from '../styles.css?raw';
import { Joystick, joystickVisible } from './Joystick';

const storeWith = (value: string | null) =>
  new MovementSettingStore({
    getItem: (k) => (k === MOVEMENT_STORAGE_KEY ? value : null),
    setItem: () => {},
  });

describe('Joystick (Req 57.1, 57.2, 57.5)', () => {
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

  it('sits in the bottom-left corner and takes its own drags', () => {
    const rule = /\.joystick \{[^}]*\}/.exec(styles)?.[0] ?? '';
    expect(rule).toMatch(/left: \d+px/);
    expect(rule).toMatch(/bottom: \d+px/);
    expect(rule).toMatch(/touch-action: none/);
    expect(rule).toMatch(/border: 3px solid var\(--hm-dark-wood\)/);
  });
});
