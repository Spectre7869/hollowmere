/**
 * The Atmosphere layer (Req 27.3, 27.4, 30.3, 30.4): the ambient effects drawn over the
 * World, all faint and small so the clean pixel art stays readable.
 *
 * - Darkness: tiles whose `ambientLuminanceGrid` value is below 1 get a flat
 *   `midnight-deep` dim. In the Hollowmere Office every Area and its walls are lit, so only
 *   the moonlit Pumpkin Patch dims (to 0.8), and ceiling-lit rooms are never darkened. The
 *   Private_Area overlay (`private-area-overlay.ts`) is the only strong darkness.
 * - Halos: a small stepped glow under each candle and jack-o'-lantern whose alpha flickers
 *   within ±10% (steady in Lights_On_Mode).
 * - Embers: the `embers` texture rising and fading near those light sources.
 * - Dust: slowly drifting motes clipped to The Library and the Crypt Server Room.
 * - Rain and drifting fog: clipped to the Pumpkin Patch, faint.
 * - Bats: one slow, fading flight over the Pumpkin Patch every 75 s (none in Lights_On_Mode).
 *
 * Budget: every pool is fixed-size and created up front; each frame touches only the
 * sources and rectangles that overlap the camera view and hides everything else; the frame
 * loop allocates nothing (scratch rectangles are reused). All positions are whole pixels.
 * Mobile basic mode (Req 33.6) halves the ember pool with `particleBudget`, halves the rain,
 * fog, and dust opacity, and drops the bat flight.
 */
import Phaser from 'phaser';
import {
  ambientLuminanceGrid,
  litAreasFor,
  particleBudget,
  MIDNIGHT_DEEP,
  TILE_SIZE,
  type ClientMode,
  type GameMap,
  type LightSource,
} from '@hollowmere/shared';
import type { PixelRect } from './avatar-effects';
import {
  areaPixelRect,
  batFlightAt,
  BATS,
  COURTYARD_FOG,
  DUST,
  DUST_AREA_NAMES,
  EMBERS,
  emberAlpha,
  emberPhase,
  emberRise,
  flickerMultiplier,
  intersectInto,
  nearView,
  OUTDOOR_AREA_NAME,
  planAtmosphere,
  tileOffset,
  type AtmospherePlan,
  type BatState,
} from './atmosphere-plan';
import { ENVIRONMENT_LIGHT } from './meaning-colors';
import { dimAlphaFor } from './private-area-view';
import { tileTextureKey } from './world-data';

const color = (hex: string): number => Phaser.Display.Color.HexStringToColor(hex).color;

export const HALO_TEXTURE_KEY = 'atmosphere:halo';
export const BATS_TEXTURE_KEY = 'atmosphere:bats';
/** Strip for the bat flight: the generated `bats` Aura frames (8 × 32×32). */
export const BATS_STRIP = {
  path: 'effects/auras/bats.png',
  frameWidth: BATS.frameSize,
  frameHeight: BATS.frameSize,
} as const;

/** Most halo sprites alive at once; the office has far fewer light sources than this. */
const MAX_HALOS = 48;
const HALO_SIZE = 64;
/** Base alpha of a halo; flicker moves it by ±10% of this. */
const HALO_ALPHA = 0.8;

/** Depths the layer draws at; the caller chooses them relative to the Map layers. */
export interface AtmosphereDepths {
  /** Flat dim over lit-by-moonlight Tiles. */
  darkness: number;
  /** Halos, dust, fog, rain, embers, and bats. */
  ambient: number;
}

export interface AtmosphereOptions {
  map: GameMap;
  /** Candle, lantern, and jack-o'-lantern sources from `lightSourcesFromMap`. */
  lights: readonly LightSource[];
  depths: AtmosphereDepths;
  /** Basic mode renders at most half the particles of standard mode (Req 33.6). */
  mode?: ClientMode;
}

