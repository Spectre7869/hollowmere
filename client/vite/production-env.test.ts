import { describe, expect, it } from 'vitest';
import {
  buildFailureMessage,
  contentSecurityPolicy,
  validateClientDeployEnv,
} from './production-env';

const LIVEKIT = 'wss://livekit.example.com';

describe('validateClientDeployEnv', () => {
  it('accepts a wss LiveKit URL with same-origin World_Server routing', () => {
    const result = validateClientDeployEnv({ VITE_LIVEKIT_URL: ` ${LIVEKIT} ` });
    expect(result).toEqual({
      ok: true,
      value: {
        worldServerOrigin: null,
        liveKitUrl: LIVEKIT,
        connectSources: ['https://livekit.example.com', 'wss://livekit.example.com'],
      },
    });
  });

  it('accepts an https LiveKit URL and a cross-origin https World_Server origin', () => {
    const result = validateClientDeployEnv({
      VITE_LIVEKIT_URL: 'https://livekit.example.com:7443',
      VITE_WORLD_SERVER_URL: 'https://api.example.com/',
    });
    expect(result).toEqual({
      ok: true,
      value: {
        worldServerOrigin: 'https://api.example.com',
        liveKitUrl: 'https://livekit.example.com:7443',
        connectSources: [
          'https://livekit.example.com:7443',
          'wss://livekit.example.com:7443',
          'https://api.example.com',
          'wss://api.example.com',
        ],
      },
    });
  });

  it('does not repeat a source when LiveKit and the World_Server share a host', () => {
    const result = validateClientDeployEnv({
      VITE_LIVEKIT_URL: 'wss://example.com',
      VITE_WORLD_SERVER_URL: 'https://example.com',
    });
    expect(result.ok && result.value.connectSources).toEqual([
      'https://example.com',
      'wss://example.com',
    ]);
  });

  it.each([undefined, '', '   '])('fails when VITE_LIVEKIT_URL is %j', (value) => {
    const result = validateClientDeployEnv({ VITE_LIVEKIT_URL: value });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.field).toBe('VITE_LIVEKIT_URL');
      expect(result.error.message).toMatch(/VITE_LIVEKIT_URL is required/);
    }
  });

  it.each([
    'ws://livekit.example.com',
    'http://livekit.example.com',
    'livekit.example.com',
    'wss://user:pw@livekit.example.com',
    'wss://livekit.example.com/?token=x',
  ])('rejects the LiveKit URL %s', (value) => {
    const result = validateClientDeployEnv({ VITE_LIVEKIT_URL: value });
    expect(result).toMatchObject({ ok: false, error: { field: 'VITE_LIVEKIT_URL' } });
  });

  it.each([
    'http://api.example.com',
    'wss://api.example.com',
    'https://api.example.com/api',
    'https://user@api.example.com',
    'not a url',
  ])('rejects the World_Server URL %s', (value) => {
    const result = validateClientDeployEnv({
      VITE_LIVEKIT_URL: LIVEKIT,
      VITE_WORLD_SERVER_URL: value,
    });
    expect(result).toMatchObject({ ok: false, error: { field: 'VITE_WORLD_SERVER_URL' } });
  });

  it('turns a failure into a build-stop message that names the variable', () => {
    const result = validateClientDeployEnv({});
    expect(!result.ok && buildFailureMessage(result.error)).toMatch(
      /^Hollowmere client production build stopped: VITE_LIVEKIT_URL is required/,
    );
  });
});

describe('contentSecurityPolicy', () => {
  const same = validateClientDeployEnv({ VITE_LIVEKIT_URL: LIVEKIT });
  if (!same.ok) throw new Error('fixture must be valid');

  it('allows only this origin plus the LiveKit host, keeping the index.html asset rules', () => {
    const policy = contentSecurityPolicy(same.value, 'header');
    expect(policy).toContain("img-src 'self' data: blob:");
    expect(policy).toContain("font-src 'self'");
    expect(policy).toContain("media-src 'self' blob:");
    // Link_Panel frames: https pages only (Req 24.1).
    expect(policy).toContain('frame-src https:;');
    expect(policy).not.toMatch(/frame-src[^;]*(http:|\*|data:|blob:)/);
    expect(policy).toContain(
      "connect-src 'self' https://livekit.example.com wss://livekit.example.com",
    );
    expect(policy).toContain("script-src 'self';");
    expect(policy).toContain("style-src 'self';");
    // Only style attributes are relaxed; nothing allows eval or inline script.
    expect(policy.match(/'unsafe-[a-z]+'/g)).toEqual(["'unsafe-inline'"]);
    expect(policy).toContain("style-src-attr 'unsafe-inline'");
    expect(policy).toContain("frame-ancestors 'none'");
  });

  it('omits frame-ancestors from the meta form, where browsers ignore it', () => {
    const meta = contentSecurityPolicy(same.value, 'meta');
    expect(meta).not.toContain('frame-ancestors');
    expect(`${meta}; frame-ancestors 'none'`).toBe(contentSecurityPolicy(same.value, 'header'));
  });
});
