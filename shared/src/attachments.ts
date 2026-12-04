/**
 * Attachment validation (Req 54.1, 54.2, 54.3, 54.12; Property 74).
 *
 * The type of an upload comes from its bytes only. The client's Content-Type
 * and the file extension are never trusted to pick the type; the extension
 * must instead agree with the type the bytes show. Works on `Uint8Array` so the
 * same code runs in the browser and on the server (no Node `Buffer`).
 */
import { err, ok, type Result } from './result';

export const ATTACHMENT_LIMITS = {
  maxBytes: 2_097_152,
  maxPerMessage: 3,
  maxNameLength: 100,
} as const;

export type AttachmentType = 'png' | 'jpeg' | 'gif' | 'webp' | 'pdf' | 'txt';

export const ATTACHMENT_EXTENSIONS: Readonly<Record<AttachmentType, readonly string[]>> = {
  png: ['png'],
  jpeg: ['jpg', 'jpeg'],
  gif: ['gif'],
  webp: ['webp'],
  pdf: ['pdf'],
  txt: ['txt'],
};

export const ATTACHMENT_CONTENT_TYPES: Readonly<Record<AttachmentType, string>> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  pdf: 'application/pdf',
  txt: 'text/plain; charset=utf-8',
};

/** Name used when nothing is left of the client's filename after sanitizing. */
export const FALLBACK_ATTACHMENT_NAME = 'file';

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG_SIGNATURE = [0xff, 0xd8, 0xff];

function ascii(text: string): number[] {
  return Array.from(text, (c) => c.charCodeAt(0));
}

const GIF87_SIGNATURE = ascii('GIF87a');
const GIF89_SIGNATURE = ascii('GIF89a');
const RIFF_SIGNATURE = ascii('RIFF');
const WEBP_SIGNATURE = ascii('WEBP');
const PDF_SIGNATURE = ascii('%PDF-');

function startsWith(bytes: Uint8Array, signature: readonly number[], offset = 0): boolean {
  if (bytes.length < offset + signature.length) return false;
  for (let i = 0; i < signature.length; i++) {
    if (bytes[offset + i] !== signature[i]) return false;
  }
  return true;
}

/**
 * True when the whole body is well-formed UTF-8 (Unicode 15, Table 3-7: no
 * overlong forms, no surrogates, nothing above U+10FFFF) and has no NUL byte.
 */
function isUtf8TextWithoutNul(bytes: Uint8Array): boolean {
  const n = bytes.length;
  let i = 0;
  while (i < n) {
    const b0 = bytes[i]!;
    if (b0 === 0x00) return false;
    if (b0 < 0x80) {
      i += 1;
      continue;
    }
    let length: number;
    let lo = 0x80;
    let hi = 0xbf;
    if (b0 >= 0xc2 && b0 <= 0xdf) length = 2;
    else if (b0 >= 0xe0 && b0 <= 0xef) {
      length = 3;
      if (b0 === 0xe0) lo = 0xa0;
      else if (b0 === 0xed) hi = 0x9f;
    } else if (b0 >= 0xf0 && b0 <= 0xf4) {
      length = 4;
      if (b0 === 0xf0) lo = 0x90;
      else if (b0 === 0xf4) hi = 0x8f;
    } else return false;
    if (i + length > n) return false;
    const b1 = bytes[i + 1]!;
    if (b1 < lo || b1 > hi) return false;
    for (let k = 2; k < length; k++) {
      const b = bytes[i + k]!;
      if (b < 0x80 || b > 0xbf) return false;
    }
    i += length;
  }
  return true;
}

/**
 * Detects the Attachment type from magic bytes. Binary signatures are checked
 * first, so a file that starts with `%PDF-` or `GIF89a` is pdf or gif even
 * though those prefixes are also plain text. Anything else is txt only when the
 * whole body is valid UTF-8 with no NUL byte; otherwise the type is unknown
 * (svg and html have no allowed signature and are caught by the extension rule
 * in `validateAttachment`).
 */