/** Draws a filled disc of `radius` pixels centered on (`cx`, `cy`) with hard pixel edges. */
function fillPixelDisc(
  g: Phaser.GameObjects.Graphics,
  cx: number,
  cy: number,
  radius: number,
): void {
  for (let dy = -radius; dy < radius; dy++) {
    const y = dy + 0.5;
    const half = Math.round(Math.sqrt(radius * radius - y * y));
    g.fillRect(cx - half, cy + dy, half * 2, 1);
  }
}

/** A clipped, tiling texture whose rectangle is fixed in the world. */
interface TiledEffect {
  sprite: Phaser.GameObjects.TileSprite;
  /** Where it may draw, in Map pixels. */
  area: PixelRect;
  scale: number;
  driftX: number;
  driftY: number;
}

export class AtmosphereLayer {
  private readonly scene: Phaser.Scene;
  private readonly darkness: Phaser.GameObjects.Graphics;
  private darknessLightsOn: boolean | null = null;
  private readonly halos: Phaser.GameObjects.Image[] = [];
  private readonly haloSources: LightSource[];
  private readonly embers: Phaser.GameObjects.Image[] = [];
  private readonly emberSources: LightSource[];
  private readonly maxEmbers: number;
  /** Share of the standard rain, fog, and dust opacity to draw (0.5 in basic mode). */
  private readonly density: number;
  private readonly basic: boolean;
  private readonly rain: TiledEffect | null;
  private readonly fog: TiledEffect | null;
  private readonly dust: TiledEffect[] = [];
  private readonly bat: Phaser.GameObjects.Sprite | null;
  private readonly patch: PixelRect | null;
  private plan: AtmospherePlan;
  private readonly clip: PixelRect = { x: 0, y: 0, width: 0, height: 0 };
  private readonly batState: BatState = { x: 0, y: 0, alpha: 0, frame: 0 };

  constructor(
    scene: Phaser.Scene,
    private readonly options: AtmosphereOptions,
  ) {
    this.scene = scene;
    const { depths, map, lights } = options;
    this.plan = planAtmosphere(false);
    const mode = options.mode ?? 'full';
    this.basic = mode === 'basic';
    this.maxEmbers = particleBudget(mode, EMBERS.maxSprites);
    this.density = particleBudget(mode, 100) / 100;
    this.haloSources = lights.slice(0, MAX_HALOS);
    this.emberSources = lights.filter((l) => l.kind === 'candle' || l.kind === 'jackOLantern');

    this.darkness = scene.add.graphics().setDepth(depths.darkness);
    this.makeHaloTexture();
    if (scene.textures.exists(HALO_TEXTURE_KEY)) {
      for (let i = 0; i < this.haloSources.length; i++) {
        this.halos.push(this.addImage(HALO_TEXTURE_KEY, depths.ambient));
      }
    }
    const embersKey = tileTextureKey({ id: 0, name: 'embers', image: null });
    if (scene.textures.exists(embersKey)) {
      const count = Math.min(this.maxEmbers, this.emberSources.length * EMBERS.perSource);
      for (let i = 0; i < count; i++) this.embers.push(this.addImage(embersKey, depths.ambient));
    }

    this.patch = areaPixelRect(map, OUTDOOR_AREA_NAME);
    this.rain = this.addTiled('rain', this.patch, 1, 0, 0, depths.ambient);
    this.fog = this.addTiled(
      'fog',
      this.patch,
      COURTYARD_FOG.scale,
      COURTYARD_FOG.driftX,
      COURTYARD_FOG.driftY,
      depths.ambient,
    );
    for (const name of DUST_AREA_NAMES) {
      const effect = this.addTiled(
        'dust',
        areaPixelRect(map, name),
        DUST.scale,
        DUST.driftX,
        DUST.driftY,
        depths.ambient,
      );
      if (effect !== null) this.dust.push(effect);
    }
    this.bat =
      scene.textures.exists(BATS_TEXTURE_KEY) && this.patch !== null
        ? scene.add
            .sprite(0, 0, BATS_TEXTURE_KEY, 0)
            .setOrigin(0, 0)
            .setDepth(depths.ambient)
            .setVisible(false)
        : null;
  }

