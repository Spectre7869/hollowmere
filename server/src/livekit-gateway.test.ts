import { TokenVerifier, TrackSource } from 'livekit-server-sdk';
import { describe, expect, it } from 'vitest';
import { createLiveKitGateway, liveKitApiUrl, mediaGrant, publishSources } from './livekit-gateway';

const SETTINGS = { url: 'ws://localhost:7880', apiKey: 'devkey', apiSecret: 'x'.repeat(32) };

describe('LiveKit gateway', () => {
  it('signs a join token for one room with camera and mic publishing only', async () => {
    const gateway = createLiveKitGateway(SETTINGS);
    const jwt = await gateway.createToken('space-abc', 'user-1', 'Wisp');
    expect(jwt).not.toContain(SETTINGS.apiSecret);
    const claims = await new TokenVerifier(SETTINGS.apiKey, SETTINGS.apiSecret).verify(jwt);
    expect(claims.sub).toBe('user-1');
    expect(claims.name).toBe('Wisp');
    expect(claims.video).toMatchObject({
      roomJoin: true,
      room: 'space-abc',
      canPublish: true,
      canSubscribe: true,
      canPublishData: false,
      canUpdateOwnMetadata: false,
    });
    expect(claims.video?.canPublishSources).toEqual(['camera', 'microphone']);
    expect(claims.video?.roomAdmin).toBeUndefined();
    expect(claims.exp! - claims.nbf!).toBe(6 * 60 * 60);
  });

  it('adds the screen-share sources to the token only when the User may share (Req 52.8)', async () => {
    const gateway = createLiveKitGateway(SETTINGS);
    const verifier = new TokenVerifier(SETTINGS.apiKey, SETTINGS.apiSecret);
    const member = await verifier.verify(
      await gateway.createToken('space-abc', 'user-1', 'Wisp', { canShareScreen: true }),
    );
    expect(member.video?.canPublishSources).toEqual([
      'camera',
      'microphone',
      'screen_share',
      'screen_share_audio',
    ]);
    const guest = await verifier.verify(
      await gateway.createToken('space-abc', 'user-2', 'Boo', { canShareScreen: false }),
    );
    expect(guest.video?.canPublishSources).toEqual(['camera', 'microphone']);
  });

  it('keeps every other grant field when screen sharing is allowed', () => {
    expect(mediaGrant('r', true)).toMatchObject({
      roomJoin: true,
      room: 'r',
      canPublish: true,
      canSubscribe: true,
      canPublishData: false,
      canUpdateOwnMetadata: false,
    });
    expect(publishSources(false)).toEqual([TrackSource.CAMERA, TrackSource.MICROPHONE]);
  });

  it('turns the signal URL into the HTTP API URL', () => {
    expect(liveKitApiUrl('ws://localhost:7880')).toBe('http://localhost:7880');
    expect(liveKitApiUrl('wss://lk.example.com')).toBe('https://lk.example.com');
    expect(liveKitApiUrl('https://lk.example.com/')).toBe('https://lk.example.com');
  });
});
