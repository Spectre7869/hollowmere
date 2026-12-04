import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SettingsStore } from '../settings';
import { LightsOnSwitch, SettingsPanel } from './SettingsPanel';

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
