import { describe, expect, it } from 'vitest';
import { buildInviteUrl, parseCreateSpaceResponse } from './create-space';
import { DEV_DEFAULTS, withDevDefaults } from './dev-server';

describe('withDevDefaults', () => {
  it('fills every default into an empty environment', () => {
    expect(withDevDefaults({})).toMatchObject(DEV_DEFAULTS);
  });

  it('keeps values the developer already set and replaces blank ones', () => {
    const env = withDevDefaults({ HOLLOWMERE_STORE: 'postgres', LIVEKIT_URL: '  ', PORT: '3000' });
    expect(env['HOLLOWMERE_STORE']).toBe('postgres');
    expect(env['LIVEKIT_URL']).toBe(DEV_DEFAULTS['LIVEKIT_URL']);
    expect(env['PORT']).toBe('3000');
  });
});

describe('create-space helpers', () => {
  it('joins the client origin and the Invite_Link path with one slash', () => {
    expect(buildInviteUrl('http://localhost:5173/', '/s/abc')).toBe('http://localhost:5173/s/abc');
    expect(buildInviteUrl('http://localhost:5173', '/s/abc')).toBe('http://localhost:5173/s/abc');
  });

  it('reads the Invite_Link from the response and rejects other bodies', () => {
    expect(parseCreateSpaceResponse({ inviteLink: '/s/abc' })).toEqual({
      ok: true,
      value: '/s/abc',
    });
    expect(parseCreateSpaceResponse({ inviteLink: 'https://evil.example' }).ok).toBe(false);
    expect(parseCreateSpaceResponse(null).ok).toBe(false);
  });
});
