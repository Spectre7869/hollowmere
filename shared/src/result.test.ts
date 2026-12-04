import { describe, expect, it } from 'vitest';
import { err, ok } from './result';

describe('Result', () => {
  it('ok wraps a value', () => {
    expect(ok(42)).toEqual({ ok: true, value: 42 });
  });

  it('err names the failing field', () => {
    const r = err<number>('width', 'width must be an integer from 1 to 512');
    expect(r).toEqual({
      ok: false,
      error: { field: 'width', message: 'width must be an integer from 1 to 512' },
    });
    if (!r.ok) expect(r.error.field).toBe('width');
  });
});
