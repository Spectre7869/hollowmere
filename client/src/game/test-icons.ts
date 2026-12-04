/**
 * A recording stand-in for Phaser images, so the quick-icon views can be tested without a
 * renderer. Only the drawing surface is replaced; all timing and stack logic is real.
 */
import type { IconFactory, IconSprite } from './quick-icons';

export class FakeIcon implements IconSprite {
  x = Number.NaN;
  y = Number.NaN;
  alpha = 1;
  destroyed = false;
  positions = 0;
  constructor(
    readonly texture: string,
    public frame: number,
  ) {}
  setPosition(x: number, y: number): this {
    this.x = x;
    this.y = y;
    this.positions++;
    return this;
  }
  setAlpha(alpha: number): this {
    this.alpha = alpha;
    return this;
  }
  setFrame(frame: number): this {
    this.frame = frame;
    return this;
  }
  destroy(): void {
    this.destroyed = true;
  }
}

/** A factory that records every icon it makes; `missing` textures return null. */
export function recordingFactory(missing: readonly string[] = []): {
  factory: IconFactory;
  made: FakeIcon[];
  live: () => FakeIcon[];
} {
  const made: FakeIcon[] = [];
  return {
    made,
    live: () => made.filter((i) => !i.destroyed),
    factory: (texture, frame) => {
      if (missing.includes(texture)) return null;
      const icon = new FakeIcon(texture, frame);
      made.push(icon);
      return icon;
    },
  };
}
