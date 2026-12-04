import { describe, expect, it } from 'vitest';
import { ACTION_DENIED_MESSAGE, FORBIDDEN_MESSAGE } from '@hollowmere/shared';
import { createRateLimits } from '../rate-limits';
import {
  asObject,
  denied,
  deniedForbidden,
  idField,
  oneOfField,
  parseOrDeny,
  parsePayload,
  rateLimited,
  RATE_DENIED_MESSAGE,
  textField,
} from './context';

function sink() {
  const sent: { sessionId: string; type: string; payload: unknown }[] = [];
  return {
    sent,
    send: (sessionId: string, type: string, payload: unknown) =>
      sent.push({ sessionId, type, payload }),
  };
}

const SPEC = { userId: idField, role: oneOfField(['ADMIN', 'MEMBER'] as const) };

describe('parsePayload', () => {
  it('returns null for anything that is not a plain object', () => {
    for (const message of [null, undefined, 5, 'x', ['a'], true]) {
      expect(parsePayload(message, SPEC)).toBeNull();
      expect(asObject(message)).toBeNull();
    }
  });

  it('returns the parsed fields and drops unknown ones', () => {
    expect(parsePayload({ userId: 'u1', role: 'ADMIN', extra: 1 }, SPEC)).toEqual({
      ok: true,
      value: { userId: 'u1', role: 'ADMIN' },
    });
  });

  it('reports the first invalid field in spec order', () => {
    const both = parsePayload({ userId: 7, role: 'OWNER' }, SPEC);
    expect(both).toMatchObject({ ok: false, error: { field: 'userId' } });
    const second = parsePayload({ userId: 'u1', role: 'OWNER' }, SPEC);
    expect(second).toMatchObject({ ok: false, error: { field: 'role' } });
    expect(parsePayload({ userId: 'u1' }, SPEC)).toMatchObject({
      ok: false,
      error: { field: 'role' },
    });
  });

  it('rejects empty, wrongly typed, and over-long ids', () => {
    for (const userId of ['', 3, null, 'x'.repeat(129)]) {
      expect(parsePayload({ userId, role: 'ADMIN' }, SPEC)).toMatchObject({ ok: false });
    }
    expect(parsePayload({ userId: 'x'.repeat(128), role: 'ADMIN' }, SPEC)).toMatchObject({
      ok: true,
    });
  });

  it('textField limits the length', () => {
    const spec = { name: textField(3) };
    expect(parsePayload({ name: 'abc' }, spec)).toMatchObject({ ok: true });
    expect(parsePayload({ name: 'abcd' }, spec)).toMatchObject({ ok: false });
    expect(parsePayload({ name: '' }, spec)).toMatchObject({ ok: false });
  });
});

describe('parseOrDeny', () => {
  it('ignores a non-object without a reply', () => {
    const { sent, send } = sink();
    expect(parseOrDeny({ send }, 's1', 'admin:kick', 'nope', SPEC)).toBeNull();
    expect(sent).toEqual([]);
  });

  it('answers an invalid field with action:denied reason invalid to the requester', () => {
    const { sent, send } = sink();
    expect(parseOrDeny({ send }, 's1', 'admin:role', { userId: 'u1', role: 'x' }, SPEC)).toBeNull();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      sessionId: 's1',
      type: ACTION_DENIED_MESSAGE,
      payload: { action: 'admin:role', reason: 'invalid', field: 'role' },
    });
  });

  it('returns the value and sends nothing for a valid payload', () => {
    const { sent, send } = sink();
    expect(parseOrDeny({ send }, 's1', 'a', { userId: 'u1', role: 'MEMBER' }, SPEC)).toEqual({
      userId: 'u1',
      role: 'MEMBER',
    });
    expect(sent).toEqual([]);
  });
});

describe('denied helpers', () => {
  it('denied sends one action:denied to the requesting session only', () => {
    const { sent, send } = sink();
    denied({ send }, 's1', 'wave', 'dnd', 'Busy', { field: 'targetId' });
    expect(sent).toEqual([
      {
        sessionId: 's1',
        type: ACTION_DENIED_MESSAGE,
        payload: { action: 'wave', reason: 'dnd', message: 'Busy', field: 'targetId' },
      },
    ]);
  });

  it('deniedForbidden carries the single forbidden message and no target detail', () => {
    const { sent, send } = sink();
    deniedForbidden({ send }, 's1', 'admin:kick');
    expect(sent[0]?.payload).toEqual({
      action: 'admin:kick',
      reason: 'forbidden',
      message: FORBIDDEN_MESSAGE,
    });
  });

  it('rateLimited counts allowed requests and denies the rest with retryAfterMs', () => {
    const { sent, send } = sink();
    let t = 5_000;
    const limits = createRateLimits(() => t);
    const ctx = { send, limits };
    expect(rateLimited(ctx, 's1', 'ring', 'u1', 'ringTarget', 'u2')).toBe(false);
    t += 1_000;
    expect(rateLimited(ctx, 's1', 'ring', 'u1', 'ringTarget', 'u2')).toBe(true);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.payload).toEqual({
      action: 'ring',
      reason: 'rate',
      message: RATE_DENIED_MESSAGE,
      retryAfterMs: 29_000,
    });
  });
});
