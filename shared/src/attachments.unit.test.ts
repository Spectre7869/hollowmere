import { describe, expect, it } from 'vitest';
import {
  ATTACHMENT_LIMITS,
  sanitizeAttachmentName,
  sniffAttachmentType,
  validateAttachment,
} from './attachments';

const enc = new TextEncoder();
const bytesOf = (...parts: (number[] | string)[]): Uint8Array =>
  Uint8Array.from(parts.flatMap((p) => (typeof p === 'string' ? [...enc.encode(p)] : p)));

const PNG = bytesOf([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], [0, 0, 0, 13]);
const JPEG = bytesOf([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const GIF87 = bytesOf('GIF87a', [1, 0, 1, 0]);
const GIF89 = bytesOf('GIF89a', [1, 0, 1, 0]);
const WEBP = bytesOf('RIFF', [0x24, 0, 0, 0], 'WEBPVP8 ');
const PDF = bytesOf('%PDF-1.7\n');
const TEXT = bytesOf('hello, world\nhéllo 👻\n');

const check = (name: string, bytes: Uint8Array, size = bytes.length) =>
  validateAttachment({ name, size, bytes });

describe('sniffAttachmentType', () => {
  it('detects each signature', () => {
    expect(sniffAttachmentType(PNG)).toBe('png');
    expect(sniffAttachmentType(JPEG)).toBe('jpeg');
    expect(sniffAttachmentType(GIF87)).toBe('gif');
    expect(sniffAttachmentType(GIF89)).toBe('gif');
    expect(sniffAttachmentType(WEBP)).toBe('webp');
    expect(sniffAttachmentType(PDF)).toBe('pdf');
    expect(sniffAttachmentType(TEXT)).toBe('txt');
  });

  it('rejects truncated or wrong signatures that are not text', () => {
    expect(sniffAttachmentType(PNG.slice(0, 7))).toBeNull(); // 0x89 alone is not UTF-8
    expect(sniffAttachmentType(bytesOf([0xff, 0xd8]))).toBeNull();
    // RIFF without WEBP at offset 8 (a WAV file) is binary, not webp.
    expect(sniffAttachmentType(bytesOf('RIFF', [0x24, 0, 0, 0], 'WAVEfmt ', [0, 0x80]))).toBeNull();
    // A Windows executable header.
    expect(sniffAttachmentType(bytesOf('MZ', [0x90, 0x00, 0x03, 0x00]))).toBeNull();
  });

  it('rejects invalid UTF-8 and NUL bytes anywhere in the body, not only the head', () => {
    const longText = 'a'.repeat(10_000);
    expect(sniffAttachmentType(bytesOf(longText, [0x00]))).toBeNull();
    expect(sniffAttachmentType(bytesOf(longText, [0xc3]))).toBeNull(); // truncated sequence
    expect(sniffAttachmentType(bytesOf([0xc0, 0xaf]))).toBeNull(); // overlong "/"
    expect(sniffAttachmentType(bytesOf([0xed, 0xa0, 0x80]))).toBeNull(); // surrogate
    expect(sniffAttachmentType(bytesOf([0xf4, 0x90, 0x80, 0x80]))).toBeNull(); // > U+10FFFF
    expect(sniffAttachmentType(bytesOf([0xf0, 0x9f, 0x91, 0xbb]))).toBe('txt'); // U+1F47B
  });
});

describe('validateAttachment', () => {
  it('accepts each allowed type with a matching extension, case-insensitively', () => {
    const cases: [string, Uint8Array, string, string][] = [
      ['shot.png', PNG, 'png', 'image/png'],
      ['photo.jpg', JPEG, 'jpeg', 'image/jpeg'],
      ['photo.JPEG', JPEG, 'jpeg', 'image/jpeg'],
      ['anim.gif', GIF89, 'gif', 'image/gif'],
      ['pic.webp', WEBP, 'webp', 'image/webp'],
      ['doc.pdf', PDF, 'pdf', 'application/pdf'],
      ['notes.txt', TEXT, 'txt', 'text/plain; charset=utf-8'],
    ];
    for (const [name, bytes, type, contentType] of cases) {
      expect(check(name, bytes)).toEqual({ ok: true, value: { name, type, contentType } });
    }
  });

  it('rejects a PNG named .svg: the type comes from the bytes and the name must match it', () => {
    const r = check('logo.svg', PNG);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.field).toBe('name');
  });

  it('rejects a real SVG or HTML file under its own extension', () => {
    const svg = bytesOf('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    expect(check('logo.svg', svg).ok).toBe(false);
    expect(check('page.html', bytesOf('<!doctype html><script>x</script>')).ok).toBe(false);
    expect(check('run.exe', bytesOf('MZ', [0x90, 0x00])).ok).toBe(false);
  });

  it('rejects a file whose extension names a different allowed type', () => {
    expect(check('shot.jpg', PNG).ok).toBe(false);
    expect(check('doc.txt', PDF).ok).toBe(false); // %PDF- is text, but the signature wins
  });

  it('rejects an HTML file named .txt that contains a NUL byte, on the bytes field', () => {
    const r = check('readme.txt', bytesOf('<html><body>hi', [0x00], '</body></html>'));
    expect(r).toEqual({ ok: false, error: { field: 'bytes', message: expect.any(String) } });
  });

  it('accepts plain text that looks like HTML when it is named .txt', () => {
    // The txt rule is "valid UTF-8 without a NUL byte" (Req 54.2). Downloads are
    // always Content-Disposition: attachment with nosniff and CSP sandbox, and
    // the Chat_Panel never renders an Attachment inline, so this is served as
    // text/plain and never runs as a page.
    const r = check('page.txt', bytesOf('<!doctype html><script>alert(1)</script>'));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.contentType).toBe('text/plain; charset=utf-8');
  });

  it('enforces the 2 MiB edge and rejects an empty file on the size field', () => {
    const max = ATTACHMENT_LIMITS.maxBytes;
    expect(max).toBe(2_097_152);
    const atLimit = new Uint8Array(max).fill(0x61);
    expect(check('big.txt', atLimit).ok).toBe(true);
    const overLimit = new Uint8Array(max + 1).fill(0x61);
    const over = check('big.txt', overLimit);
    expect(over.ok).toBe(false);
    if (!over.ok) expect(over.error.field).toBe('size');

    const empty = check('empty.txt', new Uint8Array(0));
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.error.field).toBe('size');

    expect(check('a.txt', TEXT, 1.5).ok).toBe(false);
    expect(check('a.txt', TEXT, Number.NaN).ok).toBe(false);
  });

  it('names the first failing field in the order size, bytes, name', () => {
    const r1 = check('x.svg', bytesOf([0x00]), 0);
    expect(!r1.ok && r1.error.field).toBe('size');
    const r2 = check('x.svg', bytesOf([0x00]));
    expect(!r2.ok && r2.error.field).toBe('bytes');
  });

  it('returns the sanitized name and rejects a name with nothing left', () => {
    const r = check('../../etc/shot.png', PNG);
    expect(r.ok && r.value.name).toBe('....etcshot.png');
    const empty = check('/\\\u0000', TEXT);
    expect(!empty.ok && empty.error.field).toBe('name'); // "file" has no extension
  });
});

