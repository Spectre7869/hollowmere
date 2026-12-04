/**
 * The name tag and status dot of one Avatar (Req 12). Layout, text, and colors come from
 * the pure `avatar-labels.ts`. The label is a container the World scene moves to the
 * Avatar's drawn position every frame, in a layer above the above-avatar and effects
 * layers, so walls, roof Tiles, and fog never hide it (Req 12.2, 12.3).
 *
 * Text is rendered at the camera zoom (`setResolution`), so its texels map 1:1 to screen
 * pixels under the integer, nearest-neighbor world zoom and stay crisp.
 */
import Phaser from 'phaser';
import { GILT_GOLD, type Status } from '@hollowmere/shared';
import { ACTIVE_COLORS } from './meaning-colors';
import {
  labelLayout,
  NAME_TAG_FONT_FAMILY,
  NAME_TAG_STYLE,
  nameTagText,
  STATUS_DOT_SIZE_PX,
  STATUS_DOT_STYLES,
  statusDotTextureKey,
} from './avatar-labels';
import { CANDLE_FLAME, CANDLE_FLAME_TEXTURE_KEY, flamePlacement } from './speaker-flame';

const color = (hex: string): number => Phaser.Display.Color.HexStringToColor(hex).color;

/** A plain static flame for when the generated strip did not load. */
function drawFallbackFlame(g: Phaser.GameObjects.Graphics): void {
  const { frameWidth: w, frameHeight: h } = CANDLE_FLAME;
  g.fillStyle(color(ACTIVE_COLORS.flameDeep), 1);
  g.fillRect(3, 0, 2, h);
  g.fillRect(1, 4, w - 2, h - 5);
  g.fillStyle(color(ACTIVE_COLORS.flame), 1);
  g.fillRect(2, 5, w - 4, h - 7);
  g.fillStyle(color(ACTIVE_COLORS.flameTip), 1);
  g.fillRect(3, 7, 2, 3);
}

export class AvatarLabelView {
  readonly container: Phaser.GameObjects.Container;
  private readonly tag: Phaser.GameObjects.Graphics;
  private readonly text: Phaser.GameObjects.Text;
  private readonly dot: Phaser.GameObjects.Image;
  /** Drawn when the status icon texture is missing (for example, it failed to load). */
  private readonly fallbackDot: Phaser.GameObjects.Graphics;
  /** The Active_Speaker candle flame over the name tag (Req 17.4, 17.6). */
  private readonly flame: Phaser.GameObjects.Image;
  /** Drawn when the flame texture is missing. */
  private readonly fallbackFlame: Phaser.GameObjects.Graphics;
  private shownName: string | null = null;
  /** The tag's fill: bone for Users, gilt-gold for Wisp's name plate (Req 63.1). */
  private fill: string = NAME_TAG_STYLE.fill;
  private shownStatus: Status | null = null;
  private shownFlame: number | null = null;

  constructor(
    private readonly scene: Phaser.Scene,
    resolution: number,
  ) {
    this.tag = scene.add.graphics();
    this.text = scene.add.text(0, 0, '', {
      fontFamily: NAME_TAG_FONT_FAMILY,
      fontSize: `${NAME_TAG_STYLE.fontSizePx}px`,
      color: NAME_TAG_STYLE.text,
    });
    this.text.setResolution(resolution);
    this.dot = scene.add.image(0, 0, '__MISSING');
    this.dot.setDisplaySize(STATUS_DOT_SIZE_PX, STATUS_DOT_SIZE_PX);
    this.fallbackDot = scene.add.graphics();
    this.flame = scene.add.image(0, 0, '__MISSING').setOrigin(0, 0).setVisible(false);
    this.fallbackFlame = scene.add.graphics().setVisible(false);
    drawFallbackFlame(this.fallbackFlame);
    this.container = scene.add.container(0, 0, [
      this.tag,
      this.text,
      this.dot,
      this.fallbackDot,
      this.flame,
      this.fallbackFlame,
    ]);
  }

