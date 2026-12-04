import { describe, expect, it } from 'vitest';
import {
  ackedUpdateIds,
  updateCoveredBy,
  validateWhiteboardText,
  whiteboardNotSyncing,
  WHITEBOARD_TEXT_RULE_MESSAGE,
  type WhiteboardPendingUpdate,
} from './whiteboard';

describe('validateWhiteboardText', () => {
  it('accepts 1 to 500 characters and returns the trimmed text', () => {
    expect(validateWhiteboardText('a')).toEqual({ ok: true, value: 'a' });
    expect(validateWhiteboardText('  boo  ')).toEqual({ ok: true, value: 'boo' });
    expect(validateWhiteboardText('x'.repeat(500)).ok).toBe(true);
    // Code points, not UTF-16 units: 500 ghosts are 500 characters.
    expect(validateWhiteboardText('👻'.repeat(500)).ok).toBe(true);
  });

  it('rejects empty, whitespace-only, and over-500 text with the length rule', () => {
    for (const text of ['', '   \n', 'x'.repeat(501), '👻'.repeat(501)]) {
      expect(validateWhiteboardText(text)).toEqual({
        ok: false,
        error: { field: 'text', message: WHITEBOARD_TEXT_RULE_MESSAGE },
      });
    }
  });
});

describe('ack coverage', () => {
  const a: WhiteboardPendingUpdate = { updateId: 'a', clientId: 7, clockEnd: 3 };
  const b: WhiteboardPendingUpdate = { updateId: 'b', clientId: 7, clockEnd: 5 };

  it('covers an update once the state vector reaches its end clock', () => {
    expect(updateCoveredBy(a, {})).toBe(false);
    expect(updateCoveredBy(a, { '7': 2 })).toBe(false);
    expect(updateCoveredBy(a, { '7': 3 })).toBe(true);
    expect(updateCoveredBy(a, { '8': 99 })).toBe(false);
  });

  it('lists the covered update ids', () => {
    expect(ackedUpdateIds([a, b], { '7': 4 })).toEqual(new Set(['a']));
    expect(ackedUpdateIds([a, b], { '7': 5 })).toEqual(new Set(['a', 'b']));
  });
});

describe('whiteboardNotSyncing', () => {
  it('is true iff some pending id is not covered by the latest ack', () => {
    expect(whiteboardNotSyncing(new Set(), new Set())).toBe(false);
    expect(whiteboardNotSyncing(new Set(['a']), new Set())).toBe(true);
    expect(whiteboardNotSyncing(new Set(['a', 'b']), new Set(['a']))).toBe(true);
    expect(whiteboardNotSyncing(new Set(['a', 'b']), new Set(['a', 'b', 'c']))).toBe(false);
  });
});
