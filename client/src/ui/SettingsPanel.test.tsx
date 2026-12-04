import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  createGhostBuddy,
  createViewSetting,
  MovementSettingStore,
  SettingsStore,
} from '../settings';
import { SoundSettingsStore } from '../audio/sound-settings';
import { SoundToggles } from './SoundToggles';
import { TutorialStore } from './tutorial-state';
import {
  DISPLAY_GROUP_TITLE,
  GHOST_BUDDY_LABEL,
  GhostBuddyRow,
  HELP_GROUP_TITLE,
  JOYSTICK_SIZE_LABEL,
  MOVEMENT_LABEL,
  MovementSettingRows,
  LightsOnSwitch,
  MOVEMENT_GROUP_TITLE,
  MovementSettingsGroup,
  SettingsGroup,
  SHOW_TUTORIAL_LABEL,
  SOUND_GROUP_TITLE,
  TutorialResetRow,
  SettingsPanel,
  VIEW_LABEL,
  ViewSettingRow,
} from './SettingsPanel';

describe('SettingsPanel (Req 27.1)', () => {
  it('shows a Lights On Mode switch with its state and an explanation', () => {
    const off = renderToStaticMarkup(<LightsOnSwitch store={new SettingsStore()} />);
    expect(off).toContain('role="switch"');
    expect(off).toContain('aria-checked="false"');
    const on = renderToStaticMarkup(
      <LightsOnSwitch store={new SettingsStore({ lightsOnMode: true })} />,
    );
    expect(on).toContain('aria-checked="true"');
    expect(on).toContain('Lights On Mode: On');
  });

  it('lists the switch first, then extra rows', () => {
    const html = renderToStaticMarkup(
      <SettingsPanel onClose={() => {}} store={new SettingsStore()}>
        <li>Extra row</li>
      </SettingsPanel>,
    );
    expect(html.indexOf('role="switch"')).toBeLessThan(html.indexOf('Extra row'));
    expect(html).toContain('role="dialog"');
  });
});

describe('Movement settings (Req 62.1)', () => {
  const store = (value: string | null) =>
    new MovementSettingStore({ getItem: () => value, setItem: () => {} });

  it('offers Movement: Joystick / Tap to move, Joystick by default, and the size', () => {
    const html = renderToStaticMarkup(<MovementSettingRows store={store(null)} touchOnly />);
    expect(html).toContain(`>${MOVEMENT_LABEL}<`);
    expect(html).toMatch(/data-value="joystick" aria-checked="true">Joystick</);
    expect(html).toMatch(/data-value="tap" aria-checked="false">Tap to move</);
    expect(html).toContain(JOYSTICK_SIZE_LABEL);
    expect(html).not.toContain('Joystick position');
    expect(html).not.toContain('Joystick: On');
  });

  it('checks Tap to move when it is saved, also from the old Off value', () => {
    for (const saved of ['tap', 'off']) {
      const html = renderToStaticMarkup(<MovementSettingRows store={store(saved)} touchOnly />);
      expect(html).toMatch(/data-value="tap" aria-checked="true"/);
    }
  });

  it('is hidden on mouse and keyboard devices', () => {
    expect(
      renderToStaticMarkup(<MovementSettingRows store={store(null)} touchOnly={false} />),
    ).toBe('');
  });
});

describe('View setting row (Req 58.6, 60.6)', () => {
  it('offers Near, Medium, and Far with the current View checked', () => {
    const html = renderToStaticMarkup(<ViewSettingRow store={createViewSetting(null, true)} />);
    expect(html).toContain(VIEW_LABEL);
    expect(html).toContain('role="radiogroup"');
    expect(html).toMatch(/data-value="near" aria-checked="false">Near</);
    expect(html).toMatch(/data-value="medium" aria-checked="true">Medium</);
    expect(html).toMatch(/data-value="far" aria-checked="false">Far</);
  });
});

