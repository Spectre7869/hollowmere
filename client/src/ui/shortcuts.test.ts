import { describe, expect, it } from 'vitest';
import { reactionForKey } from './reaction-keys';
import { SHORTCUT_LIST, shortcutFor } from './shortcuts';

const world = { tagName: 'CANVAS' };
const textarea = { tagName: 'TEXTAREA' };

describe('keyboard shortcuts (Req 61.3, 61.4)', () => {
  it('maps ?, C, P, and comma to the card, Chat, People, and Settings', () => {
    expect(shortcutFor({ key: '?' }, world)).toBe('help');
    expect(shortcutFor({ key: 'c' }, world)).toBe('chat');
    expect(shortcutFor({ key: 'C' }, world)).toBe('chat');
    expect(shortcutFor({ key: 'p' }, world)).toBe('people');
    expect(shortcutFor({ key: ',' }, world)).toBe('settings');
  });

  it('leaves movement, X, reactions, and other keys alone', () => {
    for (const key of ['w', 'a', 's', 'd', 'ArrowUp', 'x', 'X', '1', '6', 'Escape', 'Enter']) {
      expect(shortcutFor({ key }, world), key).toBeNull();
    }
  });

  it('does nothing while a text field has focus, with a modifier, or on auto-repeat', () => {
    expect(shortcutFor({ key: 'c' }, textarea)).toBeNull();
    expect(shortcutFor({ key: '?' }, { tagName: 'INPUT', type: 'text' })).toBeNull();
    expect(shortcutFor({ key: 'c', ctrlKey: true }, world)).toBeNull();
    expect(shortcutFor({ key: 'p', metaKey: true }, world)).toBeNull();
    expect(shortcutFor({ key: ',', altKey: true }, world)).toBeNull();
    expect(shortcutFor({ key: 'c', repeat: true }, world)).toBeNull();
    expect(shortcutFor({ key: 'c', defaultPrevented: true }, world)).toBeNull();
  });

  it('keeps 1–6 sending the six reactions outside text fields', () => {
    expect(reactionForKey({ key: '1' }, world)).toBe('heart');
    expect(reactionForKey({ key: '6' }, world)).toBe('ghost');
    expect(reactionForKey({ key: '1' }, textarea)).toBeNull();
  });

  it('lists every shortcut on the card', () => {
    const keys = SHORTCUT_LIST.map((s) => s.keys);
    for (const k of ['W A S D or arrow keys', 'X', '1 – 6', 'C', 'P', ',', '?', 'Esc']) {
      expect(keys).toContain(k);
    }
  });
});
