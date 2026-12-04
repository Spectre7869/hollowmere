/**
 * Pure view model for the People_Panel (Req 21.4, 22.1, 22.2): one row per connected User
 * with the name, Avatar look, Status and haunted Status label, and Area label. The local
 * User comes first, then the others by name with the User id as a stable tiebreak.
 */
import type { Area, Status } from '@hollowmere/shared';
import { STATUS_OPTIONS } from './status-selector-state';

/** Shown when the User's Avatar is outside every named Area (corridors and doorways). */
export const NO_AREA_LABEL = 'No named area';
/** Shown for a User with an empty name. */
export const UNNAMED_PERSON = 'Visitor';

/** What the panel knows about one connected User. */
export interface PersonEntry {
  userId: string;
  name: string;
  /** The serialized Avatar_Config. */
  avatarConfig: string;
  status: Status;
  col: number;
  row: number;
  /** The Private_Area id the World_Server reports, or an empty string. */
  inPrivateAreaId: string;
}

export interface PersonRow {
  userId: string;
  name: string;
  avatarConfig: string;
  status: Status;
  statusLabel: string;
  statusIcon: string;
  areaLabel: string;
  isLocal: boolean;
  /**
   * The Private_Area to offer Knock on (Req 22.2, 45.7): the one containing this User's
   * Avatar when the local Avatar is not in it, or null. Always null on the local row.
   */
  knockAreaId: string | null;
}

/**
 * The Private_Area containing the User's Tile, by name (the `inPrivateAreaId` form), or
 * null outside every Private_Area. Before the Map has loaded, the server's id stands in.
 */
export function privateAreaFor(
  entry: Pick<PersonEntry, 'col' | 'row' | 'inPrivateAreaId'>,
  areas: readonly Area[],
): string | null {
  if (areas.length === 0) return entry.inPrivateAreaId === '' ? null : entry.inPrivateAreaId;
  const inside = areas.find(
    (a) =>
      a.type === 'private' &&
      entry.col >= a.col &&
      entry.col < a.col + a.w &&
      entry.row >= a.row &&
      entry.row < a.row + a.h,
  );
  return inside?.name ?? null;
}

/** The name of the Area containing the User's Tile, or null when there is none. */
export function areaNameFor(
  entry: Pick<PersonEntry, 'col' | 'row' | 'inPrivateAreaId'>,
  areas: readonly Area[],
): string | null {
  const inside = areas.find(
    (a) =>
      entry.col >= a.col &&
      entry.col < a.col + a.w &&
      entry.row >= a.row &&
      entry.row < a.row + a.h,
  );
  if (inside !== undefined) return inside.name;
  // Before the Map has loaded, the server's Private_Area id is still a named Area.
  return entry.inPrivateAreaId === '' ? null : entry.inPrivateAreaId;
}

function toRow(
  entry: PersonEntry,
  areas: readonly Area[],
  isLocal: boolean,
  localPrivateArea: string | null,
): PersonRow {
  const option = STATUS_OPTIONS[entry.status];
  const privateArea = isLocal ? null : privateAreaFor(entry, areas);
  return {
    userId: entry.userId,
    name: entry.name === '' ? UNNAMED_PERSON : entry.name,
    avatarConfig: entry.avatarConfig,
    status: entry.status,
    statusLabel: option.label,
    statusIcon: option.icon,
    areaLabel: areaNameFor(entry, areas) ?? NO_AREA_LABEL,
    isLocal,
    knockAreaId: privateArea !== null && privateArea !== localPrivateArea ? privateArea : null,
  };
}

/** Rows for the panel: the local User first, then the others by name, then by User id. */
export function peopleRows(
  local: PersonEntry | null,
  remotes: ReadonlyMap<string, PersonEntry>,
  areas: readonly Area[],
): PersonRow[] {
  const localPrivateArea = local === null ? null : privateAreaFor(local, areas);
  const others = [...remotes.values()]
    .filter((e) => local === null || e.userId !== local.userId)
    .map((e) => toRow(e, areas, false, localPrivateArea))
    .sort(
      (a, b) =>
        a.name.localeCompare(b.name) || (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0),
    );
  return local === null ? others : [toRow(local, areas, true, localPrivateArea), ...others];
}
