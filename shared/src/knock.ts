// Knock availability (Requirement 45.1, 45.9; design Property 65).
import { doorTiles, type Area, type GameMap, type Tile } from './map';

function contains(area: Area, t: Tile): boolean {
  return (
    t.col >= area.col && t.col < area.col + area.w && t.row >= area.row && t.row < area.row + area.h
  );
}

/**
 * The Private_Areas the Avatar on `avatarTile` can knock on: those that do not
 * contain the Tile and have a Door_Tile within Chebyshev distance 1 of it
 * (diagonals count, Requirement 45.1). Returned in the Map's Area order.
 */
export function knockAreasAvailable(map: GameMap, avatarTile: Tile): Area[] {
  return map.areas.filter(
    (area) =>
      area.type === 'private' &&
      !contains(area, avatarTile) &&
      doorTiles(map, area).some(
        (d) => Math.max(Math.abs(d.col - avatarTile.col), Math.abs(d.row - avatarTile.row)) <= 1,
      ),
  );
}
