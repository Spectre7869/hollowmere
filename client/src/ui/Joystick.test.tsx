import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createEventBus, type ClientEvents } from '../bus';
import { MovementSettingStore, MOVEMENT_STORAGE_KEY } from '../settings';
import styles from '../styles.css?raw';
import { Joystick, JoystickView, joystickVisible } from './Joystick';

const storeWith = (value: string | null) =>
  new MovementSettingStore({
    getItem: (k) => (k === MOVEMENT_STORAGE_KEY ? value : null),
    setItem: () => {},
  });

describe('floating Joystick (Req 62.1, 62.2)', () => {
  const bus = createEventBus<ClientEvents>();
  const surface = { current: null };

  it('is used only on touch-only devices in Joystick mode', () => {
    expect(joystickVisible(true, 'joystick')).toBe(true);
    expect(joystickVisible(true, 'tap')).toBe(false);
    expect(joystickVisible(false, 'joystick')).toBe(false);
  });

  it('shows nothing until a finger is down on the World', () => {
    expect(
      renderToStaticMarkup(
        <Joystick bus={bus} surface={surface} store={storeWith(null)} touchOnly />,
      ),
    ).toBe('');
  });

  it('draws the base under the finger with iron corners and a knob, at its size', () => {
    const html = renderToStaticMarkup(
      <JoystickView left={140} top={300} size="large" knob={{ x: 10, y: -4 }} />,
    );
    expect(html).toContain('class="joystick"');
    expect(html).toContain('data-size="large"');
    expect(html).toContain('left:140px');
    expect(html).toContain('top:300px');
    expect(html).toContain('aria-hidden="true"');
    expect(html.match(/haunted-panel__corner--/g)).toHaveLength(4);
    expect(html).toContain('translate(10px, -4px)');
  });

  it('floats over the World without taking touches, sized 96, 120, or 144 px', () => {
    const rule = /\.joystick \{[^}]*\}/.exec(styles)?.[0] ?? '';
    expect(rule).toMatch(/position: fixed/);
    expect(rule).toMatch(/pointer-events: none/);
    expect(rule).toMatch(/--joystick-size: 120px/);
    expect(rule).toMatch(/width: var\(--joystick-size\)/);
    expect(rule).toMatch(/border: 3px solid var\(--hm-dark-wood\)/);
    expect(styles).toMatch(/\.joystick\[data-size='small'\] \{\s*--joystick-size: 96px;/);
    expect(styles).toMatch(/\.joystick\[data-size='large'\] \{\s*--joystick-size: 144px;/);
    expect(styles).not.toMatch(/data-position/);
  });

  it('keeps the round iron knob with a 1 px darker outline and a top-left highlight', () => {
    const knob = /\.joystick__knob \{[^}]*\}/.exec(styles)?.[0] ?? '';
    expect(knob).toMatch(/border-radius: 50%/);
    expect(knob).toMatch(/border: 1px solid var\(--hm-iron-dark\)/);
    expect(knob).toMatch(/box-shadow: inset 3px 3px 0 -1px var\(--hm-stone-grey\)/);
    expect(knob).toMatch(/width: calc\(var\(--joystick-size\) \* 0\.42\)/);
  });
});