describe('sanitizeAttachmentName', () => {
  it('removes path separators', () => {
    expect(sanitizeAttachmentName('a/b\\c.txt')).toBe('abc.txt');
    expect(sanitizeAttachmentName('C:\\Users\\me\\notes.txt')).toBe('C:Usersmenotes.txt');
  });

  it('removes control characters and bidi controls', () => {
    expect(sanitizeAttachmentName('a\u0000b\nc\td\u007fe\u0085.txt')).toBe('abcde.txt');
    expect(sanitizeAttachmentName('report\u202Egnp.exe')).toBe('reportgnp.exe');
  });

  it('limits the name to 100 characters and keeps the extension', () => {
    const long = 'a'.repeat(150) + '.png';
    const out = sanitizeAttachmentName(long);
    expect(Array.from(out)).toHaveLength(100);
    expect(out.endsWith('.png')).toBe(true);
    expect(sanitizeAttachmentName('b'.repeat(100))).toBe('b'.repeat(100));
    expect(sanitizeAttachmentName('b'.repeat(101))).toBe('b'.repeat(100));
    // Counted in code points, so an emoji is never split.
    expect(Array.from(sanitizeAttachmentName('👻'.repeat(120)))).toHaveLength(100);
  });

  it('falls back to "file" when nothing remains', () => {
    expect(sanitizeAttachmentName('')).toBe('file');
    expect(sanitizeAttachmentName('/\\//')).toBe('file');
    expect(sanitizeAttachmentName('\u0001\u0002  ')).toBe('file');
  });
});
