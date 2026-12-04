import { describe, expect, it } from 'vitest';
import {
  BOOKSHELF_URL_MAX_LENGTH,
  BOOKSHELF_URL_RULE_MESSAGE,
  validateBookshelfUrl,
  DISPLAY_NAME_RULE_MESSAGE,
  SPACE_NAME_RULE_MESSAGE,
  STATUSES,
  codePointLength,
  isValidStatus,
  validateDisplayName,
  validateSpaceName,
} from './validation';

describe('isValidStatus', () => {
  it('accepts exactly the 4 Statuses (Req 21.1)', () => {
    expect(STATUSES).toEqual(['available', 'busy', 'away', 'dnd']);
    for (const s of STATUSES) expect(isValidStatus(s)).toBe(true);
  });

  it('rejects other values, including near-misses and non-strings (Req 21.6)', () => {
    for (const bad of [
      '',
      'Busy',
      ' busy',
      'offline',
      'do-not-disturb',
      null,
      undefined,
      0,
      ['busy'],
      { status: 'busy' },
    ]) {
      expect(isValidStatus(bad)).toBe(false);
    }
  });
});

describe('codePointLength', () => {
  it('counts astral characters once', () => {
    expect(codePointLength('')).toBe(0);
    expect(codePointLength('abc')).toBe(3);
    expect(codePointLength('👻')).toBe(1);
    expect('👻'.length).toBe(2);
  });
});

describe('validateDisplayName', () => {
  it('accepts and trims a valid name', () => {
    expect(validateDisplayName('  Casper  ')).toEqual({ ok: true, value: 'Casper' });
  });

  it('accepts exactly 1 and 32 characters after trimming', () => {
    expect(validateDisplayName(' a ')).toEqual({ ok: true, value: 'a' });
    const max = 'x'.repeat(32);
    expect(validateDisplayName(`\t${max}\n`)).toEqual({ ok: true, value: max });
  });

  it('rejects empty, whitespace-only, and 33-character names with the rule message', () => {
    for (const bad of ['', '   ', '\t\n', 'x'.repeat(33)]) {
      expect(validateDisplayName(bad)).toEqual({
        ok: false,
        error: { field: 'name', message: DISPLAY_NAME_RULE_MESSAGE },
      });
    }
  });

  it('counts code points, so 32 emoji are accepted and 33 are rejected', () => {
    expect(validateDisplayName('👻'.repeat(32)).ok).toBe(true);
    expect(validateDisplayName('👻'.repeat(33)).ok).toBe(false);
  });
});

describe('validateSpaceName', () => {
  it('accepts and trims a valid name', () => {
    expect(validateSpaceName('  Hollowmere HQ ')).toEqual({ ok: true, value: 'Hollowmere HQ' });
  });

  it('accepts exactly 64 characters and rejects 65', () => {
    const max = 'y'.repeat(64);
    expect(validateSpaceName(`  ${max}  `)).toEqual({ ok: true, value: max });
    expect(validateSpaceName('y'.repeat(65))).toEqual({
      ok: false,
      error: { field: 'name', message: SPACE_NAME_RULE_MESSAGE },
    });
  });

  it('rejects empty and whitespace-only names', () => {
    expect(validateSpaceName('').ok).toBe(false);
    expect(validateSpaceName('    ').ok).toBe(false);
  });
});

describe('validateBookshelfUrl (Req 24.1, 24.5)', () => {
  const https = (length: number): string => {
    const base = 'https://example.com/';
    return base + 'a'.repeat(length - base.length);
  };

  it('accepts https URLs and returns them unchanged', () => {
    for (const url of [
      'https://example.com',
      'https://example.com/docs?q=1#top',
      'HTTPS://Example.com/',
      'https://user:pw@example.com:8443/x',
      'https://[::1]:8080/',
      'https://例え.jp/パス',
    ]) {
      expect(validateBookshelfUrl(url), url).toEqual({ ok: true, value: url });
    }
  });

  it('accepts lengths 1 to 2048 code units and rejects 2049', () => {
    expect(BOOKSHELF_URL_MAX_LENGTH).toBe(2048);
    expect(validateBookshelfUrl(https(2048)).ok).toBe(true);
    expect(validateBookshelfUrl(https(2049))).toEqual({
      ok: false,
      error: { field: 'url', message: BOOKSHELF_URL_RULE_MESSAGE },
    });
    // Length counts UTF-16 code units: each 👻 is 2.
    const ghosts = 'https://example.com/' + '👻'.repeat(1014);
    expect(ghosts.length).toBe(2048);
    expect(validateBookshelfUrl(ghosts).ok).toBe(true);
    expect(validateBookshelfUrl(ghosts + 'a').ok).toBe(false);
  });

  it('rejects empty, non-https, and malformed URLs', () => {
    for (const url of [
      '',
      'http://example.com',
      'javascript:alert(1)',
      'data:text/html,hi',
      'ftp://example.com',
      '//example.com',
      'example.com',
      'https:',
      'https://',
      'https:///path',
      'https://?q',
      'https://user@',
      'https://:443/',
      'https://[/',
      'https:example.com',
      'https:\\\\example.com',
      ' https://example.com',
      'https://example.com ',
      'https://exa mple.com',
      'https://example.com/\nx',
      'https://example.com/\u0000',
    ]) {
      expect(validateBookshelfUrl(url).ok, JSON.stringify(url)).toBe(false);
    }
  });
});
