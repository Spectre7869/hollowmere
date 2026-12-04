import { describe, expect, it } from 'vitest';
import type { AvatarConfig } from '@hollowmere/shared';
import { PROFILE_PATH, SAVE_FAILED_MESSAGE, saveProfile } from './profile-api';

const LOOK: AvatarConfig = {
  body: 'skeleton',
  outfit: 'blazer',
  head: 'cat-ears',
  accessory: 'lanyard',
  tint: 'dusk-blue',
  aura: 'coldMist',
};

const respond = (status: number, body: unknown) =>
  (async () => new Response(JSON.stringify(body), { status })) as typeof fetch;

describe('saveProfile', () => {
  it('PUTs the name and the object-form Avatar_Config with credentials', async () => {
    const calls: [string, RequestInit][] = [];
    const doFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push([String(input), init ?? {}]);
      return new Response(
        JSON.stringify({ user: { id: 'u1', displayName: 'Bones', avatarConfig: LOOK } }),
        { status: 200 },
      );
    }) as typeof fetch;
    const result = await saveProfile('Bones', LOOK, doFetch);
    expect(result).toEqual({ ok: true, value: { displayName: 'Bones', avatarConfig: LOOK } });
    const [url, init] = calls[0]!;
    expect(url).toBe(PROFILE_PATH);
    expect(init.method).toBe('PUT');
    expect(init.credentials).toBe('include');
    expect(JSON.parse(String(init.body))).toEqual({ name: 'Bones', avatarConfig: LOOK });
  });

  it('reports storage, session, and network failures as saving failed (Req 3.13)', async () => {
    const failing = [
      respond(500, { error: { field: 'profile', message: 'Saving failed' } }),
      respond(401, { error: { field: 'session', message: 'No session' } }),
      respond(200, { nope: true }),
      (async () => {
        throw new TypeError('offline');
      }) as typeof fetch,
    ];
    for (const doFetch of failing) {
      const result = await saveProfile('Bones', LOOK, doFetch);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.message).toBe(SAVE_FAILED_MESSAGE);
    }
  });

  it('adds the rejected field detail to a 400', async () => {
    const result = await saveProfile(
      'Bones',
      LOOK,
      respond(400, { error: { field: 'avatarConfig', message: 'unknown outfit "x"' } }),
    );
    expect(result).toEqual({
      ok: false,
      error: { field: 'avatarConfig', message: `${SAVE_FAILED_MESSAGE} (unknown outfit "x")` },
    });
  });
});
