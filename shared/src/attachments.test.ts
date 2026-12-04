import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { sanitizeAttachmentName, validateAttachment } from './attachments';

// ---------------------------------------------------------------------------
// Independent oracle, written from Req 54.2, 54.3, 54.12 and Property 74.
// It shares no code with attachments.ts: signatures are compared as hex
// strings, UTF-8 is checked with the platform's fatal TextDecoder, and the
// name is cleaned with a single Unicode regex.
// ---------------------------------------------------------------------------

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_NAME = 100;

const hex = (bytes: Uint8Array): string =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
const asciiHex = (s: string): string => hex(new TextEncoder().encode(s));

const SIGNATURES: [string, string][] = [
  ['png', '89504e470d0a1a0a'],
  ['jpeg', 'ffd8ff'],
  ['gif', asciiHex('GIF87a')],
  ['gif', asciiHex('GIF89a')],
  ['pdf', asciiHex('%PDF-')],
];
const EXTENSIONS: Record<string, string[]> = {
  png: ['png'],
  jpeg: ['jpg', 'jpeg'],
  gif: ['gif'],
  webp: ['webp'],
  pdf: ['pdf'],
  txt: ['txt'],
};
const CONTENT_TYPES: Record<string, string> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  pdf: 'application/pdf',
  txt: 'text/plain; charset=utf-8',
};

const strictUtf8 = new TextDecoder('utf-8', { fatal: true });

function oracleType(bytes: Uint8Array): string | null {
  const h = hex(bytes);
  // The signatures start with distinct first bytes, so their order does not matter.
  for (const [type, sig] of SIGNATURES) if (h.startsWith(sig)) return type;
  // webp is "RIFF", any 4 bytes, then "WEBP".
  if (h.startsWith(asciiHex('RIFF')) && h.slice(16, 24) === asciiHex('WEBP')) return 'webp';
  if (bytes.includes(0)) return null;
  try {
    strictUtf8.decode(bytes);
    return 'txt';
  } catch {
    return null;
  }
}

// Path separators, Cc controls, bidi controls, and lone surrogates.
const UNSAFE = /[/\\\p{Cc}\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]|\p{Cs}/gu;

function oracleName(raw: string): string {
  const cleaned = raw.replace(UNSAFE, '').trim();
  const points = [...cleaned];
  if (points.length === 0) return 'file';
  if (points.length <= MAX_NAME) return cleaned;
  const m = /^(.+)(\.[^.]*)$/su.exec(cleaned);
  if (m) {
    const suffix = [...m[2]!];
    if (suffix.length < MAX_NAME) {
      return [...m[1]!].slice(0, MAX_NAME - suffix.length).join('') + m[2]!;
    }
  }
  return points.slice(0, MAX_NAME).join('');
}

type Expected = { ok: true; name: string; type: string } | { ok: false; field: string };

function oracle(name: string, size: number, bytes: Uint8Array): Expected {
  if (!(Number.isInteger(size) && size >= 1 && size <= MAX_BYTES)) {
    return { ok: false, field: 'size' };
  }
  const type = oracleType(bytes);
  if (type === null) return { ok: false, field: 'bytes' };
  const clean = oracleName(name);
  const m = /\.([^.]*)$/u.exec(clean);
  const ext = m ? m[1]!.toLowerCase() : null;
  if (ext === null || !EXTENSIONS[type]!.includes(ext)) return { ok: false, field: 'name' };
  return { ok: true, name: clean, type };
}

// ---------------------------------------------------------------------------
// Generators
// ---------------------------------------------------------------------------

const fromHex = (h: string): number[] => (h.match(/../g) ?? []).map((x) => parseInt(x, 16));
const tail = fc.uint8Array({ maxLength: 24 });

