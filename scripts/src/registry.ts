/**
 * Registry of Asset_Generator scripts, run in this order by `npm run assets`.
 * Add one entry per asset group as generator scripts are written
 * (tiles, UI chrome, icons, characters, sounds, ...).
 */
import type { AssetGenerator } from './generator';
import { charactersGenerator } from './generators/characters';
import { effectsGenerator } from './generators/effects';
import { iconsGenerator } from './generators/icons';
import { officeMapGenerator } from './generators/office-map';
import { soundsGenerator } from './generators/sounds';
import { tilesGenerator } from './generators/tiles';
import { uiChromeGenerator } from './generators/ui-chrome';

export const GENERATORS: readonly AssetGenerator[] = [
  tilesGenerator,
  uiChromeGenerator,
  iconsGenerator,
  officeMapGenerator,
  charactersGenerator,
  effectsGenerator,
  soundsGenerator,
];
