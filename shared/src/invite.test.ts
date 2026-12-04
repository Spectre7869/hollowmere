import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { resolveInviteCode, rotateInviteCodes } from './invite';

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'.split('');
const codeArb = fc
  .array(fc.constantFrom(...B64), { minLength: 22, maxLength: 22 })
  .map((a) => a.join(''));

// Distinct Spaces, each with a distinct code, plus a Space to rotate and a new code.
const scenarioArb = fc
  .tuple(fc.uniqueArray(codeArb, { minLength: 1, maxLength: 8 }), codeArb, fc.nat())
  .map(([codes, extra, pick]) => ({
    entries: codes.map((code, i) => [code, `space-${i}`] as const),
    extra,
    target: pick % codes.length,
  }));

describe('invite rotation', () => {
  // Feature: hollowmere, Property 73: Invite rotation invalidates exactly the old code
  // **Validates: Requirements 40.3, 40.4, 40.6**
  it('Property 73: rotation replaces exactly the old code, and a held code is rejected', () => {
    fc.assert(
      fc.property(scenarioArb, ({ entries, extra, target }) => {
        const codes = new Map(entries);
        const snapshot = [...codes];
        const [oldCode, spaceId] = entries[target]!;

        if (codes.has(extra)) {
          const r = rotateInviteCodes(codes, spaceId, extra);
          if (extra === oldCode) {
            // Rotating to the Space's own current code changes nothing.
            expect(r.ok).toBe(true);
            if (r.ok) expect([...r.value].sort()).toEqual([...snapshot].sort());
          } else {
            expect(r.ok).toBe(false);
            if (!r.ok) expect([...r.codes]).toEqual(snapshot);
          }
        } else {
          const r = rotateInviteCodes(codes, spaceId, extra);
          expect(r.ok).toBe(true);
          if (!r.ok) return;
          expect(resolveInviteCode(r.value, extra)).toBe(spaceId);
          expect(resolveInviteCode(r.value, oldCode)).toBeUndefined();
          for (const [code, id] of entries) {
            if (code !== oldCode) expect(resolveInviteCode(r.value, code)).toBe(id);
          }
          expect(r.value.size).toBe(codes.size);
        }
        // The input mapping is never mutated.
        expect([...codes]).toEqual(snapshot);
      }),
      { numRuns: 200 },
    );
  });
});
