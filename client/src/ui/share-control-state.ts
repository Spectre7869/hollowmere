/**
 * The screen share control's view model (Req 52.1, 52.3, 52.7, 52.11, 52.12, 52.13), pure.
 * The control is hidden without `screen.share` (Guests) and in basic mode, disabled with a
 * message when the browser has no `getDisplayMedia`, and while sharing it shows the
 * audience: "Sharing, visible to N" or, when N is 0 (Do Not Disturb, or nobody near),
 * "No one can see your screen right now.". Denied and cancelled starts are reported as
 * `media:notice` letters by the media controller, not here.
 *
 * No candle orange or ghostly cyan: the indicator is a `wax-red` dot on a `bone` ring.
 */
import type { ClientMode } from '@hollowmere/shared';
import { SHARE_ERROR_MESSAGES } from '../media/screen-share';

export const SHARE_ICON = 'icons/screen-share.png';
export const NO_AUDIENCE_MESSAGE = 'No one can see your screen right now.';

export type ShareControlState = 'idle' | 'starting' | 'sharing' | 'unsupported';
export type ShareAction = 'start' | 'stop';

export interface ShareControlInput {
  /** The local Role holds `screen.share`. */
  canShare: boolean;
  mode: ClientMode;
  /** The media snapshot's `sharing`, `shareStarting`, and `shareSupported`. */
  sharing: boolean;
  starting: boolean;
  supported: boolean;
  /** Users in the latest desired peer set (`media:peers`), the local User excluded. */
  audience: number;
}

export interface ShareControlView {
  state: ShareControlState;
  /** Visible text on the control. */
  text: string;
  ariaLabel: string;
  disabled: boolean;
  pressed: boolean;
  /** Show the `wax-red` sharing dot. */
  dot: boolean;
  /** What a click does; null when disabled. */
  action: ShareAction | null;
}

export const sharingText = (audience: number): string =>
  audience > 0 ? `Sharing, visible to ${audience}` : NO_AUDIENCE_MESSAGE;

/** The control for `input`, or null when it is not shown at all. */
export function shareControlView(input: ShareControlInput): ShareControlView | null {
  if (!input.canShare || input.mode === 'basic') return null;
  if (input.sharing) {
    const text = sharingText(input.audience);
    return {
      state: 'sharing',
      text,
      ariaLabel: `${text}. Stop sharing your screen.`,
      disabled: false,
      pressed: true,
      dot: true,
      action: 'stop',
    };
  }
  if (input.starting) {
    return {
      state: 'starting',
      text: 'Choosing a screen…',
      ariaLabel: 'Choosing a screen to share. Cancel.',
      disabled: false,
      pressed: false,
      dot: false,
      action: 'stop',
    };
  }
  if (!input.supported) {
    return {
      state: 'unsupported',
      text: SHARE_ERROR_MESSAGES.unsupported,
      ariaLabel: `Share screen. ${SHARE_ERROR_MESSAGES.unsupported}`,
      disabled: true,
      pressed: false,
      dot: false,
      action: null,
    };
  }
  return {
    state: 'idle',
    text: 'Share screen',
    ariaLabel: 'Share your screen.',
    disabled: false,
    pressed: false,
    dot: false,
    action: 'start',
  };
}

/** Runs a click on the control: a second click while sharing stops (Req 52.10). */
export function runShareAction(
  action: ShareAction | null,
  media: { startScreenShare(): void; stopScreenShare(): void },
): void {
  if (action === 'start') media.startScreenShare();
  else if (action === 'stop') media.stopScreenShare();
}
