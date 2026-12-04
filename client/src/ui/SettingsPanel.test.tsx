import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createViewSetting, MovementSettingStore, SettingsStore } from '../settings';
import {
  LightsOnSwitch,
  MOVEMENT_LABEL,
  MovementSettingRow,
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

describe('Movement setting row (Req 57.5)', () => {
  const store = (value: string | null) =>
    new MovementSettingStore({ getItem: () => value, setItem: () => {} });

  it('offers Joystick and Tap to move on a touch-only device, with the choice checked', () => {
    const html = renderToStaticMarkup(<MovementSettingRow store={store(null)} touchOnly />);
    expect(html).toContain(MOVEMENT_LABEL);
    expect(html).toContain('role="radiogroup"');
    expect(html).toMatch(/data-movement="joystick" aria-checked="true">Joystick</);
    expect(html).toMatch(/data-movement="tap" aria-checked="false">Tap to move</);
    expect(html).toContain('Tap to move always works.');
  });

  it('checks Tap to move when it is saved', () => {
    const html = renderToStaticMarkup(<MovementSettingRow store={store('tap')} touchOnly />);
    expect(html).toMatch(/data-movement="tap" aria-checked="true"/);
  });

  it('is hidden on mouse and keyboard devices', () => {
    expect(renderToStaticMarkup(<MovementSettingRow store={store(null)} touchOnly={false} />)).toBe(
      '',
    );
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