  /**
   * Updates every effect for the camera `view` (Map pixels) at `now` (ms). Call every frame;
   * the plan changes the moment `lightsOn` does (Req 27.1: no reload).
   */
  update(now: number, view: PixelRect, lightsOn: boolean): void {
    if (this.plan.lightsOn !== lightsOn) this.plan = planAtmosphere(lightsOn);
    if (this.darknessLightsOn !== lightsOn) this.drawDarkness(lightsOn);
    this.updateHalos(now, view);
    this.updateEmbers(now, view);
    this.updateTiled(
      this.rain,
      now,
      view,
      (this.plan.rain?.alpha ?? 0) * this.density,
      this.plan.rain?.fallPxPerS ?? 0,
      0,
    );
    const fogDrift = this.plan.fog.driftScale;
    this.updateTiled(
      this.fog,
      now,
      view,
      this.plan.fog.alpha * this.density,
      fogDrift * COURTYARD_FOG.driftY,
      fogDrift * COURTYARD_FOG.driftX,
    );
    for (const dust of this.dust) {
      this.updateTiled(
        dust,
        now,
        view,
        this.plan.dust.alpha * this.density,
        this.plan.dust.driftScale * DUST.driftY,
        this.plan.dust.driftScale * DUST.driftX,
      );
    }
    this.updateBat(now, view);
  }

  destroy(): void {
    this.darkness.destroy();
    for (const image of [...this.halos, ...this.embers]) image.destroy();
    for (const effect of [this.rain, this.fog, ...this.dust]) effect?.sprite.destroy();
    this.bat?.destroy();
    if (this.scene.textures.exists(HALO_TEXTURE_KEY)) this.scene.textures.remove(HALO_TEXTURE_KEY);
  }

  // -------------------------------------------------------------------------

  private addImage(key: string, depth: number): Phaser.GameObjects.Image {
    return this.scene.add.image(0, 0, key).setOrigin(0, 0).setDepth(depth).setVisible(false);
  }

  /** A TileSprite of the Tile texture `name`, or null when the texture or area is missing. */
  private addTiled(
    name: string,
    area: PixelRect | null,
    scale: number,
    driftX: number,
    driftY: number,
    depth: number,
  ): TiledEffect | null {
    const key = tileTextureKey({ id: 0, name, image: null });
    if (area === null || !this.scene.textures.exists(key)) return null;
    const sprite = this.scene.add
      .tileSprite(0, 0, 1, 1, key)
      .setOrigin(0, 0)
      .setTileScale(scale)
      .setDepth(depth)
      .setVisible(false);
    return { sprite, area, scale, driftX, driftY };
  }

  /** The halo: three stepped discs in the environment-light colors, hard edges. */
  private makeHaloTexture(): void {
    if (this.scene.textures.exists(HALO_TEXTURE_KEY)) return;
    const g = this.scene.make.graphics({}, false);
    const c = HALO_SIZE / 2;
    g.fillStyle(color(ENVIRONMENT_LIGHT.halo), 0.05);
    fillPixelDisc(g, c, c, 31);
    g.fillStyle(color(ENVIRONMENT_LIGHT.halo), 0.07);
    fillPixelDisc(g, c, c, 21);
    g.fillStyle(color(ENVIRONMENT_LIGHT.haloCore), 0.1);
    fillPixelDisc(g, c, c, 11);
    g.generateTexture(HALO_TEXTURE_KEY, HALO_SIZE, HALO_SIZE);
    g.destroy();
  }

