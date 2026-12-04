/**
 * Draws the candies not yet found (Req 59.2): the jack-o'-lantern object tile at half size,
 * centered on its Tile, with a 1-pixel bob that Lights_On_Mode turns off. Pure placement in
 * `candyOffset`; the sprites come from an injected factory so tests need no Phaser.
 */
import { TILE_SIZE } from '@hollowmere/shared';
import type { CandyHuntSnapshot } from '../candy/candy-hunt';

export const CANDY_TEXTURE_KEY = 'candy';
/** An existing generated image, reused (no new asset). */
export const CANDY_IMAGE_PATH = 'tiles/objects/jack-o-lantern.png';
export const CANDY_SCALE = 0.5;
/** One bob up and back down takes this long. */
export const CANDY_BOB_MS = 1200;

/** The candy's vertical offset in whole pixels at `now`: 0 or -1, always 0 in Lights_On_Mode. */
export function candyOffset(now: number, lightsOn: boolean): number {
  if (lightsOn || !Number.isFinite(now)) return 0;
  return now % CANDY_BOB_MS < CANDY_BOB_MS / 2 ? -1 : 0;
}

export interface CandySprite {
  setPosition(x: number, y: number): unknown;
  destroy(): void;
}

export type CandySpriteFactory = () => CandySprite | null;

/** Keeps one sprite per candy not yet found, placed every frame. */
export class CandyView {
  private readonly sprites = new Map<string, { sprite: CandySprite; x: number; y: number }>();

  constructor(private readonly create: CandySpriteFactory) {}

  /** Matches the sprites to the Hunt: adds missing candies and removes found ones. */
  sync(snapshot: CandyHuntSnapshot): void {
    const wanted = new Map(
      snapshot.spots.filter((s) => !snapshot.found.has(s.areaName)).map((s) => [s.areaName, s]),
    );
    for (const [name, entry] of this.sprites) {
      if (wanted.has(name)) continue;
      entry.sprite.destroy();
      this.sprites.delete(name);
    }
    const size = TILE_SIZE * CANDY_SCALE;
    for (const [name, spot] of wanted) {
      if (this.sprites.has(name)) continue;
      const sprite = this.create();
      if (sprite === null) continue;
      const x = spot.tile.col * TILE_SIZE + (TILE_SIZE - size) / 2;
      const y = spot.tile.row * TILE_SIZE + (TILE_SIZE - size) / 2;
      this.sprites.set(name, { sprite, x, y });
    }
  }

  update(now: number, lightsOn: boolean): void {
    const dy = candyOffset(now, lightsOn);
    for (const { sprite, x, y } of this.sprites.values()) sprite.setPosition(x, y + dy);
  }

  /** Number of candies drawn; for tests. */
  get size(): number {
    return this.sprites.size;
  }

  destroy(): void {
    for (const { sprite } of this.sprites.values()) sprite.destroy();
    this.sprites.clear();
  }
}
