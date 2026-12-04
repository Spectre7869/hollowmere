import Phaser from 'phaser';
import { VOID_BLACK } from '@hollowmere/shared';
import type { AssetLoader } from '../assets/asset-loader';
import type { AvatarAssets } from '../avatar/avatar-assets';
import { BootScene } from './boot-scene';
import { WorldScene } from './world-scene';

/**
 * Creates the Phaser World_Renderer inside `parent`. Call `destroy(true)` to tear it down.
 * `avatar` is the Avatar art (part catalog and layer image cache); without it every Avatar
 * draws as the placeholder ghost.
 */
export function createGame(
  parent: HTMLElement,
  assets: AssetLoader,
  avatar: AvatarAssets | null,
): Phaser.Game {
  return new Phaser.Game({
    type: Phaser.AUTO,
    parent,
    backgroundColor: VOID_BLACK,
    pixelArt: true,
    roundPixels: true,
    scale: {
      mode: Phaser.Scale.RESIZE,
      width: parent.clientWidth || 800,
      height: parent.clientHeight || 600,
    },
    // Phaser's banner and audio are not used: sound goes through the Audio_Engine.
    banner: false,
    audio: { noAudio: true },
    // BootScene starts first and hands the parsed Map to WorldScene.
    scene: [new BootScene(assets), new WorldScene(assets, avatar)],
  });
}