export function sniffAttachmentType(bytes: Uint8Array): AttachmentType | null {
  if (startsWith(bytes, PNG_SIGNATURE)) return 'png';
  if (startsWith(bytes, JPEG_SIGNATURE)) return 'jpeg';
  if (startsWith(bytes, GIF87_SIGNATURE) || startsWith(bytes, GIF89_SIGNATURE)) return 'gif';
  if (startsWith(bytes, RIFF_SIGNATURE) && startsWith(bytes, WEBP_SIGNATURE, 8)) return 'webp';
  if (startsWith(bytes, PDF_SIGNATURE)) return 'pdf';
  if (isUtf8TextWithoutNul(bytes)) return 'txt';
  return null;
}

/** True for a character removed from display names. */
function isUnsafeNameChar(ch: string): boolean {
  if (ch === '/' || ch === '\\') return true;
  const cp = ch.codePointAt(0)!;
  // C0 controls, DEL, C1 controls.
  if (cp <= 0x1f || (cp >= 0x7f && cp <= 0x9f)) return true;
  // Bidirectional controls, which can disguise an extension ("gnp.exe").
  if (cp === 0x061c || cp === 0x200e || cp === 0x200f) return true;
  if ((cp >= 0x202a && cp <= 0x202e) || (cp >= 0x2066 && cp <= 0x2069)) return true;
  // Lone surrogates (a paired surrogate arrives as one code point here).
  if (cp >= 0xd800 && cp <= 0xdfff) return true;
  return false;
}

/**
 * Display name for an Attachment (Req 54.3): path separators, control
 * characters, bidi controls, and lone surrogates are removed, surrounding
 * whitespace is trimmed, and the result is limited to 100 characters (code
 * points). When the name is too long, the stem is cut and the final extension
 * is kept, so truncation never changes the extension. An empty result becomes
 * "file".
 */
export function sanitizeAttachmentName(name: string): string {
  const max = ATTACHMENT_LIMITS.maxNameLength;
  const chars = Array.from(name)
    .filter((ch) => !isUnsafeNameChar(ch))
    .join('')
    .trim();
  const points = Array.from(chars);
  if (points.length === 0) return FALLBACK_ATTACHMENT_NAME;
  if (points.length <= max) return chars;

  const dot = points.lastIndexOf('.');
  const suffixLength = dot >= 0 ? points.length - dot : 0;
  if (dot > 0 && suffixLength < max) {
    return points.slice(0, max - suffixLength).join('') + points.slice(dot).join('');
  }
  return points.slice(0, max).join('');
}

/** Lower-cased text after the last dot, or null when the name has no dot. */
function extensionOf(name: string): string | null {
  const dot = name.lastIndexOf('.');
  return dot < 0 ? null : name.slice(dot + 1).toLowerCase();
}

export interface AttachmentInput {
  /** The client's filename (for example from the `X-Attachment-Name` header). */
  name: string;
  /** Byte length of the upload. */
  size: number;
  /** The whole upload body. */
  bytes: Uint8Array;
}

export interface ValidAttachment {
  /** Sanitized display name. */
  name: string;
  /** Type detected from the bytes. */
  type: AttachmentType;
  /** Content type to store and serve, derived from `type`. */
  contentType: string;
}

/**
 * Accepts an upload only when its size is 1 to 2,097,152 bytes, its bytes
 * identify an allowed type, and the sanitized name's extension is one of that
 * type's extensions. Errors name the first failing field, checked in the order
 * size, bytes, name.
 */
export function validateAttachment(input: AttachmentInput): Result<ValidAttachment> {
  const { size, bytes } = input;
  if (!Number.isInteger(size) || size < 1 || size > ATTACHMENT_LIMITS.maxBytes) {
    return err('size', 'An attachment must be between 1 byte and 2 MiB.');
  }
  const type = sniffAttachmentType(bytes);
  if (type === null) {
    return err('bytes', 'Only png, jpeg, gif, webp, pdf, and txt files can be attached.');
  }
  const name = sanitizeAttachmentName(input.name);
  const ext = extensionOf(name);
  const allowed = ATTACHMENT_EXTENSIONS[type];
  if (ext === null || !allowed.includes(ext)) {
    const list = allowed.map((e) => `.${e}`).join(' or ');
    return err('name', `This file's contents are ${type}, so its name must end in ${list}.`);
  }
  return ok({ name, type, contentType: ATTACHMENT_CONTENT_TYPES[type] });
}
