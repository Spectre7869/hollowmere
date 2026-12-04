/**
 * Detects whether a text field has keyboard focus, so movement keys typed into
 * chat or name fields never move the Avatar (Req 9.5). Takes a structural
 * element shape so it runs without a DOM in tests.
 */
export interface FocusTarget {
  tagName: string;
  isContentEditable?: boolean;
  type?: string;
}

/** Input types that do not accept typed text. */
const NON_TEXT_INPUT_TYPES = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'hidden',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
]);

export function isTextInputFocused(el: FocusTarget | null | undefined): boolean {
  if (el === null || el === undefined) return false;
  if (el.isContentEditable === true) return true;
  const tag = el.tagName.toUpperCase();
  if (tag === 'TEXTAREA') return true;
  if (tag === 'INPUT') return !NON_TEXT_INPUT_TYPES.has((el.type ?? 'text').toLowerCase());
  return false;
}