  /**
   * Redraws the flat dim: one rectangle per run of Tiles with the same luminance below 1.
   * The dim alpha puts a white Tile at exactly its `ambientLuminanceGrid` value.
   */
  private drawDarkness(lightsOn: boolean): void {
    this.darknessLightsOn = lightsOn;
    const { map, lights } = this.options;
    const grid = ambientLuminanceGrid(map, lights, litAreasFor(map), lightsOn);
    const g = this.darkness;
    g.clear();
    for (let row = 0; row < map.height; row++) {
      let col = 0;
      while (col < map.width) {
        const lum = grid[row * map.width + col] ?? 1;
        const start = col;
        while (col < map.width && (grid[row * map.width + col] ?? 1) === lum) col++;
        if (lum >= 1) continue;
        g.fillStyle(color(MIDNIGHT_DEEP), dimAlphaFor(lum, MIDNIGHT_DEEP));
        g.fillRect(start * TILE_SIZE, row * TILE_SIZE, (col - start) * TILE_SIZE, TILE_SIZE);
      }
    }
  }

  private updateHalos(now: number, view: PixelRect): void {
    const amplitude = this.plan.flickerAmplitude;
    for (let i = 0; i < this.halos.length; i++) {
      const halo = this.halos[i];
      const source = this.haloSources[i];
      if (halo === undefined || source === undefined) continue;
      const x = source.col * TILE_SIZE + TILE_SIZE / 2 - HALO_SIZE / 2;
      const y = source.row * TILE_SIZE + TILE_SIZE / 2 - HALO_SIZE / 2;
      const visible = nearView(view, x, y, HALO_SIZE, 0);
      halo.setVisible(visible);
      if (!visible) continue;
      halo.setPosition(x, y);
      halo.setAlpha(HALO_ALPHA * flickerMultiplier(now, i, amplitude === null));
    }
  }

  private updateEmbers(now: number, view: PixelRect): void {
    const lightsOn = this.plan.lightsOn;
    let used = 0;
    for (const source of this.emberSources) {
      const x = source.col * TILE_SIZE;
      const y = source.row * TILE_SIZE;
      if (!nearView(view, x, y, TILE_SIZE, EMBERS.marginPx)) continue;
      for (let k = 0; k < this.plan.embersPerSource && used < this.embers.length; k++) {
        const ember = this.embers[used++];
        if (ember === undefined) continue;
        const phase = emberPhase(now, k, lightsOn);
        ember.setPosition(x, y - 6 - emberRise(phase));
        ember.setAlpha(emberAlpha(phase));
        ember.setVisible(true);
      }
    }
    for (let i = used; i < this.embers.length; i++) this.embers[i]?.setVisible(false);
  }

  /**
   * Places a tiling effect over the part of its area inside `view`, with the texture fixed
   * to the world and moving by (`driftX`, `driftY`) px/s. Hidden when nothing overlaps.
   */
  private updateTiled(
    effect: TiledEffect | null,
    now: number,
    view: PixelRect,
    alpha: number,
    driftY: number,
    driftX: number,
  ): void {
    if (effect === null) return;
    const clip = this.clip;
    if (alpha <= 0 || !intersectInto(effect.area, view, clip)) {
      effect.sprite.setVisible(false);
      return;
    }
    const x = Math.floor(clip.x);
    const y = Math.floor(clip.y);
    const w = Math.ceil(clip.x + clip.width) - x;
    const h = Math.ceil(clip.y + clip.height) - y;
    const sprite = effect.sprite;
    if (sprite.width !== w || sprite.height !== h) sprite.setSize(w, h);
    sprite.setPosition(x, y);
    sprite.setAlpha(alpha);
    sprite.setTilePosition(
      tileOffset(x / effect.scale, now, driftX / effect.scale),
      tileOffset(y / effect.scale, now, driftY / effect.scale),
    );
    sprite.setVisible(true);
  }

  private updateBat(now: number, view: PixelRect): void {
    const bat = this.bat;
    const patch = this.patch;
    if (bat === null || patch === null) return;
    const state = this.batState;
    const flying = this.plan.bats && !this.basic && batFlightAt(now, patch, state);
    if (!flying || !nearView(view, state.x, state.y, BATS.frameSize, 0)) {
      bat.setVisible(false);
      return;
    }
    bat.setPosition(state.x, state.y);
    bat.setAlpha(state.alpha);
    bat.setFrame(state.frame);
    bat.setVisible(true);
  }
}
