/**
 * The wave icon over a sender's Avatar for 2 s after `wave:shown` (Req 44.2): a small
 * wiggle normally, still in Lights_On_Mode (Req 44.6). One icon per sender; a new wave
 * restarts its timer. Timing comes from `quick-icons.ts`.
 */
import {
  QUICK_ICON_X,
  QUICK_ICON_Y,
  WAVE_TEXTURE_KEY,
  waveIconOffset,
  type AvatarPositions,
  type IconFactory,
  type IconSprite,
} from './quick-icons';

interface ShownWave {
  /** Local receipt time (performance.now ms), not the server's `at`. */
  receivedAt: number;
  sprite: IconSprite;
}

export class WaveIconView {
  private readonly shown = new Map<string, ShownWave>();

  constructor(private readonly createIcon: IconFactory) {}

  /** Shows (or restarts) the wave icon over `userId`, received at `now`. */
  show(userId: string, now: number): void {
    const existing = this.shown.get(userId);
    if (existing !== undefined) {
      existing.receivedAt = now;
      return;
    }
    const sprite = this.createIcon(WAVE_TEXTURE_KEY, 0);
    if (sprite === null) return;
    this.shown.set(userId, { receivedAt: now, sprite });
  }

  /**
   * Places every icon over its Avatar and removes those past 2 s or whose Avatar is gone.
   * Allocates nothing while no icon shows.
   */
  update(now: number, lightsOn: boolean, avatars: AvatarPositions): void {
    if (this.shown.size === 0) return;
    for (const [userId, wave] of this.shown) {
      const avatar = avatars.get(userId);
      const dx = waveIconOffset(now - wave.receivedAt, lightsOn);
      if (avatar === undefined || dx === null) {
        this.remove(userId);
        continue;
      }
      wave.sprite.setPosition(avatar.x + QUICK_ICON_X + dx, avatar.y + QUICK_ICON_Y);
    }
  }

  /** Removes the icon of a User whose Avatar left. */
  remove(userId: string): void {
    const wave = this.shown.get(userId);
    if (wave === undefined) return;
    wave.sprite.destroy();
    this.shown.delete(userId);
  }

  /** Number of icons showing; for tests. */
  get size(): number {
    return this.shown.size;
  }

  /** Destroys every icon (scene shutdown). */
  destroy(): void {
    for (const wave of this.shown.values()) wave.sprite.destroy();
    this.shown.clear();
  }
}
