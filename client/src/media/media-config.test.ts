import { describe, expect, it } from 'vitest';
import { DEV_LIVEKIT_URL, resolveLiveKitUrl } from './media-config';

describe('resolveLiveKitUrl', () => {
  it('defaults to a local LiveKit server in development only', () => {
    expect(resolveLiveKitUrl(undefined, true)).toBe(DEV_LIVEKIT_URL);
    expect(resolveLiveKitUrl('  ', true)).toBe(DEV_LIVEKIT_URL);
    expect(resolveLiveKitUrl(undefined, false)).toBeNull();
  });

  it.each(['wss://lk.example.test', 'ws://localhost:7880', 'https://lk.example.test'])(
    'accepts %s',
    (url) => expect(resolveLiveKitUrl(url, false)).toBe(url),
  );

  it.each(['ftp://lk.example.test', 'livekit', 'wss://user:pw@lk.example.test'])(
    'rejects %s',
    (url) => expect(resolveLiveKitUrl(url, true)).toBeNull(),
  );
});
