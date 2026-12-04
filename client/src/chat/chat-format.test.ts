import { describe, expect, it } from 'vitest';
import { formatChatTime, formatUnread } from './chat-format';

describe('formatUnread (Req 20.4)', () => {
  it('hides the badge at 0', () => {
    expect(formatUnread(0)).toBe('');
    expect(formatUnread(-3)).toBe('');
  });

  it('shows 1 to 99 as the number and more as "99+"', () => {
    expect(formatUnread(1)).toBe('1');
    expect(formatUnread(42)).toBe('42');
    expect(formatUnread(99)).toBe('99');
    expect(formatUnread(100)).toBe('99+');
    expect(formatUnread(12345)).toBe('99+');
  });
});

describe('formatChatTime (Req 20.2)', () => {
  // 2026-10-31T13:05:09Z
  const at = Date.UTC(2026, 9, 31, 13, 5, 9);

  it('shows hours and minutes in the given time zone', () => {
    expect(formatChatTime(at, 'UTC')).toBe('13:05');
    expect(formatChatTime(at, 'America/New_York')).toBe('09:05');
    expect(formatChatTime(at, 'Asia/Kolkata')).toBe('18:35');
  });

  it('uses 24-hour time with leading zeros, including midnight', () => {
    expect(formatChatTime(Date.UTC(2026, 9, 31, 0, 7), 'UTC')).toBe('00:07');
  });

  it('formats in the local zone when none is given', () => {
    expect(formatChatTime(at)).toMatch(/^\d{2}:\d{2}$/);
  });
});
