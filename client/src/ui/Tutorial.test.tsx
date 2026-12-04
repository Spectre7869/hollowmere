import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createEventBus, type ClientEvents } from '../bus';
import { MovementSettingStore } from '../settings';
import styles from '../styles.css?raw';
import { Tutorial } from './Tutorial';
import { TUTORIAL_STORAGE_KEY, TutorialStore } from './tutorial-state';

const storeWith = (done: object | null) =>
  new TutorialStore({
    getItem: (k) => (k === TUTORIAL_STORAGE_KEY && done !== null ? JSON.stringify(done) : null),
    setItem: () => {},
  });
const movement = (value: string | null) =>
  new MovementSettingStore({ getItem: () => value, setItem: () => {} });

describe('Tutorial (Req 58.11)', () => {
  const bus = createEventBus<ClientEvents>();
  const render = (done: object | null, touchOnly: boolean, joystick: string | null = null) =>
    renderToStaticMarkup(
      <Tutorial
        bus={bus}
        peopleOpen={false}
        media={null}
        store={storeWith(done)}
        movement={movement(joystick)}
        touchOnly={touchOnly}
      />,
    );

  it('shows one card with a Skip button, worded for the device', () => {
    const keys = render(null, false);
    expect(keys).toContain('Walk with WASD or arrow keys');
    expect(keys).toContain('>Skip</button>');
    expect(keys.match(/class="tutorial-card"/g)).toHaveLength(1);
    expect(render(null, true)).toContain('Drag the joystick to walk');
    expect(render(null, true, 'tap')).toContain('Tap the floor to walk');
  });

  it('shows the next card once a card is done, and nothing when all are done', () => {
    expect(render({ walk: true }, false)).toContain("Tap People to see who's here");
    expect(render({ walk: true, people: true }, false)).toContain(
      'Walk up to someone to talk, walk away to end the call',
    );
    expect(render({ walk: true, people: true, talk: true }, false)).toBe('');
  });

  it('sits above the toolbar, and above the Joystick while it shows', () => {
    const rule = /\.tutorial-card \{[^}]*\}/.exec(styles)?.[0] ?? '';
    expect(rule).toMatch(/background: var\(--hm-parchment\)/);
    expect(rule).toMatch(/bottom: calc\(76px \+ env\(safe-area-inset-bottom, 0px\)\)/);
    // The Joystick's top edge is 64 px plus its size above the bottom edge.
    expect(styles).toMatch(
      /:root:has\(\.joystick\) \.tutorial-card \{\s*bottom: calc\(76px \+ var\(--joystick-size\) \+ env\(safe-area-inset-bottom, 0px\)\);/,
    );
  });
});
