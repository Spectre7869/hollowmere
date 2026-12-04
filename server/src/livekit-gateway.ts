/**
 * The production `LiveKitGateway`, built on the official `livekit-server-sdk`.
 *
 * Tokens: identity is the User id, the room is the Space's LiveKit room, and the grant
 * lets the User publish only a camera and a microphone (plus a screen share when the
 * User's Role holds `screen.share`, Req 52.8) and subscribe. Subscriptions are
 * not granted by the token: the client connects with `autoSubscribe: false` (a client
 * connect option; the token cannot set it) and the Media_Service subscribes each User
 * through `updateSubscriptions`. The User cannot change its own metadata, publish data,
 * or administer the room.
 */
import {
  AccessToken,
  ParticipantInfo_State,
  RoomServiceClient,
  ServerError,
  TrackSource,
  type VideoGrant,
} from 'livekit-server-sdk';
import type { LiveKitGateway, ListedParticipant } from './media-service';

/** Join tokens expire after this; LiveKit refreshes the token of a connected participant. */
export const MEDIA_TOKEN_TTL = '6h';
/** Per-request timeout in seconds, so a slow LiveKit cannot hold calls past the 2 s goal. */
export const LIVEKIT_REQUEST_TIMEOUT_S = 2;

export interface LiveKitSettings {
  url: string;
  apiKey: string;
  apiSecret: string;
}

/**
 * The sources a User may publish: camera and microphone always, screen share (video and
 * its audio variant) only when `canShareScreen` (Req 52.8).
 */
export function publishSources(canShareScreen: boolean): TrackSource[] {
  return canShareScreen
    ? [
        TrackSource.CAMERA,
        TrackSource.MICROPHONE,
        TrackSource.SCREEN_SHARE,
        TrackSource.SCREEN_SHARE_AUDIO,
      ]
    : [TrackSource.CAMERA, TrackSource.MICROPHONE];
}

/** The grant of a Hollowmere media token for one LiveKit room. */
export function mediaGrant(room: string, canShareScreen = false): VideoGrant {
  return {
    roomJoin: true,
    room,
    canPublish: true,
    canPublishSources: publishSources(canShareScreen),
    canSubscribe: true,
    canPublishData: false,
    canUpdateOwnMetadata: false,
  };
}

/** True for the two screen-share track sources. */
function isScreenSource(source: TrackSource): boolean {
  return source === TrackSource.SCREEN_SHARE || source === TrackSource.SCREEN_SHARE_AUDIO;
}

/** The RoomService API is HTTP(S); LIVEKIT_URL may be the ws:// or wss:// signal URL. */
export function liveKitApiUrl(url: string): string {
  const parsed = new URL(url);
  if (parsed.protocol === 'ws:') parsed.protocol = 'http:';
  else if (parsed.protocol === 'wss:') parsed.protocol = 'https:';
  return parsed.toString().replace(/\/$/, '');
}

export function createLiveKitGateway(settings: LiveKitSettings): LiveKitGateway {
  const rooms = new RoomServiceClient(
    liveKitApiUrl(settings.url),
    settings.apiKey,
    settings.apiSecret,
    { requestTimeout: LIVEKIT_REQUEST_TIMEOUT_S },
  );
  return {
    async createToken(room, identity, name, opts) {
      const token = new AccessToken(settings.apiKey, settings.apiSecret, {
        identity,
        name,
        ttl: MEDIA_TOKEN_TTL,
      });
      token.addGrant(mediaGrant(room, opts?.canShareScreen === true));
      return token.toJwt();
    },
    async listParticipants(room): Promise<ListedParticipant[]> {
      let participants;
      try {
        participants = await rooms.listParticipants(room);
      } catch (error) {
        // LiveKit creates the room when its first participant connects.
        if (isNotFound(error)) return [];
        throw error;
      }
      return participants
        .filter((p) => p.state !== ParticipantInfo_State.DISCONNECTED)
        .map((p) => ({
          identity: p.identity,
          sid: p.sid,
          trackSids: p.tracks.map((t) => t.sid),
          screenTrackSids: p.tracks.filter((t) => isScreenSource(t.source)).map((t) => t.sid),
        }));
    },
    async setScreenSharePermission(room, identity, allowed) {
      try {
        // Permissions are replaced as a whole, so restate the rest of the token's grant.
        // LiveKit unpublishes a source that is no longer allowed, which ends an active share.
        await rooms.updateParticipant(room, identity, {
          permission: {
            canSubscribe: true,
            canPublish: true,
            canPublishData: false,
            canUpdateMetadata: false,
            canPublishSources: publishSources(allowed),
          },
        });
      } catch (error) {
        // Not connected to LiveKit yet: nothing to change, the Media_Service reapplies on connect.
        if (!isNotFound(error)) throw error;
      }
    },
    updateSubscriptions(room, identity, trackSids, subscribe) {
      return rooms.updateSubscriptions(room, identity, trackSids, subscribe);
    },
    async removeParticipant(room, identity) {
      try {
        await rooms.removeParticipant(room, identity);
      } catch (error) {
        // Already gone: its calls are closed.
        if (!isNotFound(error)) throw error;
      }
    },
  };
}

function isNotFound(error: unknown): boolean {
  if (!(error instanceof ServerError)) return false;
  return error.code === 'not_found' || error.status === 404;
}
