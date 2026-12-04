import { describe, expect, it, vi } from 'vitest';
import { fetchSettings, SETTINGS_LOAD_FAILED_MESSAGE, settingsPath } from './members-api';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

const failed = { ok: false, error: { field: 'settings', message: SETTINGS_LOAD_FAILED_MESSAGE } };

describe('fetchSettings (Req 40.7, 40.10)', () => {
  it('GETs the settings route with the session cookie and returns name and link', async () => {
    const doFetch = vi.fn<typeof fetch>(async () =>
      json({ name: 'Hollowmere Office', inviteLink: 'https://hm.example/s/abc' }),
    );
    const result = await fetchSettings('space 1', doFetch);
    expect(result).toEqual({
      ok: true,
      value: { name: 'Hollowmere Office', inviteLink: 'https://hm.example/s/abc' },
    });
    const [url, init] = doFetch.mock.calls[0]!;
    expect(url).toBe(settingsPath('space 1'));
    expect(url).toBe('/api/spaces/space%201/settings');
    expect(init).toMatchObject({ method: 'GET', credentials: 'include' });
  });

  it('fails with one message on a denied answer, a bad body, or a network error', async () => {
    expect(await fetchSettings('s', async () => json({ error: 'no' }, 403))).toEqual(failed);
    expect(await fetchSettings('s', async () => json({ name: 'x' }))).toEqual(failed);
    expect(await fetchSettings('s', async () => json({ name: 'x', inviteLink: '' }))).toEqual(
      failed,
    );
    expect(
      await fetchSettings('s', async () => {
        throw new TypeError('offline');
      }),
    ).toEqual(failed);
  });
});
