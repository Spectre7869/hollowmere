/**
 * Joins the SpaceRoom with the Colyseus SDK. By default the SDK is reached on the page's own
 * origin under `COLYSEUS_PATH` (the Vite dev server or the CDN routes it to the World_Server,
 * HTTP and WebSocket alike), so the browser sends the `hollowmere_session` cookie and an
 * allowed `Origin` with the WebSocket upgrade, which is how the room authenticates the join.
 * A build with `VITE_WORLD_SERVER_URL` uses that origin instead (see `server-url.ts`).
 */
import { Client, type Room } from '@colyseus/sdk';
import { SPACE_ROOM_NAME } from '@hollowmere/shared';
import { colyseusEndpoint } from './server-url';
import type { RoomLike } from './space-connection';

/** Wraps an SDK room in the narrow interface `SpaceConnection` uses. */
export function toRoomLike(room: Room): RoomLike {
  return {
    get state() {
      return room.state as unknown;
    },
    onStateChange: (callback) => {
      room.onStateChange(callback);
    },
    onMessage: (type, callback) => room.onMessage(type, callback as (payload: unknown) => void),
    send: (type, payload) => room.send(type, payload),
    leave: (consented) => room.leave(consented),
    onLeave: (callback) => {
      room.onLeave(callback);
    },
    onDrop: (callback) => {
      room.onDrop(callback);
    },
    onReconnect: (callback) => {
      room.onReconnect(callback);
    },
  };
}

/** Joins (or creates) the SpaceRoom for `spaceId`. */
export async function joinSpaceRoom(spaceId: string): Promise<RoomLike> {
  const client = new Client(colyseusEndpoint());
  const room = await client.joinOrCreate(SPACE_ROOM_NAME, { spaceId });
  return toRoomLike(room);
}
