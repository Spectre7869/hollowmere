import { describe, expect, it } from 'vitest';
import {
  CHAT_BODY_MAX_LENGTH,
  CHAT_BODY_RULE_MESSAGE,
  CHAT_RATE_LIMIT,
  chatRateCheck,
  dmAllowed,
  INITIAL_CHAT_RATE,
  type ChatRateState,
  nearbyRecipients,
  sortByCreatedAt,
  validateChatBody,
  type Member,
} from './chat';
import type { Presence } from './proximity';

const R = 3.5;

function at(userId: string, col: number, row: number, extra: Partial<Presence> = {}): Presence {
  return { userId, col, row, status: 'available', ...extra };
}

describe('nearbyRecipients', () => {
  it('outside: includes the sender and outside Users within the radius, inclusive', () => {
    const sender = at('a', 0, 0);
    const all = [
      sender,
      at('b', 3, 0), // 3
      at('c', 2, 2), // ~2.83
      at('d', 4, 0), // 4, too far
      at('e', 1, 0, { inPrivateAreaId: 'library' }), // close but inside a Private_Area
    ];
    expect(nearbyRecipients(sender, all, R)).toEqual(['a', 'b', 'c']);
  });

  it('outside: a User exactly at the radius is included', () => {
    const sender = at('a', 0, 0);
    expect(nearbyRecipients(sender, [at('b', 3, 0), at('c', 3, 1)], 3)).toEqual(['a', 'b']);
  });

  it('outside: treats "" and null inPrivateAreaId as outside', () => {
    const sender = at('a', 0, 0, { inPrivateAreaId: '' });
    const all = [sender, at('b', 1, 0, { inPrivateAreaId: null }), at('c', 2, 0)];
    expect(nearbyRecipients(sender, all, R)).toEqual(['a', 'b', 'c']);
  });

  it('inside: includes every User in the same Private_Area regardless of distance', () => {
    const sender = at('m', 0, 0, { inPrivateAreaId: 'library' });
    const all = [
      sender,
      at('z', 40, 40, { inPrivateAreaId: 'library' }),
      at('b', 1, 0, { inPrivateAreaId: 'focus' }),
      at('c', 1, 0),
    ];
    expect(nearbyRecipients(sender, all, R)).toEqual(['m', 'z']);
  });

  it('always includes the sender, even when absent from the list, and ignores DND', () => {
    const sender = at('a', 0, 0, { status: 'dnd' });
    expect(nearbyRecipients(sender, [at('b', 1, 1, { status: 'dnd' })], R)).toEqual(['a', 'b']);
  });

  it('excludes Users on a different Map and deduplicates ids', () => {
    const sender = at('a', 0, 0, { mapId: 'office' });
    const all = [
      at('b', 1, 0, { mapId: 'crypt' }),
      at('c', 1, 0, { mapId: 'office' }),
      at('c', 1, 0, { mapId: 'office' }),
    ];
    expect(nearbyRecipients(sender, all, R)).toEqual(['a', 'c']);
  });
});

describe('dmAllowed', () => {
  const sender: Member = { spaceId: 's1', userId: 'a', banned: false };

  it('allows a non-banned member of the same Space', () => {
    expect(dmAllowed(sender, { spaceId: 's1', userId: 'b', banned: false })).toBe(true);
  });

  it('rejects a missing, banned, or other-Space recipient', () => {
    expect(dmAllowed(sender, null)).toBe(false);
    expect(dmAllowed(sender, { spaceId: 's1', userId: 'b', banned: true })).toBe(false);
    expect(dmAllowed(sender, { spaceId: 's2', userId: 'b', banned: false })).toBe(false);
  });

  it('rejects a banned sender', () => {
    expect(
      dmAllowed({ ...sender, banned: true }, { spaceId: 's1', userId: 'b', banned: false }),
    ).toBe(false);
  });
});

describe('validateChatBody', () => {
  const rejected = { ok: false, error: { field: 'body', message: CHAT_BODY_RULE_MESSAGE } };

  it('accepts 1 and 2000 characters and returns the body unchanged', () => {
    expect(validateChatBody('x')).toEqual({ ok: true, value: 'x' });
    const max = 'y'.repeat(CHAT_BODY_MAX_LENGTH);
    expect(validateChatBody(max)).toEqual({ ok: true, value: max });
    expect(validateChatBody('  hi  ')).toEqual({ ok: true, value: '  hi  ' });
  });

  it('rejects empty, whitespace-only, and 2001-character bodies', () => {
    expect(validateChatBody('')).toEqual(rejected);
    expect(validateChatBody(' \t\n\u00a0\u3000')).toEqual(rejected);
    expect(validateChatBody('y'.repeat(CHAT_BODY_MAX_LENGTH + 1))).toEqual(rejected);
  });

  it('counts code points, so 2000 emoji pass and 2001 fail', () => {
    expect(validateChatBody('👻'.repeat(2000)).ok).toBe(true);
    expect(validateChatBody('👻'.repeat(2001)).ok).toBe(false);
  });

  it('keeps markup literally', () => {
    expect(validateChatBody('<script>x</script>')).toEqual({
      ok: true,
      value: '<script>x</script>',
    });
  });
});

describe('sortByCreatedAt', () => {
  it('orders oldest first, breaks ties by id, and does not mutate the input', () => {
    const input = [
      { id: 'c', createdAt: 20 },
      { id: 'b', createdAt: 10 },
      { id: 'a', createdAt: 20 },
      { id: 'd', createdAt: 5 },
    ];
    const copy = [...input];
    expect(sortByCreatedAt(input).map((m) => m.id)).toEqual(['d', 'b', 'a', 'c']);
    expect(input).toEqual(copy);
  });

  it('accepts Date timestamps', () => {
    const msgs = [
      { id: 'x', createdAt: new Date(2000) },
      { id: 'y', createdAt: new Date(1000) },
    ];
    expect(sortByCreatedAt(msgs).map((m) => m.id)).toEqual(['y', 'x']);
  });
});

describe('chatRateCheck', () => {
  it('allows 5 sends in 2 s, refuses the 6th, and allows again once the oldest leaves the window', () => {
    let state: ChatRateState = INITIAL_CHAT_RATE;
    for (let i = 0; i < CHAT_RATE_LIMIT.max; i++) {
      const step = chatRateCheck(state, 1000 + i * 100);
      expect(step.allowed).toBe(true);
      state = step.state;
    }
    const refused = chatRateCheck(state, 1500);
    expect(refused.allowed).toBe(false);
    // A refused send is not recorded.
    expect(refused.state).toEqual([1000, 1100, 1200, 1300, 1400]);
    expect(chatRateCheck(refused.state, 2999).allowed).toBe(false);
    // At 3000 the send at 1000 is exactly windowMs old and no longer counts.
    const later = chatRateCheck(refused.state, 3000);
    expect(later.allowed).toBe(true);
    expect(later.state).toEqual([1100, 1200, 1300, 1400, 3000]);
  });

  it('does not modify the input state', () => {
    const state: ChatRateState = [10];
    chatRateCheck(state, 20);
    expect(state).toEqual([10]);
  });
});
