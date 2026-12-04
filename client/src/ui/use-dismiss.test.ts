import { describe, expect, it } from 'vitest';
import { closesPanel, describePress } from './use-dismiss';

describe('outside presses (Req 60.4)', () => {
  const press = (over: Partial<Parameters<typeof closesPanel>[0]>) => ({
    inside: false,
    onOpener: false,
    pointerType: 'mouse',
    ...over,
  });

  it('closes on a press outside, but not inside or on the opening button', () => {
    expect(closesPanel(press({}), false)).toBe(true);
    expect(closesPanel(press({ inside: true }), false)).toBe(false);
    expect(closesPanel(press({ onOpener: true }), false)).toBe(false);
  });

  it('closes side panels only for a finger tap', () => {
    expect(closesPanel(press({ pointerType: 'touch' }), true)).toBe(true);
    expect(closesPanel(press({ pointerType: 'mouse' }), true)).toBe(false);
    expect(closesPanel(press({ pointerType: 'pen' }), true)).toBe(false);
  });

  it('tells inside presses and presses on an expanded control apart', () => {
    const inner = { closest: () => null };
    const root = { contains: (n: Node | null) => n === (inner as unknown as Node) };
    expect(describePress(root, inner, 'touch')).toEqual({
      inside: true,
      onOpener: false,
      pointerType: 'touch',
    });
    const opener = { closest: (sel: string) => (sel === '[aria-expanded="true"]' ? {} : null) };
    expect(describePress(root, opener, 'mouse')).toMatchObject({ inside: false, onOpener: true });
    expect(describePress(null, null, 'mouse')).toMatchObject({ inside: false, onOpener: false });
  });
});
