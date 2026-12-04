import { err, ok, type Result } from './result';

/**
 * Name validation shared by the Avatar_Customizer, the World_Server, and the
 * Space_Service (Req 3.6, 2.5).
 *
 * Length rule: a name is trimmed with `String.prototype.trim` (Unicode
 * whitespace and line terminators), and its length is counted in Unicode code
 * points, not UTF-16 code units. An emoji such as "👻" counts as 1 character
 * instead of 2. Code points are used instead of grapheme clusters because
 * grapheme segmentation depends on the runtime's ICU data, which can differ
 * between browsers and Node; code point counting gives the client and server
 * the same answer for every string.
 */

export const DISPLAY_NAME_MIN_LENGTH = 1;
export const DISPLAY_NAME_MAX_LENGTH = 32;
export const SPACE_NAME_MIN_LENGTH = 1;
export const SPACE_NAME_MAX_LENGTH = 64;

export const DISPLAY_NAME_RULE_MESSAGE = 'name must be 1 to 32 characters';
export const SPACE_NAME_RULE_MESSAGE = 'Space name must be 1 to 64 characters';

/** Number of Unicode code points in `s` (lone surrogates count as 1 each). */
export function codePointLength(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    // A high surrogate followed by a low surrogate is one code point.
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      const next = s.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) i++;
    }
    n++;
  }
  return n;
}

function validateTrimmedName(
  input: string,
  field: string,
  min: number,
  max: number,
  message: string,
): Result<string> {
  if (typeof input !== 'string') return err(field, message);
  const trimmed = input.trim();
  const len = codePointLength(trimmed);
  if (len < min || len > max) return err(field, message);
  return ok(trimmed);
}

/**
 * Validates an Avatar display name (Req 3.6). Accepts names whose trimmed
 * length is 1 to 32 code points and returns the trimmed name.
 */
export function validateDisplayName(name: string): Result<string> {
  return validateTrimmedName(
    name,
    'name',
    DISPLAY_NAME_MIN_LENGTH,
    DISPLAY_NAME_MAX_LENGTH,
    DISPLAY_NAME_RULE_MESSAGE,
  );
}

/**
 * Presence Status values (Req 21.1): Available, Busy ("In a trance"), Away
 * ("Wandering the halls"), and Do Not Disturb ("Sealed in a coffin").
 */
export const STATUSES = ['available', 'busy', 'away', 'dnd'] as const;
export type Status = (typeof STATUSES)[number];

/** Status every User has on entering the World (Req 21.3). */
export const DEFAULT_STATUS: Status = 'available';

const STATUS_SET: ReadonlySet<unknown> = new Set<unknown>(STATUSES);

/**
 * True when `value` is one of the 4 Status values (Req 21.6). Matching is exact:
 * no trimming or case folding, so `'Busy'` or `' busy'` are not Statuses.
 */
export function isValidStatus(value: unknown): value is Status {
  return STATUS_SET.has(value);
}

/**
 * Validates a Space name (Req 2.5). Accepts names whose trimmed length is
 * 1 to 64 code points and returns the trimmed name.
 */
export function validateSpaceName(name: string): Result<string> {
  return validateTrimmedName(
    name,
    'name',
    SPACE_NAME_MIN_LENGTH,
    SPACE_NAME_MAX_LENGTH,
    SPACE_NAME_RULE_MESSAGE,
  );
}

export const BOOKSHELF_URL_MIN_LENGTH = 1;
export const BOOKSHELF_URL_MAX_LENGTH = 2048;
export const BOOKSHELF_URL_RULE_MESSAGE =
  'bookshelf link must be an https URL of 1 to 2048 characters';

/** ASCII control characters, space, and DEL: never part of a URL as written (RFC 3986). */
// eslint-disable-next-line no-control-regex
const URL_FORBIDDEN_CHARS = /[\u0000-\u0020\u007f]/;

/**
 * Validates a Cursed_Bookshelf's configured `url` (Req 24.1, 24.5). The Link_Panel loads
 * the page only when this returns ok; otherwise it shows the unavailable message.
 *
 * - Length is counted in UTF-16 code units (`String.prototype.length`), the usual measure
 *   for URL length limits, and must be 1 to 2048. The string is not trimmed.
 * - The URL must be written as `https://` (scheme matched case-insensitively, as URL
 *   schemes are) followed by a non-empty host. Forms the browser's URL parser repairs
 *   (`https:example.com`, `https:\\example.com`) and strings containing spaces or control
 *   characters are rejected, so the URL shown in the panel header is the URL that loads.
 * - The check is a pure string check rather than the `URL` parser, so client, server, and
 *   scripts agree on every input regardless of runtime.
 *
 * Returns the URL unchanged.
 */
export function validateBookshelfUrl(url: string): Result<string> {
  const field = 'url';
  if (typeof url !== 'string') return err(field, BOOKSHELF_URL_RULE_MESSAGE);
  if (url.length < BOOKSHELF_URL_MIN_LENGTH || url.length > BOOKSHELF_URL_MAX_LENGTH) {
    return err(field, BOOKSHELF_URL_RULE_MESSAGE);
  }
  if (URL_FORBIDDEN_CHARS.test(url)) return err(field, BOOKSHELF_URL_RULE_MESSAGE);
  if (url.slice(0, 8).toLowerCase() !== 'https://') return err(field, BOOKSHELF_URL_RULE_MESSAGE);
  // Authority: up to the first path, query, or fragment delimiter (or a backslash, which
  // browsers treat as `/` in https URLs). The host is what follows any `user:pass@` and
  // precedes any `:port`.
  const rest = url.slice(8);
  const end = rest.search(/[/?#\\]/);
  const authority = end === -1 ? rest : rest.slice(0, end);
  const hostAndPort = authority.slice(authority.lastIndexOf('@') + 1);
  const host = hostAndPort.startsWith('[')
    ? hostAndPort.slice(0, hostAndPort.indexOf(']') + 1)
    : hostAndPort.split(':')[0]!;
  if (host === '' || host === '[]') return err(field, BOOKSHELF_URL_RULE_MESSAGE);
  return ok(url);
}
