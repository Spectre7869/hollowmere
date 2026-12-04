/**
 * The knock indicator (Req 45.3, 45.8): the three `effects/knock` frames on the Private_Area's
 * first Door_Tile in row-major order (`doorTiles(map, area)[0]`) for 3 s, or its first frame
 * only in Lights_On_Mode. The World scene calls `show` only on `knock:heard`, which the
 * World_Server sends to the Users inside the room, so only they see it. A new knock on the
 * same Area restarts the timer.
 */
import { doorTiles, TILE_SIZE, type GameMap, type Tile } from '@hollowmere/shared';
import { KNOCK_TEXTURE_KEY, knockFrameAt, type IconFactory, type IconSprite } from './quick-icons';

interface ShownKnock {
  /** Local receipt time (performance.now ms), not the server's `at`. */
  receivedAt: number;
  sprite: IconSprite;
  frame: number;
}

export class KnockIndicatorView {
  private readonly shown = new Map<string, ShownKnock>();
  /** First Door_Tile of each Private_Area, computed on first use; null when it has none. */
  private readonly doors = new Map<string, Tile | null>();

  constructor(
    private readonly map: GameMap,
    private readonly createIcon: IconFactory,
  ) {}

  /** The Tile the indicator for `areaId` (a Private_Area name) is drawn on, or null. */
  doorTile(areaId: string): Tile | null {
    let door = this.doors.get(areaId);
    if (door === undefined) {
      const area = this.map.areas.find((a) => a.type === 'private' && a.name === areaId);
      door = area === undefined ? null : (doorTiles(this.map, area)[0] ?? null);
      this.doors.set(areaId, door);
    }
    return door;
  }

  /** Shows (or restarts) the indicator for a knock on `areaId`, received at `now`. */
  show(areaId: string, now: number, lightsOn: boolean): void {
    const existing = this.shown.get(areaId);
    if (existing !== undefined) {
      existing.receivedAt = now;
      return;
    }
    const door = this.doorTile(areaId);
    if (door === null) return;
    const frame = knockFrameAt(0, lightsOn) ?? 0;
    const sprite = this.createIcon(KNOCK_TEXTURE_KEY, frame);
    if (sprite === null) return;
    sprite.setPosition(door.col * TILE_SIZE, door.row * TILE_SIZE);
    this.shown.set(areaId, { receivedAt: now, sprite, frame });
  }

  /** Advances the frames and removes indicators past 3 s. Allocates nothing while none show. */
  update(now: number, lightsOn: boolean): void {
    if (this.shown.size === 0) return;
    for (const [areaId, knock] of this.shown) {
      const frame = knockFrameAt(now - knock.receivedAt, lightsOn);
      if (frame === null) {
        knock.sprite.destroy();
        this.shown.delete(areaId);
        continue;
      }
      if (frame !== knock.frame) {
        knock.frame = frame;
        knock.sprite.setFrame(frame);
      }
    }
  }

  /** Number of indicators showing; for tests. */
  get size(): number {
    return this.shown.size;
  }

  /** Destroys every indicator (scene shutdown). */
  destroy(): void {
    for (const knock of this.shown.values()) knock.sprite.destroy();
    this.shown.clear();
  }
}
