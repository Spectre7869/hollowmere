/**
 * Draws the Interaction_System (Req 23.1, 23.2, 23.4, 23.8): a faint ghostly-cyan glow on
 * every Interactive_Object at all times, and the strengthened glow plus the "Press X" hint
 * on the one object an `InteractionView` names. `show` takes that single view, so the hint
 * and the strong glow can never mark different objects.
 *
 * Glows are inset strokes inside each object's rectangle, drawn just above the objects
 * layer, so they never spill onto a neighboring wall. The hint sits above the name-tag
 * layer, so the Private_Area overlay never darkens it.
 */
import Phaser from 'phaser';
import { TILE_SIZE, type InteractionView, type MapObject } from '@hollowmere/shared';
import { NAME_TAG_FONT_FAMILY } from './avatar-labels';
import { hintPlacement, INTERACT_GLOW, PRESS_X_HINT } from './interaction';

const color = (hex: string): number => Phaser.Display.Color.HexStringToColor(hex).color;

/** Strokes an inset rectangle outline `width` px wide inside the object's pixel rect. */
function strokeInset(g: Phaser.GameObjects.Graphics, o: MapObject, width: number): void {
  const x = o.col * TILE_SIZE;
  const y = o.row * TILE_SIZE;
  const w = o.w * TILE_SIZE;
  const h = o.h * TILE_SIZE;
  g.fillRect(x, y, w, width);
  g.fillRect(x, y + h - width, w, width);
  g.fillRect(x, y + width, width, h - 2 * width);
  g.fillRect(x + w - width, y + width, width, h - 2 * width);
}

export class InteractionOverlay {
  private readonly glow: Phaser.GameObjects.Graphics;
  private readonly strong: Phaser.GameObjects.Graphics;
  private readonly hint: Phaser.GameObjects.Container;
  private readonly hintBox: Phaser.GameObjects.Graphics;
  private readonly hintText: Phaser.GameObjects.Text;
  /** The hint's tap target (Req 23.3 on touch); its pointerdown opens the panel. */
  readonly hintZone: Phaser.GameObjects.Zone;
  private readonly byId: ReadonlyMap<string, MapObject>;
  private shownId: string | null = null;

  constructor(
    scene: Phaser.Scene,
    objects: readonly MapObject[],
    private readonly mapPixelWidth: number,
    depths: { glow: number; hint: number },
    resolution: number,
    onHintTap: () => void,
  ) {
    this.byId = new Map(objects.map((o) => [o.id, o]));
    this.glow = scene.add.graphics().setDepth(depths.glow);
    const base = INTERACT_GLOW.default;
    this.glow.fillStyle(color(base.color), base.alpha);
    for (const o of objects) strokeInset(this.glow, o, base.widthPx);
    this.strong = scene.add.graphics().setDepth(depths.glow).setVisible(false);

    this.hintBox = scene.add.graphics();
    this.hintText = scene.add.text(0, 0, PRESS_X_HINT.text, {
      fontFamily: NAME_TAG_FONT_FAMILY,
      fontSize: `${PRESS_X_HINT.fontSizePx}px`,
      color: PRESS_X_HINT.ink,
    });
    this.hintText.setResolution(resolution);
    this.hintZone = scene.add.zone(0, 0, 1, 1).setOrigin(0, 0);
    this.hint = scene.add
      .container(0, 0, [this.hintBox, this.hintText, this.hintZone])
      .setDepth(depths.hint)
      .setVisible(false);
    this.layoutHint();
    this.hintZone.setInteractive({ useHandCursor: true });
    this.hintZone.on(Phaser.Input.Events.GAMEOBJECT_POINTER_DOWN, onHintTap);
  }

  /** Moves the strong glow and the hint to the view's object, or hides both (Req 23.4). */
  show(view: InteractionView): void {
    // Both fields always agree (`interactionView`); the hint id drives both drawings.
    const id = view.hintObjectId;
    if (id === this.shownId) return;
    this.shownId = id;
    const o = id === null ? undefined : this.byId.get(id);
    if (o === undefined) {
      this.strong.setVisible(false);
      this.hint.setVisible(false);
      return;
    }
    const s = INTERACT_GLOW.strong;
    const g = this.strong;
    g.clear();
    g.fillStyle(color(s.color), s.fillAlpha);
    g.fillRect(o.col * TILE_SIZE, o.row * TILE_SIZE, o.w * TILE_SIZE, o.h * TILE_SIZE);
    g.fillStyle(color(s.color), s.alpha);
    strokeInset(g, o, s.widthPx);
    g.setVisible(true);
    this.placeHint(o);
    this.hint.setVisible(true);
  }

  /** Re-renders the hint text for a new camera zoom. */
  setResolution(resolution: number): void {
    this.hintText.setResolution(resolution);
    this.layoutHint();
    const o = this.shownId === null ? undefined : this.byId.get(this.shownId);
    if (o !== undefined) this.placeHint(o);
  }

  destroy(): void {
    this.glow.destroy();
    this.strong.destroy();
    this.hint.destroy();
  }

  private hintSize(): { width: number; height: number } {
    return {
      width: Math.ceil(this.hintText.width) + 2 * PRESS_X_HINT.paddingX,
      height: Math.ceil(this.hintText.height) + 2 * PRESS_X_HINT.paddingY,
    };
  }

  private placeHint(o: MapObject): void {
    const { width, height } = this.hintSize();
    const p = hintPlacement(o, width, height, TILE_SIZE, this.mapPixelWidth);
    this.hint.setPosition(p.x, p.y);
  }

  /** Draws the label box (outline, key-shade lip, cyan fill) around the text. */
  private layoutHint(): void {
    const { width, height } = this.hintSize();
    const g = this.hintBox;
    g.clear();
    g.fillStyle(color(PRESS_X_HINT.outline), 1);
    g.fillRect(-1, -1, width + 2, height + 3);
    g.fillStyle(color(PRESS_X_HINT.keyShade), 1);
    g.fillRect(0, height, width, 1);
    g.fillStyle(color(PRESS_X_HINT.fill), 1);
    g.fillRect(0, 0, width, height);
    this.hintText.setPosition(PRESS_X_HINT.paddingX, PRESS_X_HINT.paddingY);
    // setSize also resizes the input hit area once the zone is interactive.
    this.hintZone.setSize(width + 2, height + 3);
    this.hintZone.setPosition(-1, -1);
  }
}
