import { describe, expect, it } from 'vitest';
import {
  classifyShareError,
  displayMediaSupported,
  SHARE_ERROR_MESSAGES,
  shareErrorMessage,
} from './screen-share';

const dom = (name: string, message = '') => new DOMException(message, name);

describe('classifyShareError (Req 52.3)', () => {
  it('maps a blocked capture to denied', () => {
    expect(classifyShareError(dom('NotAllowedError', 'Permission denied by system'))).toBe(
      'denied',
    );
    expect(
      classifyShareError(
        dom('NotAllowedError', 'Access to the feature "display-capture" is disallowed by policy'),
      ),
    ).toBe('denied');
    expect(classifyShareError(dom('SecurityError'))).toBe('denied');
  });

  it('maps a closed picker and an abort to cancelled', () => {
    expect(classifyShareError(dom('NotAllowedError', 'Permission denied'))).toBe('cancelled');
    expect(
      classifyShareError(
        dom('NotAllowedError', 'The request is not allowed by the user agent or the platform'),
      ),
    ).toBe('cancelled');
    expect(classifyShareError(dom('AbortError'))).toBe('cancelled');
  });

  it('maps NotFoundError, NotSupportedError, and unknown errors to their own kinds', () => {
    expect(classifyShareError(dom('NotFoundError'))).toBe('not-found');
    expect(classifyShareError(dom('NotSupportedError'))).toBe('unsupported');
    expect(classifyShareError({ name: 'DeviceUnsupportedError', message: 'x' })).toBe(
      'unsupported',
    );
    expect(classifyShareError(new Error('boom'))).toBe('failed');
    expect(classifyShareError('nope')).toBe('failed');
    expect(classifyShareError(null)).toBe('failed');
  });

  it('gives every kind a distinct message, with the Req 52.3 wording', () => {
    const messages = Object.values(SHARE_ERROR_MESSAGES);
    expect(new Set(messages).size).toBe(messages.length);
    expect(shareErrorMessage(dom('NotAllowedError', 'Permission denied by system'))).toBe(
      'Screen sharing is blocked. Allow it in your browser settings to share.',
    );
    expect(shareErrorMessage(dom('AbortError'))).toBe('Screen sharing was cancelled.');
  });
});

describe('displayMediaSupported', () => {
  it('needs a getDisplayMedia function', () => {
    expect(displayMediaSupported({ getDisplayMedia: () => undefined })).toBe(true);
    expect(displayMediaSupported({})).toBe(false);
    expect(displayMediaSupported(undefined)).toBe(false);
  });
});
