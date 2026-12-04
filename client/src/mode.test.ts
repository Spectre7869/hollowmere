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

describe('touch-only devices (Req 57.1, 57.2)', () => {
  beforeEach(() => vi.resetModules());

  it('is touch-only with touch and no fine pointer, whatever the width', async () => {
    const { isTouchOnly } = await freshMode();
    expect(isTouchOnly({ touch: true, finePointer: false, viewportWidth: 390 })).toBe(true);
    expect(isTouchOnly({ touch: true, finePointer: false, viewportWidth: 1024 })).toBe(true);
    expect(isTouchOnly({ touch: true, finePointer: true, viewportWidth: 390 })).toBe(false);
    expect(isTouchOnly({ touch: false, finePointer: true, viewportWidth: 1280 })).toBe(false);
    expect(isTouchOnly({ touch: false, finePointer: false, viewportWidth: 1280 })).toBe(false);
  });

  it('reads the window once and keeps the answer', async () => {
    const { getTouchOnly } = await freshMode();
    let reads = 0;
    vi.stubGlobal('window', {
      navigator: { maxTouchPoints: 5 },
      matchMedia: () => {
        reads++;
        return { matches: false };
      },
      innerWidth: 900,
    });
    try {
      expect(getTouchOnly()).toBe(true);
      expect(getTouchOnly()).toBe(true);
      expect(reads).toBe(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('is false without a window', async () => {
    const { getTouchOnly } = await freshMode();
    expect(getTouchOnly()).toBe(false);
  });
});

describe('touch-only attribute (Req 58.5)', () => {
  it('marks the root element', async () => {
    const { applyTouchOnlyAttribute } = await freshMode();
    const root = { dataset: {} as Record<string, string> } as unknown as HTMLElement;
    applyTouchOnlyAttribute(root, true);
    expect(root.dataset['touchOnly']).toBe('true');
  });
});
