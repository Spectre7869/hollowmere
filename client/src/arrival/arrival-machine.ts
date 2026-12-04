/**
 * The arrival screen state machine (Req 1.1, 1.3–1.6, 1.8, 1.9). Pure: no timers, fetches,
 * or DOM. `ArrivalController` drives it with real side effects.
 *
 * The success path is exactly loader → customizer → mirror → world (Req 1.6). The loader
 * waits for both the Space assets and the session; error screens replace the loader and
 * leave only through `retry`, which starts a new load attempt. The Avatar_Customizer is
 * reachable only when both the assets and a session for this attempt are in (Req 1.5).
 */
import type { AvatarConfig } from '@hollowmere/shared';
import type { JoinedSession, JoinRejection } from './join-api';
import type { MediaSelection } from './mirror-state';

/** How long the loader may stay up before it is replaced by the load-failed screen (Req 1.8). */
export const LOAD_TIMEOUT_MS = 30_000;

export type ArrivalScreen =
  | 'loader'
  | 'customizer'
  | 'mirror'
  | 'world'
  | 'not-found'
  | 'access-denied'
  | 'join-failed'
  | 'load-failed';

/** Screens that show an error message with a retry action. */
export const ERROR_SCREENS: readonly ArrivalScreen[] = [
  'not-found',
  'access-denied',
  'join-failed',
  'load-failed',
];

/** The only order of screens on the way into the World (Req 1.6). */
export const SUCCESS_PATH: readonly ArrivalScreen[] = ['loader', 'customizer', 'mirror', 'world'];

export interface ArrivalState {
  screen: ArrivalScreen;
  /** Load attempt number; results tagged with an older attempt are ignored. */
  attempt: number;
  assetsLoaded: boolean;
  session: JoinedSession | null;
  /** Name chosen in the Avatar_Customizer, once it is done. */
  displayName: string | null;
  /** Devices and on/off states chosen on the Seance_Mirror, for the World (Req 4.8). */
  media: MediaSelection | null;
}

export type ArrivalEvent =
  | { type: 'join-succeeded'; attempt: number; session: JoinedSession }
  | { type: 'join-rejected'; attempt: number; reason: JoinRejection }
  | { type: 'assets-loaded'; attempt: number }
  | { type: 'assets-failed'; attempt: number }
  | { type: 'load-timeout'; attempt: number }
  | { type: 'retry' }
  | { type: 'customizer-done'; displayName: string; avatarConfig?: AvatarConfig }
  | { type: 'mirror-done'; media: MediaSelection };

export const initialArrivalState: ArrivalState = {
  screen: 'loader',
  attempt: 1,
  assetsLoaded: false,
  session: null,
  displayName: null,
  media: null,
};

export function isErrorScreen(screen: ArrivalScreen): boolean {
  return ERROR_SCREENS.includes(screen);
}

/** Leaves the loader for the Avatar_Customizer once both halves of the load are in. */
function settleLoader(state: ArrivalState): ArrivalState {
  return state.assetsLoaded && state.session !== null ? { ...state, screen: 'customizer' } : state;
}

export function arrivalReducer(state: ArrivalState, event: ArrivalEvent): ArrivalState {
  switch (event.type) {
    case 'retry':
      if (!isErrorScreen(state.screen)) return state;
      return { ...initialArrivalState, attempt: state.attempt + 1 };

    case 'customizer-done':
      if (state.screen !== 'customizer') return state;
      return {
        ...state,
        screen: 'mirror',
        displayName: event.displayName,
        // The saved values replace the join-time User record for the later screens (Req 3.4).
        session:
          state.session === null
            ? null
            : {
                ...state.session,
                user: {
                  ...state.session.user,
                  displayName: event.displayName,
                  avatarConfig: event.avatarConfig ?? state.session.user.avatarConfig,
                },
              },
      };

    case 'mirror-done':
      return state.screen === 'mirror' ? { ...state, screen: 'world', media: event.media } : state;

    default:
      break;
  }

  // Load results: only the current attempt counts.
  if (event.attempt !== state.attempt) return state;

  switch (event.type) {
    case 'join-succeeded':
      if (state.screen !== 'loader') return state;
      return settleLoader({ ...state, session: event.session });

    case 'join-rejected':
      // A session answer is more specific than "could not be loaded", so it replaces that too.
      if (state.screen !== 'loader' && state.screen !== 'load-failed') return state;
      return { ...state, screen: event.reason, session: null };

    case 'assets-loaded':
      if (state.screen !== 'loader') return state;
      return settleLoader({ ...state, assetsLoaded: true });

    case 'assets-failed':
      return state.screen === 'loader' ? { ...state, screen: 'load-failed' } : state;

    case 'load-timeout':
      if (state.screen !== 'loader') return state;
      // Assets still loading: load failed (Req 1.8). Assets in but no session answer:
      // the Session_Service did not respond (Req 1.9).
      return { ...state, screen: state.assetsLoaded ? 'join-failed' : 'load-failed' };
  }
}
