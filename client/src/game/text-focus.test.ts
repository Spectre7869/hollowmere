import { describe, expect, it } from 'vitest';
import { isTextInputFocused } from './text-focus';

describe('isTextInputFocused', () => {
  it('detects text fields', () => {
    expect(isTextInputFocused({ tagName: 'INPUT', type: 'text' })).toBe(true);
    expect(isTextInputFocused({ tagName: 'input', type: 'search' })).toBe(true);
    expect(isTextInputFocused({ tagName: 'TEXTAREA' })).toBe(true);
    expect(isTextInputFocused({ tagName: 'DIV', isContentEditable: true })).toBe(true);
  });

  it('ignores non-text controls and empty focus', () => {
    expect(isTextInputFocused(null)).toBe(false);
    expect(isTextInputFocused({ tagName: 'BODY', isContentEditable: false })).toBe(false);
    expect(isTextInputFocused({ tagName: 'INPUT', type: 'checkbox' })).toBe(false);
    expect(isTextInputFocused({ tagName: 'BUTTON' })).toBe(false);
  });
});
