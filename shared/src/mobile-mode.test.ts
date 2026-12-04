import { describe, expect, it } from 'vitest';
import { particleBudget, selectMode } from './mobile-mode';

describe('selectMode (Req 33.1, 33.2)', () => {
  it('loads basic mode for touch, no fine pointer, and a narrow viewport', () => {
    expect(selectMode({ touch: true, finePointer: false, viewportWidth: 390 })).toBe('basic');
    expect(selectMode({ touch: true, finePointer: false, viewportWidth: 767 })).toBe('basic');
  });

  it('loads standard mode on a desktop', () => {
    expect(selectMode({ touch: false, finePointer: true, viewportWidth: 1280 })).toBe('full');
  });

  it('loads standard mode at 768 px or wider', () => {
    expect(selectMode({ touch: true, finePointer: false, viewportWidth: 768 })).toBe('full');
  });

  it('loads standard mode for a touch device that also has a mouse or trackpad', () => {
    expect(selectMode({ touch: true, finePointer: true, viewportWidth: 390 })).toBe('full');
  });

  it('loads standard mode for a narrow window without touch', () => {
    expect(selectMode({ touch: false, finePointer: false, viewportWidth: 390 })).toBe('full');
  });
});

describe('particleBudget (Req 33.6)', () => {
  it('leaves standard mode unchanged', () => {
    expect(particleBudget('full', 24)).toBe(24);
  });

  it('halves basic mode and rounds down', () => {
    expect(particleBudget('basic', 24)).toBe(12);
    expect(particleBudget('basic', 5)).toBe(2);
    expect(particleBudget('basic', 1)).toBe(0);
  });

  it('never goes negative or above the base', () => {
    for (const base of [-3, 0, Number.NaN, Number.POSITIVE_INFINITY, 7, 100]) {
      for (const mode of ['basic', 'full'] as const) {
        const n = particleBudget(mode, base);
        expect(n).toBeGreaterThanOrEqual(0);
        if (Number.isFinite(base)) expect(n).toBeLessThanOrEqual(Math.max(0, base));
      }
      expect(particleBudget('basic', base)).toBeLessThanOrEqual(
        Math.floor(Math.max(0, Number.isFinite(base) ? base : 0) / 2),
      );
    }
  });
});
