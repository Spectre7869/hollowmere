import { useSyncExternalStore } from 'react';
import type { MediaSnapshot } from '../media/media-controller';
import { ROOM_CALL_ERROR_MESSAGE, ROOM_CALL_RETRY_LABEL } from '../media/room-call';

/** The parts of the media controller the room-call error uses. */
export interface RoomCallSource {
  subscribe(listener: () => void): () => void;
  getSnapshot(): MediaSnapshot;
  retryRoomCall(): void;
}

/**
 * The room-call error as a World notice letter with a secondary "Try again" button
 * (Req 18.10). It stays until the call connects, the User leaves the Private_Area, or the
 * User presses Try again; it is not a wax seal, since it is not the screen's primary action.
 */
export function RoomCallErrorView({ failed, onRetry }: { failed: boolean; onRetry(): void }) {
  if (!failed) return null;
  return (
    <div className="world-notice room-call-error" role="alert">
      <p className="world-notice__letter room-call-error__letter">
        <span>{ROOM_CALL_ERROR_MESSAGE}</span>
        <button type="button" className="haunted-button" onClick={onRetry}>
          {ROOM_CALL_RETRY_LABEL}
        </button>
      </p>
    </div>
  );
}

export function RoomCallError({ media }: { media: RoomCallSource }) {
  const snapshot = useSyncExternalStore(media.subscribe, media.getSnapshot, media.getSnapshot);
  return (
    <RoomCallErrorView failed={snapshot.roomCallFailed} onRetry={() => media.retryRoomCall()} />
  );
}
