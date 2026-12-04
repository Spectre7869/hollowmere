import { beforeEach, describe, expect, it, vi } from 'vitest';

async function freshMode() {
  vi.resetModules();
  return import('./mode');
}

describe('mode (Req 33.1-33.3)', () => {
  beforeEach(() => vi.resetModules());

  it('reads touch, pointer, and width facts from the window', async () => {
    const { readModeInput } = await freshMode();
    const win = {
      navigator: { maxTouchPoints: 5 },
      matchMedia: (q: string) => ({ matches: q === '(any-pointer: fine)' ? false : true }),
      innerWidth: 390,
    } as unknown as Window;
    expect(readModeInput(win)).toEqual({ touch: true, finePointer: false, viewportWidth: 390 });
  });

  it('keeps the first answer for the page session, even after a resize', async () => {
    const { initMode, getMode } = await freshMode();
    expect(getMode()).toBe('full');
    expect(initMode({ touch: true, finePointer: false, viewportWidth: 390 })).toBe('basic');
    expect(initMode({ touch: false, finePointer: true, viewportWidth: 1280 })).toBe('basic');
    expect(getMode()).toBe('basic');
  });

  it('marks the root element', async () => {
    const { applyModeAttribute } = await freshMode();
    const root = { dataset: {} as Record<string, string> } as unknown as HTMLElement;
    applyModeAttribute(root, 'basic');
    expect(root.dataset['mode']).toBe('basic');
  });
});