  /** Shows flame frame `frame` above the name tag, or hides the flame when null. */
  setFlame(frame: number | null): void {
    if (frame === this.shownFlame) return;
    this.shownFlame = frame;
    if (frame === null) {
      this.flame.setVisible(false);
      this.fallbackFlame.setVisible(false);
      return;
    }
    const hasTexture = this.scene.textures.exists(CANDLE_FLAME_TEXTURE_KEY);
    this.flame.setVisible(hasTexture);
    this.fallbackFlame.setVisible(!hasTexture);
    if (hasTexture) this.flame.setTexture(CANDLE_FLAME_TEXTURE_KEY, frame);
  }

  /** Shows `name` (trimmed, "Guest" when empty) centered above the Avatar (Req 12.1, 12.7). */
  setName(name: string): void {
    const text = nameTagText(name);
    if (text === this.shownName) return;
    this.shownName = text;
    this.text.setText(text);
    this.layout();
  }

  /** Shows the Status color on the dot under the Avatar (Req 12.4, 12.5). */
  setStatus(status: Status): void {
    if (status === this.shownStatus) return;
    this.shownStatus = status;
    const key = statusDotTextureKey(status);
    const hasIcon = this.scene.textures.exists(key);
    this.dot.setVisible(hasIcon);
    this.fallbackDot.setVisible(!hasIcon);
    if (hasIcon) {
      this.dot.setTexture(key);
      this.dot.setDisplaySize(STATUS_DOT_SIZE_PX, STATUS_DOT_SIZE_PX);
    } else {
      this.drawFallbackDot(status);
    }
  }

  /**
   * Turns the tag into a gold name plate with no status dot, for a character who is not a
   * User (Wisp, Req 63.1).
   */
  setPlate(text: string): void {
    this.fill = GILT_GOLD;
    this.shownName = text;
    this.text.setText(text);
    this.dot.setVisible(false);
    this.fallbackDot.setVisible(false);
    this.layout();
  }

  /** Re-renders the text for a new camera zoom. */
  setResolution(resolution: number): void {
    this.text.setResolution(resolution);
    this.layout();
  }

  /** Moves the label to the Avatar whose 32×32 frame has its top-left at (`x`, `y`). */
  place(x: number, y: number): void {
    this.container.setPosition(x, y);
  }

  destroy(): void {
    this.container.destroy();
  }

  /** Positions the parts relative to the Avatar's top-left and redraws the tag box. */
  private layout(): void {
    const { tag, dot } = labelLayout(0, 0, this.text.width, this.text.height);
    const { paddingX, paddingY } = NAME_TAG_STYLE;
    this.tag.clear();
    this.tag.fillStyle(color(NAME_TAG_STYLE.outline), 1);
    this.tag.fillRect(tag.x - 1, tag.y - 1, tag.width + 2, tag.height + 2);
    this.tag.fillStyle(color(this.fill), 1);
    this.tag.fillRect(tag.x, tag.y, tag.width, tag.height);
    this.text.setPosition(tag.x + paddingX, tag.y + paddingY);
    this.dot.setPosition(dot.x, dot.y);
    this.fallbackDot.setPosition(dot.x, dot.y);
    const flame = flamePlacement(tag);
    this.flame.setPosition(flame.x, flame.y);
    this.fallbackFlame.setPosition(flame.x, flame.y);
  }

  private drawFallbackDot(status: Status): void {
    const style = STATUS_DOT_STYLES[status];
    const g = this.fallbackDot;
    g.clear();
    g.fillStyle(color(NAME_TAG_STYLE.outline), 1);
    g.fillCircle(0, 0, 6);
    g.fillStyle(color(style.ring ?? style.fill), 1);
    g.fillCircle(0, 0, 5);
    if (style.ring !== null) {
      g.fillStyle(color(style.fill), 1);
      g.fillCircle(0, 0, 4);
    }
  }
}