describe('grouped Settings panel (Req 58.12)', () => {
  const panel = (touchOnly: boolean) =>
    renderToStaticMarkup(
      <SettingsPanel
        onClose={() => {}}
        store={new SettingsStore()}
        display={<ViewSettingRow store={createViewSetting(null, false)} />}
      >
        {touchOnly && (
          <SettingsGroup title={MOVEMENT_GROUP_TITLE}>
            <MovementSettingRows store={new MovementSettingStore(null)} touchOnly />
          </SettingsGroup>
        )}
        <SettingsGroup title={SOUND_GROUP_TITLE}>
          <SoundToggles store={new SoundSettingsStore(null)} />
        </SettingsGroup>
        <SettingsGroup title={HELP_GROUP_TITLE}>
          <TutorialResetRow store={new TutorialStore(null)} />
        </SettingsGroup>
      </SettingsPanel>,
    );
  const headings = (html: string) =>
    [...html.matchAll(/<h2[^>]*class="settings-group__title">([^<]*)<\/h2>/g)].map((m) => m[1]);

  it('groups the controls under Display, Movement, Sound, and Help, in order', () => {
    const html = panel(true);
    expect(headings(html)).toEqual(['Display', 'Movement', 'Sound', 'Help']);
    const at = (text: string) => html.indexOf(text);
    expect(at('Lights On Mode')).toBeLessThan(at('>View<'));
    expect(at('>View<')).toBeLessThan(at('Movement</h2>'));
    expect(at('Tap to move')).toBeGreaterThan(at('Movement</h2>'));
    expect(at('Joystick size')).toBeLessThan(at('Sound</h2>'));
    expect(at('Ambient sound')).toBeGreaterThan(at('Sound</h2>'));
    expect(at('UI sounds')).toBeLessThan(at('Help</h2>'));
    expect(at(SHOW_TUTORIAL_LABEL)).toBeGreaterThan(at('Help</h2>'));
  });

  it('has no Movement group on mouse and keyboard devices', () => {
    expect(headings(panel(false))).toEqual(['Display', 'Sound', 'Help']);
    expect(renderToStaticMarkup(<MovementSettingsGroup touchOnly={false} />)).toBe('');
    expect(renderToStaticMarkup(<MovementSettingsGroup touchOnly />)).toContain('Movement</h2>');
  });

  it('labels each group list with its heading', () => {
    const html = renderToStaticMarkup(
      <SettingsGroup title={DISPLAY_GROUP_TITLE}>
        <li>row</li>
      </SettingsGroup>,
    );
    const id = /<h2 id="([^"]+)"/.exec(html)?.[1];
    expect(id).toBeDefined();
    expect(html).toContain(`aria-labelledby="${id}"`);
  });

  it('"Show tutorial again" brings the cards back', () => {
    const store = new TutorialStore(null);
    store.complete('walk');
    store.reset();
    expect(store.getSnapshot()).toEqual({ walk: false, people: false, talk: false });
    expect(renderToStaticMarkup(<TutorialResetRow store={store} />)).toContain(
      `>${SHOW_TUTORIAL_LABEL}</button>`,
    );
  });
});

describe('Joystick size row (Req 60.5)', () => {
  it('offers Small, Medium, and Large in the Movement rows, Medium by default', () => {
    const html = renderToStaticMarkup(
      <MovementSettingRows store={new MovementSettingStore(null)} touchOnly />,
    );
    expect(html).toContain(JOYSTICK_SIZE_LABEL);
    expect(html).toMatch(/data-value="small" aria-checked="false">Small</);
    expect(html).toMatch(/data-value="medium" aria-checked="true">Medium</);
    expect(html).toMatch(/data-value="large" aria-checked="false">Large</);
  });
});

describe('Ghost buddy row (Req 61.6)', () => {
  it('is a switch showing On or Off', () => {
    const on = renderToStaticMarkup(<GhostBuddyRow store={createGhostBuddy(null)} />);
    expect(on).toMatch(/role="switch"[^>]*aria-checked="true"/);
    expect(on).toContain(`${GHOST_BUDDY_LABEL}: On`);
    const off = renderToStaticMarkup(
      <GhostBuddyRow store={createGhostBuddy({ getItem: () => 'off', setItem: () => {} })} />,
    );
    expect(off).toContain(`${GHOST_BUDDY_LABEL}: Off`);
  });
});
