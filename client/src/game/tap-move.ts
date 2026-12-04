/**
 * Whether a tap or click on the World walks there (Req 62.1). On touch-only devices in
 * Joystick mode the finger drives the floating Joystick, so a touch on the World walks only
 * when it lands on an Interactive_Object or an Avatar, as before. Everywhere else (Tap to
 * move mode, mouse and pen input, laptops) every tap or click walks, as today.
 */
import type { MapObject, Tile } from '@hollowmere/shared';
import type { MovementSetting } from '../settings';

export interface TapInput {
  touchOnly: boolean;
  mode: MovementSetting;
  /** The press came from a finger. */
  wasTouch: boolean;
  tile: Tile;
  objects: readonly MapObject[];
  /** Tiles that Avatars are drawn on. */
  avatarTiles: readonly Tile[];
}

const onObject = (t: Tile, o: MapObject): boolean =>
  t.col >= o.col && t.col < o.col + o.w && t.row >= o.row && t.row < o.row + o.h;

export function tapWalks(input: TapInput): boolean {
  if (!input.touchOnly || input.mode !== 'joystick' || !input.wasTouch) return true;
  const { tile } = input;
  return (
    input.objects.some((o) => onObject(tile, o)) ||
    input.avatarTiles.some((a) => a.col === tile.col && a.row === tile.row)
  );
}
