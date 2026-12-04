/**
 * Draws the Ghost_Path (Req 22.4, 28.6): `ghostly-cyan` dashes along a route on the floor,
 * each with a `ghost-glow` highlight on its top-left edge. It carries one meaning (a route
 * to the located User), so it exists only while Locate is active. One instance holds at
 * most one path: `show` replaces whatever was drawn.
 */
import Phaser from 'phaser';
import { TILE_SIZE, type Tile } from '@hollowmere/shared';
import { SYSTEM_COLORS } from './meaning-colors';

const color = (hex: string): number => Phaser.Display.Color.HexStringToColor(hex).color;

/** Pulse period in ms; Lights_On_Mode draws the path still (Req 27). */
const PULSE_MS = 1200;

export class GhostPathView {
  private readonly graphics: Phaser.GameObjects.Graphics;

  constructor(scene: Phaser.Scene, depth: number) {
    this.graphics = scene.add.graphics().setDepth(depth).setVisible(false);
  }

  /** Replaces the drawn path. `from` is the local Tile; the last route Tile is the target's. */
  show(from: Tile, route: readonly Tile[]): void {
    const g = this.graphics;
    g.clear();
    let prev = from;
    // The last Tile is the located User's; the path stops short of it.
    for (let i = 0; i < route.length - 1; i++) {
      const next = route[i]!;
      const horizontal = next.row === prev.row;
      const w = horizontal ? 12 : 6;
      const h = horizontal ? 6 : 12;
      const x = next.col * TILE_SIZE + (TILE_SIZE - w) / 2;
      const y = next.row * TILE_SIZE + (TILE_SIZE - h) / 2;
      g.fillStyle(color(SYSTEM_COLORS.glow), 1);
      g.fillRect(x, y, w, h);
      g.fillStyle(color(SYSTEM_COLORS.highlight), 1);
      g.fillRect(x, y, w, 2);
      g.fillRect(x, y + 2, 2, h - 2);
      prev = next;
    }
    g.setVisible(route.length > 1);
  }

  clear(): void {
    this.graphics.clear().setVisible(false);
  }

  /** Gentle pulse, or a steady path under Lights_On_Mode. */
  update(now: number, lightsOn: boolean): void {
    this.graphics.setAlpha(lightsOn ? 1 : 0.75 + 0.25 * Math.sin((now / PULSE_MS) * 2 * Math.PI));
  }

  destroy(): void {
    this.graphics.destroy();
  }
}