const signatureBytes = fc.oneof(
  // Each full signature, or a truncated prefix of it, followed by arbitrary bytes.
  fc
    .tuple(fc.constantFrom(...SIGNATURES.map(([, s]) => fromHex(s))), fc.nat(), tail)
    .map(([sig, cut, rest]) => Uint8Array.from([...sig.slice(0, sig.length - (cut % 3)), ...rest])),
  // webp: RIFF, 4 arbitrary bytes, WEBP (sometimes corrupted), arbitrary tail.
  fc
    .tuple(fc.uint8Array({ minLength: 4, maxLength: 4 }), fc.boolean(), fc.nat(3), tail)
    .map(([len, corrupt, at, rest]) => {
      const marker = [...new TextEncoder().encode('WEBP')];
      if (corrupt) marker[at] = marker[at]! ^ 0x20;
      return Uint8Array.from([...new TextEncoder().encode('RIFF'), ...len, ...marker, ...rest]);
    }),
);

const textBytes = fc
  .tuple(
    fc.oneof(
      fc.string({ unit: 'grapheme', maxLength: 30 }),
      fc.constantFrom('<svg><script>x</script></svg>', '<!doctype html><p>hi', 'MZ\u0090'),
    ),
    fc.option(fc.nat(30), { nil: undefined }),
  )
  .map(([s, nulAt]) => {
    const b = [...new TextEncoder().encode(s)];
    if (nulAt !== undefined) b.splice(nulAt % (b.length + 1), 0, 0);
    return Uint8Array.from(b);
  });

const bytesArb = fc.oneof(signatureBytes, textBytes, fc.uint8Array({ maxLength: 40 }));

const extArb = fc.constantFrom(
  'png',
  'PNG',
  'jpg',
  'jpeg',
  'JPG',
  'gif',
  'webp',
  'pdf',
  'txt',
  'TXT',
  'svg',
  'html',
  'htm',
  'exe',
  'js',
  'png.exe',
  '',
  'p\u0000ng',
  'tx\nt',
);
const nameArb = fc.oneof(
  fc
    .tuple(fc.string({ unit: 'binary', maxLength: 130 }), extArb)
    .map(([stem, ext]) => `${stem}.${ext}`),
  fc
    .tuple(
      fc.constantFrom('', '../', '..\\', '/etc/', 'C:\\x\\', ' '),
      fc.string({ maxLength: 8 }),
      extArb,
    )
    .map(([pre, stem, ext]) => `${pre}${stem}.${ext}`),
  fc.string({ unit: 'binary', maxLength: 140 }),
);

const sizeChoice = fc.oneof(
  { weight: 4, arbitrary: fc.constant('actual' as const) },
  { weight: 1, arbitrary: fc.constantFrom(0, 1, MAX_BYTES, MAX_BYTES + 1, -1, 0.5, Number.NaN) },
  { weight: 1, arbitrary: fc.integer({ min: -10, max: MAX_BYTES + 10 }) },
);

describe('attachment validation', () => {
  // Feature: hollowmere, Property 74: Attachment validation
  // **Validates: Requirements 54.1, 54.2, 54.3, 54.12**
  it('Property 74: validateAttachment matches the independent oracle', () => {
    let accepted = 0;
    fc.assert(
      fc.property(nameArb, sizeChoice, bytesArb, (name, choice, bytes) => {
        const size = choice === 'actual' ? bytes.length : choice;
        const expected = oracle(name, size, bytes);
        const r = validateAttachment({ name, size, bytes });

        // The sanitized name never carries a separator or a control character,
        // is never empty, and is at most 100 characters, whatever the input.
        const clean = sanitizeAttachmentName(name);
        expect(clean).toBe(oracleName(name));
        expect(/[/\\\p{Cc}]/u.test(clean)).toBe(false);
        expect([...clean].length).toBeLessThanOrEqual(MAX_NAME);
        expect(clean.length).toBeGreaterThan(0);

        if (!expected.ok) {
          expect(r.ok).toBe(false);
          if (!r.ok) expect(r.error.field).toBe(expected.field);
          return;
        }
        expect(r).toEqual({
          ok: true,
          value: {
            name: expected.name,
            type: expected.type,
            contentType: CONTENT_TYPES[expected.type],
          },
        });
        accepted += 1;
      }),
      { numRuns: 1000 },
    );
    // Guard against a generator that never reaches the accepting branch.
    expect(accepted).toBeGreaterThan(10);
  });
});
