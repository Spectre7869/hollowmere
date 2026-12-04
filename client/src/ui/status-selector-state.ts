/**
 * Logic for the Status selector (Req 21.1, 21.4, 21.5): the 4 options with their haunted
 * labels and icons, menu keyboard navigation, and the optimistic-versus-server Status.
 */
import { STATUSES, type Status } from '@hollowmere/shared';

export interface StatusOption {
  status: Status;
  /** The haunted label (Req 21.4); Available is shown as "Available". */
  label: string;
  /** The plain name, shown as a smaller second line so the meaning stays clear. */
  name: string;
  /** Repository path of the Asset_Generator status icon. */
  icon: string;
}

export const STATUS_OPTIONS: Readonly<Record<Status, StatusOption>> = {
  available: {
    status: 'available',
    label: 'Available',
    name: 'Free to talk',
    icon: 'icons/status-available.png',
  },
  busy: { status: 'busy', label: 'In a trance', name: 'Busy', icon: 'icons/status-busy.png' },
  away: {
    status: 'away',
    label: 'Wandering the halls',
    name: 'Away',
    icon: 'icons/status-away.png',
  },
  dnd: {
    status: 'dnd',
    label: 'Sealed in a coffin',
    name: 'Do Not Disturb',
    icon: 'icons/status-dnd.png',
  },
};

/** The 4 options in menu order. */
export const STATUS_OPTION_LIST: readonly StatusOption[] = STATUSES.map((s) => STATUS_OPTIONS[s]);

/** How long a chosen Status may stay unconfirmed before the display follows the server. */
export const STATUS_CONFIRM_TIMEOUT_MS = 2000;

/** The menu item to focus after `key`, or null when the key does not move focus. */
export function nextMenuIndex(index: number, key: string, count: number): number | null {
  if (count <= 0) return null;
  switch (key) {
    case 'ArrowDown':
      return (index + 1) % count;
    case 'ArrowUp':
      return (index - 1 + count) % count;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
}

/** What the selector shows: the server's Status, and a chosen one not yet confirmed. */
export interface StatusDisplayState {
  server: Status;
  pending: Status | null;
}

export const INITIAL_STATUS_DISPLAY: StatusDisplayState = { server: 'available', pending: null };

export type StatusDisplayAction =
  { type: 'server'; status: Status } | { type: 'choose'; status: Status } | { type: 'expire' };

export function reduceStatusDisplay(
  state: StatusDisplayState,
  action: StatusDisplayAction,
): StatusDisplayState {
  switch (action.type) {
    case 'server':
      // A Presence patch that does not carry the chosen Status yet (for example a
      // position patch) keeps the choice until it is confirmed or expires.
      return {
        server: action.status,
        pending: state.pending === action.status ? null : state.pending,
      };
    case 'choose':
      return { ...state, pending: action.status === state.server ? null : action.status };
    case 'expire':
      return { ...state, pending: null };
  }
}

/** The Status to show and mark as selected. */
export function displayedStatus(state: StatusDisplayState): Status {
  return state.pending ?? state.server;
}
