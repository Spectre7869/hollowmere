import Phaser from 'phaser';
import type { AssetLoader } from '../assets/asset-loader';
import { bus } from '../bus';
import { loadWorldData, OFFICE_MAP_PATH } from './world-data';
import { WORLD_SCENE_KEY, type WorldSceneData } from './world-scene';

/**
 * First scene: fetches the office Map_File and tile index through the asset allowlist,
 * parses them with the shared Map_Loader, and hands them to the World scene.
 */
export class BootScene extends Phaser.Scene {
  constructor(private readonly assets: AssetLoader) {
    super('boot');
  }

  create(): void {
    void loadWorldData(this.assets).then((result) => {
      if (!result.ok) {
        bus.emit('asset:error', {
          kind: 'map',
          path: OFFICE_MAP_PATH,
          message: result.error.message,
        });
        return;
      }
      const data: WorldSceneData = { world: result.value };
      this.scene.start(WORLD_SCENE_KEY, data);
    });
  }
}
