import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  createJoystickPosition,
  createViewSetting,
  MovementSettingStore,
  SettingsStore,
} from '../settings';
import {
  JOYSTICK_POSITION_LABEL,
  JoystickSettingRows,
  LightsOnSwitch,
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

describe('Joystick settings (Req 58.1)', () => {
  const store = (value: string | null) =>
    new MovementSettingStore({ getItem: () => value, setItem: () => {} });
  const position = (value: string | null) =>
    createJoystickPosition({ getItem: () => value, setItem: () => {} });

  it('shows a Joystick On / Off switch and the position choice, Right by default', () => {
    const html = renderToStaticMarkup(
      <JoystickSettingRows store={store(null)} position={position(null)} touchOnly />,
    );
    expect(html).toMatch(/role="switch"[^>]*aria-checked="true">Joystick: On</);
    expect(html).toContain(JOYSTICK_POSITION_LABEL);
    expect(html).toMatch(/data-value="left" aria-checked="false">Left</);
    expect(html).toMatch(/data-value="middle" aria-checked="false">Middle</);
    expect(html).toMatch(/data-value="right" aria-checked="true">Right</);
    expect(html).not.toContain('Tap to move always works.');
  });

  it('shows Off when tap to move only is saved, and the saved position', () => {
    const html = renderToStaticMarkup(
      <JoystickSettingRows store={store('tap')} position={position('left')} touchOnly />,
    );
    expect(html).toMatch(/aria-checked="false">Joystick: Off</);
    expect(html).toMatch(/data-value="left" aria-checked="true"/);
  });

  it('switches between the Joystick and tap to move only', () => {
    const s = store(null);
    s.set('tap');
    expect(s.getSnapshot()).toBe('tap');
    s.set('joystick');
    expect(s.getSnapshot()).toBe('joystick');
  });

  it('is hidden on mouse and keyboard devices', () => {
    expect(
      renderToStaticMarkup(
        <JoystickSettingRows store={store(null)} position={position(null)} touchOnly={false} />,
      ),
    ).toBe('');
  });
});

describe('View setting row (Req 58.6)', () => {
  it('offers Near and Far with the current View checked', () => {
    const html = renderToStaticMarkup(
      <ViewSettingRow store={createViewSetting(null, true, 390)} />,
    );
    expect(html).toContain(VIEW_LABEL);
    expect(html).toContain('role="radiogroup"');
    expect(html).toMatch(/data-value="near" aria-checked="false">Near</);
    expect(html).toMatch(/data-value="far" aria-checked="true">Far</);
  });
});
