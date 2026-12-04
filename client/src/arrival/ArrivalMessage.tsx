import { HauntedPanel } from '../ui/HauntedPanel';
import { WaxSealButton } from '../ui/WaxSealButton';

export type ArrivalErrorScreen = 'not-found' | 'access-denied' | 'join-failed' | 'load-failed';

/** Title and body for each error screen (Req 1.3, 1.4, 1.8, 1.9). */
export const ARRIVAL_MESSAGES: Readonly<
  Record<ArrivalErrorScreen, { title: string; body: string }>
> = {
  'not-found': {
    title: 'Space not found',
    body: 'This invite link does not lead to a Space. Check the link, then try again.',
  },
  'access-denied': {
    title: 'Access denied',
    body: 'You are not allowed to enter this Space.',
  },
  'join-failed': {
    title: 'Joining failed',
    body: 'Hollowmere could not start your session. Try again in a moment.',
  },
  'load-failed': {
    title: 'The Space could not be loaded',
    body: 'The Space took too long to load or a file failed to arrive. Try loading it again.',
  },
};

/** An error screen with its message and a retry action, the screen's one primary button. */
export function ArrivalMessage({
  screen,
  onRetry,
}: {
  screen: ArrivalErrorScreen;
  onRetry: () => void;
}) {
  const { title, body } = ARRIVAL_MESSAGES[screen];
  return (
    <div className="arrival-screen" role="alert" data-screen={screen}>
      <HauntedPanel title={title} titleId="arrival-message-title">
        <p className="haunted-panel__body">{body}</p>
        <WaxSealButton onClick={onRetry}>Try again</WaxSealButton>
      </HauntedPanel>
    </div>
  );
}
