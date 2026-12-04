import type { SessionEnded } from '@hollowmere/shared';
import { ARRIVAL_MESSAGES } from '../arrival/ArrivalMessage';
import { HauntedPanel } from './HauntedPanel';
import { WaxSealButton } from './WaxSealButton';

/** Shown after a kick: a Space admin removed the User, and the Invite_Link works again (Req 38.6). */
export const KICKED_MESSAGE = {
  title: 'Removed from the World',
  body: 'A Space admin removed you from the World. Open the invite link again to return.',
} as const;

/**
 * The screen that replaces the World when the server ends the session (Req 38.6, 39.4).
 * A kicked User gets the Rejoin action, the one primary button, which restarts the arrival
 * from the Invite_Link. A banned User gets the access-denied message of Requirement 1.4
 * with no action, and never sees the Avatar_Customizer. The server's own text is not shown,
 * so the screen says no more than the requirements define.
 */
export function SessionEndedScreen({
  reason,
  onRejoin,
}: {
  reason: SessionEnded['reason'];
  /** Restarts the arrival from the Invite_Link (reloads the `/s/{code}` page). */
  onRejoin: () => void;
}) {
  const { title, body } = reason === 'kicked' ? KICKED_MESSAGE : ARRIVAL_MESSAGES['access-denied'];
  return (
    <div className="arrival-screen" role="alert" data-screen="session-ended" data-reason={reason}>
      <HauntedPanel title={title} titleId="session-ended-title">
        <p className="haunted-panel__body">{body}</p>
        {reason === 'kicked' && <WaxSealButton onClick={onRejoin}>Rejoin</WaxSealButton>}
      </HauntedPanel>
    </div>
  );
}

/** Restarts the arrival: reopens the current Invite_Link path through the arrival machine. */
export function rejoinFromInviteLink(): void {
  window.location.assign(window.location.pathname);
}
