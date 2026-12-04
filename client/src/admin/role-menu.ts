/**
 * Which actions the Members panel offers on a row (Req 36.6, 37, 38.1, 39.8). Everything is
 * derived from the shared `canChangeRole`, `canKick`, `canBan`, and `canUnban`, so the panel
 * hides exactly what the rules forbid; the server applies the same rules and stays the
 * authority. The local User's own row, and the Owner's row, get no actions.
 */
import {
  canBan,
  canChangeRole,
  canKick,
  canUnban,
  hasPermission,
  type ClientMode,
  type SpaceRole,
} from '@hollowmere/shared';
import type { AssignableRole } from './admin-actions';

/** The Roles a row's select can offer, in display order. */
export const ASSIGNABLE_ROLES: readonly AssignableRole[] = ['ADMIN', 'MEMBER', 'GUEST'];

/** What `rowActions` needs to know about a row. */
export interface RowActionInput {
  role: SpaceRole;
  banned: boolean;
  /** True for the local User's own row. */
  isLocal: boolean;
  /** Whether the member has a Presence; a kick needs one (Req 38.5). Unknown counts as online. */
  online?: boolean;
}

export interface RowActions {
  /** Roles the select offers, empty when the Role cannot be changed. */
  roles: readonly AssignableRole[];
  kick: boolean;
  ban: boolean;
  unban: boolean;
}

const NO_ACTIONS: RowActions = { roles: [], kick: false, ban: false, unban: false };

/** The actions `localRole` may take on `row`. */
export function rowActions(localRole: SpaceRole | null, row: RowActionInput): RowActions {
  if (localRole === null || row.isLocal) return NO_ACTIONS;
  if (row.banned) {
    return { roles: [], kick: false, ban: false, unban: canUnban(localRole, row.role) };
  }
  return {
    roles: ASSIGNABLE_ROLES.filter((role) => canChangeRole(localRole, row.role, role)),
    kick: row.online !== false && canKick(localRole, row.role),
    ban: canBan(localRole, row.role),
    unban: false,
  };
}

/**
 * Whether the World chrome shows the Members control (Req 36.1, 36.2): the local Role holds
 * `members.view`, and the client is not in basic mode.
 */
export function canShowMembersControl(role: SpaceRole | null, mode: ClientMode): boolean {
  return role !== null && mode !== 'basic' && hasPermission(role, 'members.view');
}
