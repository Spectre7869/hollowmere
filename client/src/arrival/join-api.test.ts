import { describe, expect, it, vi } from 'vitest';
import { joinPath, joinSpace, spaceIdFromPath } from './join-api';

const okBody = {
  spaceId: 'abc',
  spaceName: 'Hollowmere Office',
  role: 'guest',
  reused: false,
  user: { id: 'u1', displayName: null, avatarConfig: null },
};

const respond = (status: number, body: unknown): typeof fetch =>
  vi.fn(async () => new Response(JSON.stringify(body), { status }));

describe('spaceIdFromPath', () => {
  it('reads the Space id from /s/{spaceId}', () => {
    expect(spaceIdFromPath('/s/abc123')).toBe('abc123');
    expect(spaceIdFromPath('/s/abc123/')).toBe('abc123');
    expect(spaceIdFromPath('/s/a%20b')).toBe('a b');
  });

  it('returns null for paths that are not Invite_Links', () => {
    for (const p of ['/', '/s/', '/s', '/x/abc', '/s/abc/def', '/s/%E0%A4%A', '/s/a%2Fb']) {
      expect(spaceIdFromPath(p)).toBeNull();
    }
  });
});

describe('joinSpace', () => {
  it('posts to the same-origin join endpoint with credentials', async () => {
    const doFetch = respond(200, okBody);
    const outcome = await joinSpace('a/b', doFetch);
    expect(doFetch).toHaveBeenCalledWith(
      joinPath('a/b'),
      expect.objectContaining({ method: 'POST', credentials: 'include' }),
    );
    expect(joinPath('a/b')).toBe('/api/join/a%2Fb');
    expect(outcome).toEqual({ kind: 'joined', session: okBody });
  });

  it('maps 404 to not-found', async () => {
    const body = { error: { field: 'spaceId', message: 'Space not found' } };
    expect(await joinSpace('x', respond(404, body))).toEqual({
      kind: 'rejected',
      reason: 'not-found',
    });
  });

  it('maps a banned 403 to access-denied and an Origin 403 to join-failed', async () => {
    const banned = { error: { field: 'access', message: 'Access denied' } };
    const origin = { error: { field: 'origin', message: 'Request origin is not allowed' } };
    expect(await joinSpace('x', respond(403, banned))).toEqual({
      kind: 'rejected',
      reason: 'access-denied',
    });
    expect(await joinSpace('x', respond(403, origin))).toEqual({
      kind: 'rejected',
      reason: 'join-failed',
    });
  });

  it('maps 500, network errors, and malformed bodies to join-failed', async () => {
    const failed = { kind: 'rejected', reason: 'join-failed' };
    const body = { error: { field: 'session', message: 'Joining failed' } };
    expect(await joinSpace('x', respond(500, body))).toEqual(failed);
    expect(
      await joinSpace(
        'x',
        vi.fn(() => Promise.reject(new TypeError('offline'))),
      ),
    ).toEqual(failed);
    expect(await joinSpace('x', respond(200, { spaceId: 'x' }))).toEqual(failed);
    const html: typeof fetch = async () => new Response('<html>', { status: 200 });
    expect(await joinSpace('x', html)).toEqual(failed);
  });
});
