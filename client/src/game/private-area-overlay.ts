/**
 * The Private_Area outside overlay (Req 18.5): while the local User is inside a
 * Private_Area, everything outside its lit Tiles (see `private-area-view.ts`) is dimmed in
 * `midnight-deep` and covered by drifting fog, fading in and out over 300 ms.
 *
 * It is one container (a flat dim rectangle plus fog TileSprites over the whole Map) with a
 * stencil geometry mask of the outside rectangles, drawn above the Avatar, above-avatar,
 * and effects layers, so outside Avatars and effects darken too, and below the invalid
 * marker and the name tags, so names stay readable (Req 10.3, 12.2). The lit room and the
 * Avatars in it are untouched.
 *
 * Fog-blur: a real Gaussian blur of only the outside world would need the tile and Avatar
 * layers drawn a second time into a render texture every frame and blurred there (camera
 * `postFX` blur would blur the lit room and its Avatars too). The generated soft fog at
 * two scales over the dim gives the blurred, hazy look at the cost of three quads and a
 * stencil, well inside the frame budget.
 */
import Phaser from 'phaser';
import { TILE_SIZE, type GameMap } from '@hollowmere/shared';
import {
  FADE_HIDDEN,
  fadeLevel,
  fadeTo,
  FOG_LAYERS,
  litTiles,
  outsideRects,
  overlayStyle,
  privateAreaNamed,
  type FadeState,
} from './private-area-view';

const color = (hex: string): number => Phaser.Display.Color.HexStringToColor(hex).color;

export class PrivateAreaOverlay {
  private readonly container: Phaser.GameObjects.Container;
  private readonly dim: Phaser.GameObjects.Rectangle;
  private readonly fog: Phaser.GameObjects.TileSprite[] = [];
  private readonly maskShape: Phaser.GameObjects.Graphics;
  /** The Private_Area the mask is drawn for; kept while fading out. */
  private maskAreaId = '';
  private fade: FadeState = FADE_HIDDEN;

  constructor(
    scene: Phaser.Scene,
    private readonly map: GameMap,
    depth: number,
    /** Texture key of `tiles/effects/fog.png`; without it the overlay is the dim only. */
    fogTexture: string,
  ) {
    const width = map.width * TILE_SIZE;
    const height = map.height * TILE_SIZE;
    this.dim = scene.add.rectangle(0, 0, width, height).setOrigin(0, 0);
    const children: Phaser.GameObjects.GameObject[] = [this.dim];
    if (scene.textures.exists(fogTexture)) {
      for (const layer of FOG_LAYERS) {
        const sprite = scene.add
          .tileSprite(0, 0, width, height, fogTexture)
          .setOrigin(0, 0)
          .setTileScale(layer.scale);
        this.fog.push(sprite);
        children.push(sprite);
      }
    }
    this.container = scene.add.container(0, 0, children).setDepth(depth).setVisible(false);
    // Not on the display list: it only shapes the stencil, in world coordinates.
    this.maskShape = scene.make.graphics({}, false);
    this.container.setMask(this.maskShape.createGeometryMask());
  }

  /** Draws the overlay for the local Presence's `inPrivateAreaId` at `now` (ms). */
  update(areaId: string, lightsOnMode: boolean, now: number): void {
    const area = privateAreaNamed(this.map, areaId);
    this.fade = fadeTo(this.fade, area === null ? 0 : 1, now);
    if (area !== null && area.name !== this.maskAreaId) {
      this.maskAreaId = area.name;
      this.drawMask(litTiles(this.map, area));
    }
    const level = fadeLevel(this.fade, now);
    this.container.setVisible(level > 0);
    if (level <= 0) return;
    this.container.setAlpha(level);
    const style = overlayStyle(lightsOnMode);
    this.dim.setFillStyle(color(style.dimColor), style.dimAlpha);
    FOG_LAYERS.forEach((layer, i) => {
      const sprite = this.fog[i];
      if (sprite === undefined) return;
      sprite.setAlpha(style.fogAlpha);
      if (!style.fogDrift) return;
      sprite.setTilePosition((now / 1000) * layer.driftX, (now / 1000) * layer.driftY);
    });
  }

  destroy(): void {
    this.container.clearMask(true);
    this.container.destroy();
    this.maskShape.destroy();
  }

  private drawMask(lit: readonly boolean[]): void {
    const g = this.maskShape;
    g.clear();
    g.fillStyle(0xffffff, 1);
    for (const r of outsideRects(lit, this.map.width, this.map.height)) {
      g.fillRect(r.col * TILE_SIZE, r.row * TILE_SIZE, r.w * TILE_SIZE, r.h * TILE_SIZE);
    }
  }
}
