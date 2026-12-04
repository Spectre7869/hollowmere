/**
 * The door Knock actions in the World chrome (Req 45.1, 45.9): one "Knock on {Area}" action
 * for each Private_Area that has a Door_Tile within 1 Tile (diagonals count) of the local
 * Avatar and does not contain it. Availability comes from `knockAreasAvailable` (Property 65).
 */
import { knockAreasAvailable, type GameMap, type Tile } from '@hollowmere/shared';

export interface DoorKnockAction {
  /** The Private_Area's id as the server knows it (`inPrivateAreaId`): its name. */
  areaId: string;
  label: string;
}

/** The label of a Knock action on `areaName` (Req 45.1, 45.7). */
export function knockLabel(areaName: string): string {
  return `Knock on ${areaName}`;
}

/** The door Knock actions for an Avatar on `tile`, in the Map's Area order. */
export function doorKnockActions(map: GameMap | null, tile: Tile | null): DoorKnockAction[] {
  if (map === null || tile === null) return [];
  return knockAreasAvailable(map, tile).map((a) => ({ areaId: a.name, label: knockLabel(a.name) }));
}
