import { describe, expect, it } from 'vitest';
import { INVITE_CODE_PATTERN, resolveInviteCode, rotateInviteCodes } from './invite';

const A = 'A'.repeat(22);
const B = 'B-_'.repeat(7) + 'B';
const C = 'C'.repeat(22);

describe('invite codes', () => {
  const codes = new Map([
    [A, 'space-1'],
    [B, 'space-2'],
  ]);

  it('resolves a held code and returns undefined for a missing code', () => {
    expect(resolveInviteCode(codes, A)).toBe('space-1');
    expect(resolveInviteCode(codes, C)).toBeUndefined();
  });

  it('rotates a Space to a fresh code without mutating the input', () => {
    const r = rotateInviteCodes(codes, 'space-1', C);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(resolveInviteCode(r.value, C)).toBe('space-1');
    expect(resolveInviteCode(r.value, A)).toBeUndefined();
    expect(resolveInviteCode(r.value, B)).toBe('space-2');
    expect(codes.get(A)).toBe('space-1');
    expect(codes.size).toBe(2);
  });

  it('rejects a code held by another Space and returns the unchanged mapping', () => {
    const r = rotateInviteCodes(codes, 'space-1', B);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.field).toBe('inviteCode');
    expect(r.codes).toBe(codes);
  });

  it('accepts rotating to the same Space current code as a no-change result', () => {
    const r = rotateInviteCodes(codes, 'space-1', A);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.size).toBe(2);
    expect(resolveInviteCode(r.value, A)).toBe('space-1');
    expect(resolveInviteCode(r.value, B)).toBe('space-2');
  });

  it('rejects a malformed new code', () => {
    const r = rotateInviteCodes(codes, 'space-1', 'short');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.codes).toBe(codes);
  });

  it('matches the pattern only for 22 base64url characters', () => {
    expect(INVITE_CODE_PATTERN.test(A)).toBe(true);
    expect(INVITE_CODE_PATTERN.test(B)).toBe(true);
    expect(INVITE_CODE_PATTERN.test('A'.repeat(21))).toBe(false);
    expect(INVITE_CODE_PATTERN.test('A'.repeat(23))).toBe(false);
    expect(INVITE_CODE_PATTERN.test('A'.repeat(21) + '+')).toBe(false);
    expect(INVITE_CODE_PATTERN.test('A'.repeat(21) + '=')).toBe(false);
  });
});
