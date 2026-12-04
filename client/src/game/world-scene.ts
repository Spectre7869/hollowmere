import Phaser from 'phaser';
import {
  BONE_WHITE,
  LAYER_NAMES,
  LILAC_ASH,
  PARCHMENT,
  REACTION_ICONS,
  STATUSES,
  TILE_SIZE,
  VOID_BLACK,
  WAX_RED,
  type AvatarConfig,
  type CardinalDirection,
  interactionView,
  lightSourcesFromMap,
  type GameMap,
  type MapObject,
  type Tile,
} from '@hollowmere/shared';
import { interactionTile, interactKeyAction } from './interaction';
import { InteractionOverlay } from './interaction-view';
import type { AssetLoader } from '../assets/asset-loader';
import type { AvatarAssets } from '../avatar/avatar-assets';
import { loopFrameAt } from '../avatar/avatar-render';
import { bus, type Unsubscribe } from '../bus';
import { drawnPositions } from '../drawn-positions';
import type { PresenceUpdate } from '../net/presence';
import { AvatarSheets } from './avatar-sheets';
import {
  animationFrame,
  auraFor,
  lookFromPresence,
  sheetFrameName,
  spriteDirection,
} from './avatar-sprites';
import { computeCamera, toPhaserScroll, viewZoom, visibleWorldSize, type Size } from './camera';
import {
  MovementController,
  pointerToTile,
  STEP_MS,
  type AvatarAnimation,
} from './movement-controller';
import { queueImages, queueStrip } from './queue-assets';
import { getMode, getTouchOnly } from '../mode';
import { AtmosphereLayer, BATS_STRIP, BATS_TEXTURE_KEY } from './atmosphere';
import { LOCAL_AVATAR_HIGHLIGHT } from './meaning-colors';
import { localHighlightPixels } from './local-highlight';
import { CANDLE_FLAME, CANDLE_FLAME_TEXTURE_KEY, flameFrame } from './speaker-flame';
import { clientSettings, ghostBuddy, movementSetting, viewSetting } from '../settings';
import { tapWalks } from './tap-move';
import {
  WISP_BUBBLE_TEXT,
  WISP_ID,
  WISP_LOOK_SERIALIZED,
  WISP_NAME_PLATE,
  wispBubbleBob,
  wispMemory,
  wispObject,
  wispTile,
} from './wisp';
import { buddyPosition, buddyUnlocked, buddyVisible } from './ghost-buddy';
import { candyHunt } from '../candy/candy-hunt';
import { FORTUNE_IMAGE_PATH, FORTUNE_OBJECT_ID, FORTUNE_TEXTURE_KEY, withFortune } from './fortune';
import { CANDY_IMAGE_PATH, CANDY_SCALE, CANDY_TEXTURE_KEY, CandyView } from './candy-view';
import {
  interpolateRemote,
  placeRemote,
  receiveRemote,
  type RemoteAvatarState,
} from './remote-avatar';
import {
  createPlaceholderEffectView,
  createSpriteEffectView,
  type AvatarEffectView,
  type AvatarEffectViewFactory,
} from './avatar-effect-view';
import {
  chooseSpawnEffect,
  effectFrame,
  shouldDissolve,
  SPAWN_POSE,
  type AvatarEffect,
  type PixelRect,
} from './avatar-effects';
import { AvatarLabelView } from './avatar-label-view';
import { NAME_TAG_FONT_FAMILY, STATUS_DOT_STYLES, statusDotTextureKey } from './avatar-labels';
import { PrivateAreaOverlay } from './private-area-overlay';
import { renderOrder } from './render-order';
import { isTextInputFocused } from './text-focus';
import { GhostPathView } from './ghost-path-view';
import { KnockIndicatorView } from './knock-indicator-view';
import {
  KNOCK_STRIP,
  KNOCK_TEXTURE_KEY,
  reactionIconPath,
  reactionTextureKey,
  WAVE_ICON_PATH,
  WAVE_TEXTURE_KEY,
  type IconFactory,
} from './quick-icons';
import { ReactionSprites } from './reaction-sprites';
import { WaveIconView } from './wave-icon-view';
import { isLocateNoticeReason, startLocate, updateLocate, type LocateState } from './locate';
import { isFollowNoticeReason, startFollow, updateFollow, type FollowState } from './follow';
import { chooseRingGoal, ringGoMessage } from './ring-go';
import {
  drawableTiles,
  drawDepth,
  layerGrid,
  mapPixelSize,
  tileTextureKey,
  type WorldData,
} from './world-data';

export const WORLD_SCENE_KEY = 'world';

export interface WorldSceneData {
  world: WorldData;
}

/** An Avatar as the renderer tracks it. `x`/`y` are the drawn top-left in Map pixels. */
interface RenderedAvatar {
  id: string;
  x: number;
  y: number;
  view: Phaser.GameObjects.Container;
  /** Placeholder ghost, drawn only until the layered look sheet is ready. */
  ghost: Phaser.GameObjects.Graphics;
  /** The layered look: one frame of the look sheet (body, outfit, accessory, headwear). */
  sprite: Phaser.GameObjects.Image;
  /** Aura strips drawn under and over the sprite, as the catalog's `layer` says. */
  auraUnder: Phaser.GameObjects.Image;
  auraOver: Phaser.GameObjects.Image;
  /** The Presence's `avatarConfig` JSON the wanted look came from. */
  serialized: string;
  /** The look the Presence asks for; null without Avatar art (placeholder only). */
  config: AvatarConfig | null;
  /** The look on screen and its sheet; the previous look stays until a new sheet is ready. */
  shown: { config: AvatarConfig; sheet: string } | null;
  animation: AvatarAnimation;
  /** When `animation` started, so walk and idle cycles start at frame 0. */
  animStartedAt: number;
  /** Last drawn frame and Aura frame, so textures only change when the frame does. */
  look: string;
  auraLook: string;
  /** Placeholder sheet color: bone white for the local Avatar, lilac ash for remote ones. */
  tint: string;
  /** Name tag and status dot (Req 12). */
  label: AvatarLabelView;
  /** The spawn or despawn effect playing on this Avatar, if any. */
  effect: ActiveEffect | null;
  /** The candle-orange ring under the local Avatar's feet; null for remote Avatars. */
  highlight: Phaser.GameObjects.Graphics | null;
}

interface ActiveEffect {
  kind: AvatarEffect;
  startedAt: number;
  view: AvatarEffectView;
  /** A Trick or Treat mist on an Avatar that stays: it reappears when the effect ends. */
  keep?: boolean;
}

/** Depth of the name tag and status dot layer: above above-avatar, effects, and the marker. */
const LABEL_DEPTH = drawDepth('effects') + 2;
/** Atmosphere: the moonlight dim, then halos, embers, dust, fog, rain, and bats (Req 30.3). */
const ATMOSPHERE_DEPTHS = {
  darkness: drawDepth('effects') + 0.1,
  ambient: drawDepth('effects') + 0.2,
};
/** The Private_Area outside overlay: over Avatars and effects, under the marker and labels. */
const PRIVATE_OVERLAY_DEPTH = drawDepth('effects') + 0.5;
/** Interactive_Object glows: over the objects layer, under Avatars (Req 23.1). */
const INTERACT_GLOW_DEPTH = drawDepth('objects') + 0.5;
/** The "Press X" hint: above name tags, so no overlay or label covers it (Req 23.2). */
const INTERACT_HINT_DEPTH = LABEL_DEPTH + 1;

/**
 * Wave icons and World reactions: at the labels level, just above name tags and under the
 * "Press X" hint. They sit spatially above the name tag and flame slot, so they cover
 * neither; drawing them over labels keeps a rising Reaction readable where it crosses the
 * name tag of an Avatar standing one Tile north.
 */
const QUICK_ICON_DEPTH = LABEL_DEPTH + 0.5;
/**
 * The knock indicator on the Door_Tile: over the Private_Area overlay (the Door_Tile is
 * outside the room, and its recipients are inside, where that overlay fogs the outside),
 * under the marker and labels.
 */
const KNOCK_DEPTH = PRIVATE_OVERLAY_DEPTH + 0.25;

/** The Ghost_Path: over the objects layer, under Avatars (Req 22.4). */
const GHOST_PATH_DEPTH = drawDepth('avatars') - 0.5;
/** Candy Hunt candies (Req 59.2): on the floor, above the Ghost_Path, below every Avatar. */
const CANDY_DEPTH = drawDepth('avatars') - 0.25;

const color = (hex: string): number => Phaser.Display.Color.HexStringToColor(hex).color;

/**
 * World_Renderer scene: draws the Map layers and Avatars in the Req 6.1 order at 32×32,
 * y-sorts Avatars every frame (Req 6.2), and places the camera every frame (Req 6.10, 6.11).
 */
export class WorldScene extends Phaser.Scene {
  private map!: GameMap;
  private world!: WorldData;
  private mapSize!: Size;
  private avatarLayer!: Phaser.GameObjects.Layer;
  private readonly avatars = new Map<string, RenderedAvatar>();
  private localAvatarId: string | null = null;
  private movement: MovementController | null = null;
  /** Interpolation state of every remote Avatar, by User id. */
  private readonly remotes = new Map<string, RemoteAvatarState>();
  private markerView!: Phaser.GameObjects.Graphics;
  private markerTileKey: string | null = null;
  private labelLayer!: Phaser.GameObjects.Layer;
  /** Removed Avatars still playing dissolve-into-mist (Req 26.1). */
  private readonly dissolving = new Set<RenderedAvatar>();
  /** When this World started showing Avatars; earlier entries are late-viewer spawns (Req 5.7). */
  private viewerSince = 0;
  /** The camera's visible Map rectangle, updated with the camera every frame. */
  private cameraView: PixelRect = { x: 0, y: 0, width: 0, height: 0 };
  /** Active_Speakers from the latest `media:speaking`, local User included (Req 17.4, 17.6). */
  private speaking: ReadonlySet<string> = new Set();
  /** The local Presence's inPrivateAreaId, '' outside every Private_Area (Req 18.5). */
  private localAreaId = '';
  private privateOverlay: PrivateAreaOverlay | null = null;
  private atmosphere: AtmosphereLayer | null = null;
  /** Interaction_System drawing: object glows and the "Press X" hint (Req 23). */
  private interaction: InteractionOverlay | null = null;
  /** The object `interactionView` chose on the last update; what X opens. */
  private chosenObject: MapObject | null = null;
  /** The Map's Interactive_Objects plus the client-side crystal ball and Wisp (Req 61.1, 63.2). */
  private interactives: MapObject[] = [];
  /** Wisp's Tile, or null when the Map has no Lobby (Req 63.1). */
  private wispAt: Tile | null = null;
  /** "Psst! Come say hi." above Wisp until the first talk (Req 63.2). */
  private wispBubble: Phaser.GameObjects.Text | null = null;
  /** Tile and facing the choice was computed for, so it is recomputed only on change. */
  private interactionKey = '';
  /** The object whose panel is open, or null (Req 23.7: at most one). */
  private openObjectId: string | null = null;

  /** The active Locate and its Ghost_Path; at most one (Req 22.4). */
  private locate: LocateState | null = null;
  private ghostPath: GhostPathView | null = null;
  /** Wave icons, World reactions, and knock indicators (Req 44.2, 45.3, 47.4). */
  private waves: WaveIconView | null = null;
  private reactions: ReactionSprites | null = null;
  private knocks: KnockIndicatorView | null = null;
  /** Set by Escape or locate:stop; consumed by the next update. */
  private locateCancel = false;
  /** The active Follow; at most one (Req 22.8). Independent of Locate. */
  private follow: FollowState | null = null;
  /** Set by Escape, a movement key, or follow:stop; consumed by the next update. */
  private followCancel = false;
  /** Last seen inPrivateAreaId of each remote User (Req 22.11). */
  private readonly remoteAreas = new Map<string, string>();
  /** Last seen name of each remote User, kept after they leave for the stop message. */
  private readonly names = new Map<string, string>();

  /** Look sheets and strips; null without Avatar art, when Avatars use the placeholder. */
  private sheets: AvatarSheets | null = null;
  private candies: CandyView | null = null;
  /** The ghost buddy behind the local Avatar (Req 61.5). */
  private buddy: Phaser.GameObjects.Image | null = null;
  private effectViews: AvatarEffectViewFactory = createPlaceholderEffectView;

  constructor(
    private readonly assets: AssetLoader,
    /** The part catalog and layer image cache; null draws placeholder ghosts. */
    private readonly avatarAssets: AvatarAssets | null = null,
    /** Overrides how spawn/despawn effects draw; defaults to the generated sprite strips. */
    private readonly effectViewOverride: AvatarEffectViewFactory | null = null,
  ) {
    super(WORLD_SCENE_KEY);
  }

  init(data: WorldSceneData): void {
    this.world = data.world;
    this.map = data.world.map;
    this.mapSize = mapPixelSize(this.map);
    // Wisp stands by the Lobby's front desk (Req 63.1) and can be talked to (Req 63.2).
    const tileNames = new Map(data.world.tiles.tiles.map((t) => [t.id, t.name]));
    this.wispAt = wispTile(this.map, (id) => tileNames.get(id) ?? null);
    this.interactives = [
      ...withFortune(this.map),
      ...(this.wispAt === null ? [] : [wispObject(this.wispAt)]),
    ];
  }

  preload(): void {
    this.load.on(Phaser.Loader.Events.FILE_LOAD_ERROR, (file: Phaser.Loader.File) => {
      bus.emit('asset:error', {
        kind: file.type,
        path: String(file.url),
        message: 'Failed to load',
      });
    });
    const images: Record<string, string> = {};
    for (const entry of drawableTiles(this.world.tiles)) {
      if (entry.image !== null) images[tileTextureKey(entry)] = entry.image;
    }
    for (const status of STATUSES) {
      images[statusDotTextureKey(status)] = STATUS_DOT_STYLES[status].icon;
    }
    images[WAVE_TEXTURE_KEY] = WAVE_ICON_PATH;
    images[CANDY_TEXTURE_KEY] = CANDY_IMAGE_PATH;
    images[FORTUNE_TEXTURE_KEY] = FORTUNE_IMAGE_PATH;
    for (const icon of REACTION_ICONS) images[reactionTextureKey(icon)] = reactionIconPath(icon);
    queueImages(this.load, this.assets, images);
    queueStrip(this.load, this.assets, CANDLE_FLAME_TEXTURE_KEY, CANDLE_FLAME);
    queueStrip(this.load, this.assets, BATS_TEXTURE_KEY, BATS_STRIP);
    queueStrip(this.load, this.assets, KNOCK_TEXTURE_KEY, KNOCK_STRIP);
  }

  create(): void {
    this.createTileLayers();
    this.setUpAvatarArt();
    this.atmosphere = new AtmosphereLayer(this, {
      map: this.map,
      lights: lightSourcesFromMap(
        this.map,
        new Map(this.world.tiles.tiles.map((x) => [x.id, x.name])),
      ),
      depths: ATMOSPHERE_DEPTHS,
      mode: getMode(),
    });
    this.privateOverlay = new PrivateAreaOverlay(
      this,
      this.map,
      PRIVATE_OVERLAY_DEPTH,
      tileTextureKey({ id: 0, name: 'fog', image: null }),
    );

    this.avatarLayer = this.add.layer();
    this.avatarLayer.setDepth(drawDepth('avatars'));

    // Invalid-target marker, drawn above every Map layer so fog never hides it (Req 10.3).
    this.markerView = this.add.graphics();
    this.markerView.setDepth(drawDepth('effects') + 1);
    drawInvalidMarker(this.markerView);
    this.markerView.setVisible(false);

    // Name tags and status dots sit above every Map layer (Req 12.2).
    this.labelLayer = this.add.layer();
    this.labelLayer.setDepth(LABEL_DEPTH);

    this.ghostPath = new GhostPathView(this, GHOST_PATH_DEPTH);
    this.waves = new WaveIconView(this.iconFactory(QUICK_ICON_DEPTH));
    this.reactions = new ReactionSprites(this.iconFactory(QUICK_ICON_DEPTH));
    this.knocks = new KnockIndicatorView(this.map, this.iconFactory(KNOCK_DEPTH));
    this.bindCandies();
    this.addWisp();
    this.drawFortuneBall();
    this.interaction = new InteractionOverlay(
      this,
      this.interactives,
      this.mapSize.width,
      { glow: INTERACT_GLOW_DEPTH, hint: INTERACT_HINT_DEPTH },
      this.cameras.main.zoom,
      () => this.openChosen(),
    );

    // Avatars come from the SpaceConnection over the bus: the local Avatar starts on the
    // Tile the World_Server placed it on, never on a client-chosen one.
    this.viewerSince = performance.now();
    this.bindPresence();

    this.updateCamera();
    bus.emit('world:ready', { width: this.scale.width, height: this.scale.height });
  }

  override update(_time: number, delta: number): void {
    const now = performance.now();
    this.updateLocalAvatar(now);
    this.updateRemoteAvatars(now, delta);
    this.updateInteraction();
    this.updateLocate(now);
    this.updateFollow(now);
    this.applyRenderOrder();
    this.updateEffects(now);
    this.updateLocalHighlight();
    this.updateFlames(now);
    this.updateQuickIcons(now);
    this.candies?.update(now, clientSettings.getSnapshot().lightsOnMode);
    this.updateBuddy(now);
    this.updateWisp(now);
    this.privateOverlay?.update(this.localAreaId, clientSettings.getSnapshot().lightsOnMode, now);
    this.updateCamera();
    this.atmosphere?.update(now, this.cameraView, clientSettings.getSnapshot().lightsOnMode);
  }

  /**
   * Shows the candle flame over each Active_Speaker's Avatar, flickering, or still in
   * Lights_On_Mode (Req 17.4, 17.6, 17.9). Applied every frame, so a change in the
   * speaking set shows on the next frame.
   */
  private updateFlames(now: number): void {
    const frame = flameFrame(now, clientSettings.getSnapshot().lightsOnMode);
    for (const avatar of this.avatars.values()) {
      // Wisp always carries the candle flame (Req 63.1).
      const lit = this.speaking.has(avatar.id) || avatar.id === WISP_ID;
      avatar.label.setFlame(lit ? frame : null);
    }
    for (const avatar of this.dissolving) avatar.label.setFlame(null);
  }

  /**
   * Places wave icons and World reactions over their Avatars and advances knock
   * indicators; each removes what has expired or whose Avatar is gone (Req 44.2, 45.3, 47.4).
   */
  private updateQuickIcons(now: number): void {
    const lightsOn = clientSettings.getSnapshot().lightsOnMode;
    this.waves?.update(now, lightsOn, this.avatars);
    this.reactions?.update(now, lightsOn, this.avatars);
    this.knocks?.update(now, lightsOn);
  }

  /**
   * Creates 16×16 icons and knock frames as images at `depth`, top-left anchored. Textures
   * keep the game's nearest-neighbor filter (`pixelArt`) and positions are whole pixels,
   * so they stay crisp at the 2× zoom. A missing texture draws nothing.
   */
  private iconFactory(depth: number): IconFactory {
    return (texture, frame) =>
      this.textures.exists(texture)
        ? this.add.image(0, 0, texture, frame).setOrigin(0, 0).setDepth(depth)
        : null;
  }

  /**
   * Floats the ghost buddy one Tile behind the local Avatar once every candy is found and
   * the setting is On (Req 61.5, 61.6). Local only: nothing is sent to the server.
   */
  private updateBuddy(now: number): void {
    const local = this.localAvatarId === null ? undefined : this.avatars.get(this.localAvatarId);
    const movement = this.movement;
    if (
      local === undefined ||
      movement === null ||
      !buddyVisible(buddyUnlocked(candyHunt.getSnapshot()), ghostBuddy.getSnapshot())
    ) {
      this.buddy?.setVisible(false);
      return;
    }
    const texture = reactionTextureKey('ghost');
    if (this.buddy === null) {
      if (!this.textures.exists(texture)) return;
      this.buddy = this.add
        .image(0, 0, texture)
        .setOrigin(0, 0)
        .setDepth(drawDepth('avatars') + 0.5);
    }
    const lightsOn = clientSettings.getSnapshot().lightsOnMode;
    const p = buddyPosition(local.x, local.y, movement.facingDirection, now, lightsOn);
    this.buddy.setPosition(p.x, p.y).setVisible(true);
  }

  /**
   * Adds Wisp as a fixed Avatar on her Tile (Req 63.1): the bedsheet ghost in a teal robe,
   * idle and facing down, with a gold name plate. She is never in the remote table, so she
   * never moves, and nothing about her is sent to the server.
   */
  private addWisp(): void {
    const tile = this.wispAt;
    if (tile === null) return;
    const wisp = this.addAvatar(WISP_ID, tile.col * TILE_SIZE, tile.row * TILE_SIZE, LILAC_ASH, {
      userId: WISP_ID,
      col: tile.col,
      row: tile.row,
      direction: 'south',
      status: 'available',
      inPrivateAreaId: '',
      name: WISP_NAME_PLATE,
      avatarConfig: WISP_LOOK_SERIALIZED,
      seq: 0,
    });
    wisp.label.setPlate(WISP_NAME_PLATE);
    this.wispBubble = this.add
      .text(0, 0, WISP_BUBBLE_TEXT, {
        fontFamily: NAME_TAG_FONT_FAMILY,
        fontSize: '7px',
        color: VOID_BLACK,
        backgroundColor: PARCHMENT,
        padding: { x: 2, y: 1 },
      })
      .setResolution(this.cameras.main.zoom)
      .setDepth(QUICK_ICON_DEPTH);
  }

  /** Redraws Wisp's idle pose and floats her bubble until the first talk (Req 63.1, 63.2). */
  private updateWisp(now: number): void {
    const wisp = this.avatars.get(WISP_ID);
    if (wisp === undefined) return;
    this.redraw(wisp, 'south', 'idle', 0, now);
    const bubble = this.wispBubble;
    if (bubble === null) return;
    const show = !wispMemory.getSnapshot();
    bubble.setVisible(show);
    if (!show) return;
    const lightsOn = clientSettings.getSnapshot().lightsOnMode;
    bubble.setPosition(
      Math.round(wisp.x + TILE_SIZE / 2 - bubble.width / 2),
      wisp.y - 30 + wispBubbleBob(now, lightsOn),
    );
  }

  /** Draws the client-side crystal ball on its table Tile (Req 61.1). */
  private drawFortuneBall(): void {
    const ball = this.interactives.find((o) => o.id === FORTUNE_OBJECT_ID);
    if (ball === undefined || !this.textures.exists(FORTUNE_TEXTURE_KEY)) return;
    this.add
      .image(ball.col * TILE_SIZE, ball.row * TILE_SIZE, FORTUNE_TEXTURE_KEY)
      .setOrigin(0, 0)
      .setDepth(drawDepth('objects') + 0.5);
  }

  /** Draws the Candy Hunt candies not yet found and follows the Hunt (Req 59.2). */
  private bindCandies(): void {
    const view = new CandyView(() =>
      this.textures.exists(CANDY_TEXTURE_KEY)
        ? this.add
            .image(0, 0, CANDY_TEXTURE_KEY)
            .setOrigin(0, 0)
            .setScale(CANDY_SCALE)
            .setDepth(CANDY_DEPTH)
        : null,
    );
    this.candies = view;
    view.sync(candyHunt.getSnapshot());
    const off = candyHunt.subscribe(() => view.sync(candyHunt.getSnapshot()));
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      off();
      view.destroy();
      this.candies = null;
    });
  }

  /** Shows the local Avatar's highlight ring except while a spawn effect plays over it. */
  private updateLocalHighlight(): void {
    const local = this.localAvatarId === null ? undefined : this.avatars.get(this.localAvatarId);
    local?.highlight?.setVisible(local.effect === null);
  }

  /** Binds the look sheets and the sprite-strip effects to this scene's textures. */
  private setUpAvatarArt(): void {
    const avatar = this.avatarAssets;
    const sheets = avatar === null ? null : new AvatarSheets(this.textures, avatar);
    this.sheets = sheets;
    if (this.effectViewOverride !== null) {
      this.effectViews = this.effectViewOverride;
    } else if (sheets !== null) {
      // Above every Avatar and below the above-avatar layer.
      this.effectViews = createSpriteEffectView(
        {
          info: (effect) => sheets.avatar.catalog.effects.find((e) => e.id === effect),
          texture: (info) => sheets.strip(info),
        },
        drawDepth('avatars') + 0.5,
      );
      // Load the strips now, so the first spawn effect already has its frames.
      for (const info of sheets.avatar.catalog.effects) sheets.strip(info);
    }
  }

  /** Subscribes to Presence events from the SpaceConnection until the scene shuts down. */
  private bindPresence(): void {
    const subscriptions: Unsubscribe[] = [
      bus.on('presence:local', ({ presence, spawnedAt }) => {
        this.localAreaId = presence.inPrivateAreaId;
        this.placeLocal(presence, spawnedAt);
      }),
      bus.on('presence:remote', ({ presence, added, spawnedAt }) =>
        this.updateRemote(presence, added, spawnedAt),
      ),
      bus.on('presence:removed', ({ userId }) => this.removeRemote(userId)),
      bus.on('movement:reconcile', ({ tile, direction }) => {
        this.movement?.reconcile(tile, direction, performance.now());
      }),
      bus.on('media:speaking', ({ userIds }) => {
        this.speaking = new Set(userIds);
      }),
      bus.on('interact:close', ({ objectId }) => this.onPanelClosed(objectId)),
      bus.on('locate:start', ({ userId }) => this.beginLocate(userId)),
      bus.on('follow:start', ({ userId }) => this.beginFollow(userId)),
      bus.on('ring:go', ({ userId }) => this.ringGo(userId)),
      bus.on('follow:stop', () => {
        this.followCancel = this.follow !== null;
      }),
      bus.on('locate:stop', () => {
        this.locateCancel = this.locate !== null;
      }),
      // Timed from local receipt, not the server's `at`, so clock skew cannot shift them.
      bus.on('wave:shown', ({ userId }) => this.waves?.show(userId, performance.now())),
      // A trick on the local User's Knock (Req 59.8); never sent in Lights_On_Mode.
      bus.on('avatar:mist', () => this.mistLocal()),
      // Ghost Postcard (Req 59.5): the World canvas as drawn on screen, after the next frame.
      bus.on('postcard:capture', () =>
        this.game.renderer.snapshot((image) => {
          if (image instanceof HTMLImageElement) bus.emit('postcard:captured', { image });
        }),
      ),
      bus.on('reaction:shown', ({ id, userId, icon }) =>
        this.reactions?.show(userId, id, icon, performance.now()),
      ),
      // knock:heard reaches only the Users inside the Area, so only they draw it (Req 45.3).
      bus.on('knock:heard', ({ areaId }) =>
        this.knocks?.show(areaId, performance.now(), clientSettings.getSnapshot().lightsOnMode),
      ),
    ];
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      for (const unsubscribe of subscriptions) unsubscribe();
      this.interaction?.destroy();
      this.interaction = null;
      this.ghostPath?.destroy();
      this.ghostPath = null;
      this.waves?.destroy();
      this.waves = null;
      this.reactions?.destroy();
      this.reactions = null;
      this.knocks?.destroy();
      this.knocks = null;
      drawnPositions.clear();
      this.privateOverlay?.destroy();
      this.privateOverlay = null;
      this.atmosphere?.destroy();
      this.atmosphere = null;
      for (const avatar of [...this.avatars.values(), ...this.dissolving]) {
        avatar.effect?.view.destroy();
        avatar.effect = null;
      }
    });
  }

  /** Creates the local Avatar and its Movement_Controller on the authoritative Tile. */
  private placeLocal(presence: PresenceUpdate, spawnedAt: number | null): void {
    if (this.movement !== null) {
      // Already placed: position changes arrive as reconciles; keep the label current.
      const local = this.localAvatarId === null ? undefined : this.avatars.get(this.localAvatarId);
      if (local !== undefined) this.applyPresence(local, presence);
      return;
    }
    const tile = { col: presence.col, row: presence.row };
    const avatar = this.addAvatar(
      presence.userId,
      tile.col * TILE_SIZE,
      tile.row * TILE_SIZE,
      BONE_WHITE,
      presence,
    );
    this.startSpawnEffect(avatar, presence, spawnedAt, true);
    avatar.highlight = createLocalHighlight(this);
    avatar.view.addAt(avatar.highlight, 0);
    this.localAvatarId = presence.userId;
    this.movement = new MovementController(this.map, tile, {
      facing: presence.direction,
      onStep: (step) => bus.emit('movement:step', step),
    });
    this.bindInput(this.movement);
  }

  /** Adds a newly seen remote Avatar at its Tile, or feeds a new position to its interpolation. */
  private updateRemote(presence: PresenceUpdate, added: boolean, spawnedAt: number | null): void {
    if (presence.userId === this.localAvatarId) return;
    this.names.set(presence.userId, presence.name);
    this.remoteAreas.set(presence.userId, presence.inPrivateAreaId);
    const known = this.remotes.get(presence.userId);
    const existing = this.avatars.get(presence.userId);
    if (existing !== undefined) this.applyPresence(existing, presence);
    if (added || known === undefined) {
      const state = placeRemote(presence);
      this.remotes.set(presence.userId, state);
      if (existing === undefined) {
        const avatar = this.addAvatar(
          presence.userId,
          state.x * TILE_SIZE,
          state.y * TILE_SIZE,
          LILAC_ASH,
          presence,
        );
        this.startSpawnEffect(avatar, presence, spawnedAt, false);
      } else {
        existing.x = state.x * TILE_SIZE;
        existing.y = state.y * TILE_SIZE;
      }
      return;
    }
    this.remotes.set(presence.userId, receiveRemote(known, presence, performance.now()));
  }

  /**
   * Removes a remote Avatar: it dissolves into mist when any part of it is in view, and is
   * removed at once otherwise (Req 26.1).
   */
  private removeRemote(userId: string): void {
    this.remotes.delete(userId);
    this.remoteAreas.delete(userId);
    drawnPositions.delete(userId);
    this.waves?.remove(userId);
    this.reactions?.remove(userId);
    const avatar = this.avatars.get(userId);
    if (avatar === undefined) return;
    this.avatars.delete(userId);
    const rect = { x: avatar.x, y: avatar.y, width: TILE_SIZE, height: TILE_SIZE };
    if (!shouldDissolve(rect, this.cameraView)) {
      destroyAvatar(avatar);
      return;
    }
    this.startEffect(avatar, 'dissolve-into-mist');
    this.dissolving.add(avatar);
  }

  /** Plays the spawn effect the pure rules choose for this entry, if any (Req 5.4–5.7). */
  private startSpawnEffect(
    avatar: RenderedAvatar,
    presence: PresenceUpdate,
    spawnedAt: number | null,
    local: boolean,
  ): void {
    const effect = chooseSpawnEffect({
      map: this.map,
      tile: { col: presence.col, row: presence.row },
      local,
      spawnedAt,
      viewerSince: this.viewerSince,
      view: this.cameraView,
    });
    if (effect !== null) this.startEffect(avatar, effect);
  }

  private startEffect(avatar: RenderedAvatar, kind: AvatarEffect): ActiveEffect {
    avatar.effect?.view.destroy();
    const view = this.effectViews(this, avatar.view, kind);
    const effect: ActiveEffect = { kind, startedAt: performance.now(), view };
    avatar.effect = effect;
    // Draw the first frame now, so the Avatar never shows fully for a frame first.
    view.update(effectFrame(kind, 0), avatar.x, avatar.y);
    if (kind !== 'dissolve-into-mist') {
      this.redraw(avatar, SPAWN_POSE.facing, SPAWN_POSE.animation, 0, performance.now());
    }
    return effect;
  }

  /**
   * Plays dissolve-into-mist on the local Avatar for a trick (Req 59.8). The Avatar stays: it
   * reappears when the effect ends. Nothing plays while another effect is running.
   */
  private mistLocal(): void {
    if (clientSettings.getSnapshot().lightsOnMode) return;
    const local = this.localAvatarId === null ? undefined : this.avatars.get(this.localAvatarId);
    if (local === undefined || local.effect !== null) return;
    this.startEffect(local, 'dissolve-into-mist').keep = true;
  }

  /** Advances every playing effect; a finished dissolve removes its Avatar. */
  private updateEffects(now: number): void {
    for (const avatar of [...this.avatars.values(), ...this.dissolving]) {
      const effect = avatar.effect;
      if (effect === null) continue;
      const frame = effectFrame(effect.kind, now - effect.startedAt);
      effect.view.update(frame, avatar.x, avatar.y);
      const dissolving = effect.kind === 'dissolve-into-mist';
      if (dissolving) avatar.label.container.setAlpha(frame.alpha);
      if (!frame.done) continue;
      effect.view.destroy();
      avatar.effect = null;
      if (dissolving && effect.keep === true) {
        // The trick is over: the Avatar and its name tag show again (Req 59.8).
        avatar.label.container.setAlpha(1);
      } else if (dissolving) {
        this.dissolving.delete(avatar);
        destroyAvatar(avatar);
      }
    }
  }

  /** Advances each remote Avatar by one frame of interpolation and redraws its look. */
  private updateRemoteAvatars(now: number, frameMs: number): void {
    for (const [id, state] of this.remotes) {
      const next = interpolateRemote(state, now, frameMs);
      this.remotes.set(id, next);
      drawnPositions.set(id, next.x, next.y);
      const avatar = this.avatars.get(id);
      if (avatar === undefined) continue;
      avatar.x = Math.round(next.x * TILE_SIZE);
      avatar.y = Math.round(next.y * TILE_SIZE);
      // Placeholder walk cycle: the same 1 px bob as the local Avatar, timed from the last step.
      const sinceStep = (now - next.lastChangeAt) % STEP_MS;
      const bob = next.animation === 'walk' && sinceStep < STEP_MS / 2 ? -1 : 0;
      this.redraw(avatar, next.facing, next.animation, bob, now);
    }
  }

  /** Name tag, status dot, and look from the latest Presence (Req 3.5, 12.5, 12.7). */
  private applyPresence(avatar: RenderedAvatar, presence: PresenceUpdate): void {
    updateLabel(avatar, presence);
    this.setLook(avatar, presence.avatarConfig);
  }

  /** Points the Avatar at the look in `serialized` and starts loading its layer images. */
  private setLook(avatar: RenderedAvatar, serialized: string): void {
    const sheets = this.sheets;
    if (sheets === null || (avatar.config !== null && serialized === avatar.serialized)) return;
    avatar.serialized = serialized;
    avatar.config = lookFromPresence(serialized, sheets.avatar.catalog);
    sheets.request(avatar.config);
  }

  /**
   * Draws one frame of the Avatar: the look sheet frame for `facing` and `animation`, with its
   * Aura under or over it, or the placeholder ghost (with `bob`) until the sheet is ready.
   * A changed look replaces the shown one as soon as its sheet is composed, so the old look
   * stays on screen while the new layers load and a half-loaded look never shows.
   */
  private redraw(
    avatar: RenderedAvatar,
    facing: CardinalDirection,
    animation: AvatarAnimation,
    bob: number,
    now: number,
  ): void {
    if (avatar.effect !== null && avatar.effect.kind !== 'dissolve-into-mist') {
      // A spawning Avatar shows the idle, facing-down pose it ends in (Req 5.6).
      facing = SPAWN_POSE.facing;
      animation = SPAWN_POSE.animation;
      bob = 0;
    }
    if (animation !== avatar.animation) {
      avatar.animation = animation;
      avatar.animStartedAt = now;
    }
    const sheets = this.sheets;
    if (sheets !== null && avatar.config !== null && avatar.shown?.config !== avatar.config) {
      const sheet = sheets.sheet(avatar.config);
      if (sheet !== null) avatar.shown = { config: avatar.config, sheet };
    }
    if (sheets === null || avatar.shown === null) {
      const look = `ghost:${facing}:${animation}:${bob}`;
      if (look === avatar.look) return;
      drawGhost(avatar.ghost, facing, bob, avatar.tint);
      avatar.look = look;
      return;
    }

    const { catalog } = sheets.avatar;
    const frame = sheetFrameName(
      spriteDirection(facing),
      animation,
      animationFrame(catalog, animation, now - avatar.animStartedAt),
    );
    const look = `${avatar.shown.sheet}:${frame}`;
    if (look !== avatar.look) {
      avatar.sprite.setTexture(avatar.shown.sheet, frame).setVisible(true);
      avatar.ghost.setVisible(false);
      avatar.look = look;
    }

    const aura = auraFor(catalog, avatar.shown.config);
    const auraKey = aura === null ? null : sheets.strip(aura);
    const auraFrame = aura === null ? 0 : loopFrameAt(now, aura.frames, aura.fps);
    const auraLook =
      aura === null || auraKey === null ? '' : `${auraKey}:${auraFrame}:${aura.layer}`;
    if (auraLook === avatar.auraLook) return;
    avatar.auraLook = auraLook;
    const [on, off] =
      aura?.layer === 'under'
        ? [avatar.auraUnder, avatar.auraOver]
        : [avatar.auraOver, avatar.auraUnder];
    off.setVisible(false);
    if (auraKey === null) on.setVisible(false);
    else on.setTexture(auraKey, auraFrame).setVisible(true);
  }

  /**
   * Keyboard on the window (so the World has focus whenever no text field does) and
   * pointer clicks on the canvas. Listeners are removed when the scene shuts down.
   */
  private bindInput(movement: MovementController): void {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (!e.repeat && this.handleInteractKey(e)) {
        e.preventDefault();
        return;
      }
      // Escape cancels Locate and Follow only when it has not just closed a panel or left a text field.
      if (
        e.key === 'Escape' &&
        (this.locate !== null || this.follow !== null) &&
        !isTextInputFocused(document.activeElement)
      ) {
        this.locateCancel = this.locate !== null;
        this.followCancel = this.follow !== null;
        e.preventDefault();
        return;
      }
      const now = performance.now();
      movement.setInputSuppressed(isTextInputFocused(document.activeElement), now);
      // Stop arrow keys from scrolling the page, but only when they move the Avatar.
      if (movement.keyDown(e.key, now)) {
        // A movement key cancels Follow; the controller already dropped its route (Req 22.10).
        this.followCancel = this.follow !== null;
        e.preventDefault();
      }
    };
    const onKeyUp = (e: KeyboardEvent): void => {
      movement.keyUp(e.key, performance.now());
    };
    // The on-screen Joystick (Req 57.3, 57.4) holds arrow keys through the bus. It goes
    // through the same controller calls as the keyboard, so every movement rule still holds.
    const offJoystick = bus.on('movement:key', ({ key, pressed }) => {
      const now = performance.now();
      if (!pressed) {
        movement.keyUp(key, now);
        return;
      }
      movement.setInputSuppressed(isTextInputFocused(document.activeElement), now);
      // A movement key cancels Follow; the controller already dropped its route (Req 22.10).
      if (movement.keyDown(key, now)) this.followCancel = this.follow !== null;
    });
    const onBlur = (): void => movement.releaseAll(performance.now());
    const onFocusIn = (e: FocusEvent): void => {
      movement.setInputSuppressed(
        isTextInputFocused(e.target as Element | null),
        performance.now(),
      );
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    document.addEventListener('focusin', onFocusIn);

    const onPointerDown = (
      pointer: Phaser.Input.Pointer,
      over: Phaser.GameObjects.GameObject[] = [],
    ): void => {
      if (!pointer.leftButtonDown()) return;
      // A tap on the "Press X" hint opens the panel instead of walking there.
      const hintZone = this.interaction?.hintZone;
      if (hintZone !== undefined && over.includes(hintZone)) return;
      // Screen → world through the camera, so scroll and zoom are respected.
      const world = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
      const tile = pointerToTile(world.x, world.y);
      // In Joystick mode a finger on the World drives the floating Joystick (Req 62.1).
      const walks = tapWalks({
        touchOnly: getTouchOnly(),
        mode: movementSetting.getSnapshot(),
        wasTouch: pointer.wasTouch,
        tile,
        objects: this.interactives,
        avatarTiles: [...this.avatars.values()]
          .filter((a) => a.id !== this.localAvatarId)
          .map((a) => pointerToTile(a.x + TILE_SIZE / 2, a.y + TILE_SIZE / 2)),
      });
      if (walks) movement.click(tile, performance.now());
    };
    this.input.on(Phaser.Input.Events.POINTER_DOWN, onPointerDown);

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      offJoystick();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('focusin', onFocusIn);
      this.input.off(Phaser.Input.Events.POINTER_DOWN, onPointerDown);
    });
  }

  /** Moves the local Avatar to the controller's interpolated position and shows the marker. */
  private updateLocalAvatar(now: number): void {
    const movement = this.movement;
    const local = this.localAvatarId === null ? undefined : this.avatars.get(this.localAvatarId);
    if (movement === null || local === undefined) return;
    const view = movement.tick(now);
    if (this.localAvatarId !== null) drawnPositions.set(this.localAvatarId, view.x, view.y);
    local.x = Math.round(view.x * TILE_SIZE);
    local.y = Math.round(view.y * TILE_SIZE);
    // Placeholder walk cycle: a 1 px bob in the first half of each step.
    const bob = view.animation === 'walk' && view.stepProgress < 0.5 ? -1 : 0;
    this.redraw(local, view.facing, view.animation, bob, now);

    const markerKey = view.marker === null ? null : `${view.marker.col},${view.marker.row}`;
    if (markerKey !== this.markerTileKey) {
      this.markerTileKey = markerKey;
      this.placeMarker(view.marker);
    }
  }

  /**
   * Recomputes the chosen Interactive_Object when the local Avatar's Tile or facing
   * changes (checked every frame, so well inside 100 ms), and draws the hint and the
   * strong glow from that one `interactionView` result (Req 23.2, 23.4, 23.8).
   */
  private updateInteraction(): void {
    const movement = this.movement;
    const local = this.localAvatarId === null ? undefined : this.avatars.get(this.localAvatarId);
    if (movement === null || local === undefined || this.interaction === null) return;
    const tile = interactionTile(local.x / TILE_SIZE, local.y / TILE_SIZE);
    const facing = movement.facingDirection;
    const key = `${tile.col},${tile.row},${facing}`;
    if (key === this.interactionKey) return;
    this.interactionKey = key;
    const view = interactionView(tile, facing, this.interactives);
    this.chosenObject = this.interactives.find((o) => o.id === view.hintObjectId) ?? null;
    this.interaction.show(view);
  }

  /** Applies X or Escape (Req 23.3, 23.5–23.7). Returns true when the key was used. */
  private handleInteractKey(e: KeyboardEvent): boolean {
    const action = interactKeyAction(e, {
      textFocused: isTextInputFocused(document.activeElement),
      openObjectId: this.openObjectId,
      chosen: this.chosenObject,
    });
    if (action === null) return false;
    if (action.type === 'open') this.openObject(action.object);
    else bus.emit('interact:close', { objectId: action.objectId });
    return true;
  }

  /** Starts Locating userId, replacing any Ghost_Path already shown (Req 22.4). */
  private beginLocate(userId: string): void {
    this.locate = startLocate(userId);
    this.locateCancel = false;
    bus.emit('locate:state', { userId });
  }

  /** Draws and maintains the Ghost_Path every frame (Req 22.4�22.7). */
  private updateLocate(now: number): void {
    const state = this.locate;
    const view = this.ghostPath;
    const local = this.localAvatarId === null ? undefined : this.avatars.get(this.localAvatarId);
    if (state === null || view === null || local === undefined) return;
    const remote = this.remotes.get(state.targetId);
    const localTile = {
      col: Math.round(local.x / TILE_SIZE),
      row: Math.round(local.y / TILE_SIZE),
    };
    const outcome = updateLocate(
      state,
      {
        map: this.map,
        local: localTile,
        target:
          remote === undefined ? null : { col: Math.round(remote.x), row: Math.round(remote.y) },
        now,
        cancel: this.locateCancel,
      },
      this.names.get(state.targetId) ?? 'that User',
    );
    this.locateCancel = false;
    if (outcome.type === 'route') {
      this.locate = outcome.state;
      view.show(localTile, outcome.route);
    } else if (outcome.type === 'stopped') {
      this.locate = null;
      view.clear();
      if (isLocateNoticeReason(outcome.reason)) {
        bus.emit('world:notice', { message: outcome.message });
      }
      bus.emit('locate:state', { userId: null });
    }
    view.update(now, clientSettings.getSnapshot().lightsOnMode);
  }

  /** Starts Following userId, replacing any Follow already active (Req 22.8). */
  private beginFollow(userId: string): void {
    this.follow = startFollow(userId);
    this.followCancel = false;
    bus.emit('follow:state', { userId });
  }

  /** Routes the local Avatar toward the followed User and ends Follow when it must (Req 22.8–22.11). */
  private updateFollow(now: number): void {
    const state = this.follow;
    const movement = this.movement;
    if (state === null || movement === null) return;
    const remote = this.remotes.get(state.targetId);
    const outcome = updateFollow(
      state,
      {
        map: this.map,
        local: movement.destinationTile,
        target:
          remote === undefined ? null : { col: Math.round(remote.x), row: Math.round(remote.y) },
        targetInPrivateArea: (this.remoteAreas.get(state.targetId) ?? '') !== '',
        targetAreaId: this.remoteAreas.get(state.targetId) ?? '',
        moving: movement.hasRoute || movement.isStepping,
        now,
        cancel: this.followCancel,
      },
      this.names.get(state.targetId) ?? 'that User',
    );
    this.followCancel = false;
    if (outcome.type === 'route') {
      this.follow = outcome.state;
      movement.click(outcome.goal, now);
    } else if (outcome.type === 'hold') {
      this.follow = outcome.state;
      movement.cancelRoute(now);
    } else if (outcome.type === 'door') {
      // The target is in a private room: walk to its door and offer a Knock (Req 58.10).
      this.follow = null;
      if (outcome.route.length === 0) movement.cancelRoute(now);
      else movement.click(outcome.goal, now);
      bus.emit('follow:door', {
        name: this.names.get(state.targetId) ?? 'that User',
        areaId: outcome.areaId,
      });
      bus.emit('follow:state', { userId: null });
    } else if (outcome.type === 'stopped') {
      this.follow = null;
      movement.cancelRoute(now);
      if (isFollowNoticeReason(outcome.reason)) {
        bus.emit('world:notice', { message: outcome.message });
      }
      bus.emit('follow:state', { userId: null });
    }
  }

  /**
   * Go on a Ring_Letter (Req 46.6–46.9); the letter is already dismissed. Computes one route
   * to the best Tile next to the ringer's last received Tile and walks it once as a
   * click-to-move route, so a movement key cancels it (Req 9.6). An active Follow ends first,
   * or its next update would replace the route; Locate only draws a Ghost_Path and stays.
   */
  private ringGo(userId: string): void {
    const movement = this.movement;
    if (movement === null) return;
    const now = performance.now();
    if (this.follow !== null) {
      this.follow = null;
      this.followCancel = false;
      bus.emit('follow:state', { userId: null });
    }
    // The last received Tile, not the interpolated drawn one: it is where the ringer is now.
    const remote = this.remotes.get(userId);
    const outcome = chooseRingGoal(
      this.map,
      movement.destinationTile,
      remote === undefined ? null : remote.received,
    );
    const name = this.names.get(userId) ?? 'that User';
    if (!outcome.ok) {
      bus.emit('world:notice', { message: ringGoMessage(outcome.reason, name) });
      return;
    }
    if (movement.click(outcome.goal, now) === 'invalid') {
      bus.emit('world:notice', { message: ringGoMessage('no-route', name) });
    }
  }

  /** Opens the chosen object's panel from a hint tap, under the same rules as X. */
  private openChosen(): void {
    const chosen = this.chosenObject;
    if (chosen !== null && this.openObjectId === null) this.openObject(chosen);
  }

  private openObject(o: MapObject): void {
    this.openObjectId = o.id;
    bus.emit('interact:open', { objectId: o.id, type: o.type, properties: { ...o.props } });
  }

  /** The panel closed: give keyboard focus back to the World so keys move the Avatar. */
  private onPanelClosed(objectId: string): void {
    if (objectId !== this.openObjectId) return;
    this.openObjectId = null;
    const active = document.activeElement;
    if (active instanceof HTMLElement && active !== document.body) active.blur();
    this.movement?.setInputSuppressed(false, performance.now());
  }

  private placeMarker(tile: Tile | null): void {
    if (tile === null) {
      this.markerView.setVisible(false);
      return;
    }
    this.markerView.setPosition(tile.col * TILE_SIZE, tile.row * TILE_SIZE);
    this.markerView.setVisible(true);
  }

  /** One Phaser tilemap layer per Map layer, each at its Req 6.1 depth. */
  private createTileLayers(): void {
    const tilemap = this.make.tilemap({
      width: this.map.width,
      height: this.map.height,
      tileWidth: TILE_SIZE,
      tileHeight: TILE_SIZE,
    });
    // Each tile image becomes a one-tile tileset whose gid is the tile id, so Map_File
    // ids index straight into the tilesets. Missing textures are skipped, not drawn.
    const tilesets: Phaser.Tilemaps.Tileset[] = [];
    const drawableIds = new Set<number>();
    for (const entry of drawableTiles(this.world.tiles)) {
      const key = tileTextureKey(entry);
      if (!this.textures.exists(key)) continue;
      const tileset = tilemap.addTilesetImage(
        entry.name,
        key,
        TILE_SIZE,
        TILE_SIZE,
        0,
        0,
        entry.id,
      );
      if (tileset === null) continue;
      tilesets.push(tileset);
      drawableIds.add(entry.id);
    }
    for (const name of LAYER_NAMES) {
      const layer = tilemap.createBlankLayer(name, tilesets, 0, 0);
      if (layer === null) continue;
      layer.putTilesAt(layerGrid(this.map, name, drawableIds), 0, 0);
      layer.setDepth(drawDepth(name));
    }
  }

  /**
   * Adds a layered Avatar for the Presence's look. Until its look sheet is composed (or
   * without Avatar art) it draws as a 32×32 placeholder bedsheet ghost.
   */
  private addAvatar(
    id: string,
    x: number,
    y: number,
    tint: string,
    presence: PresenceUpdate,
  ): RenderedAvatar {
    // A dissolving Avatar of the same User (left and came straight back) goes at once.
    for (const old of this.dissolving) {
      if (old.id !== id) continue;
      this.dissolving.delete(old);
      destroyAvatar(old);
    }
    const ghost = this.add.graphics();
    drawGhost(ghost, 'south', 0, tint);
    const image = (): Phaser.GameObjects.Image =>
      this.add.image(0, 0, '__DEFAULT').setOrigin(0, 0).setVisible(false);
    const auraUnder = image();
    const sprite = image();
    const auraOver = image();
    const view = this.add.container(x, y, [auraUnder, ghost, sprite, auraOver]);
    this.avatarLayer.add(view);
    // The name tag and an Available dot show the moment the Avatar first appears (Req 12.6).
    const label = new AvatarLabelView(this, this.cameras.main.zoom);
    this.labelLayer.add(label.container);
    label.place(x, y);
    const avatar: RenderedAvatar = {
      id,
      x,
      y,
      view,
      ghost,
      sprite,
      auraUnder,
      auraOver,
      serialized: '',
      config: null,
      shown: null,
      animation: 'idle',
      animStartedAt: performance.now(),
      look: 'ghost:south:idle:0',
      auraLook: '',
      tint,
      label,
      effect: null,
      highlight: null,
    };
    this.applyPresence(avatar, presence);
    this.avatars.set(id, avatar);
    return avatar;
  }

  /**
   * Re-sorts Avatars so greater y, then x, then User id draws in front (Req 6.2), and
   * moves each label with its Avatar in the same order (Req 12.3).
   */
  private applyRenderOrder(): void {
    renderOrder([...this.avatars.values(), ...this.dissolving]).forEach((avatar, index) => {
      avatar.view.setPosition(avatar.x, avatar.y);
      avatar.view.setDepth(index);
      avatar.label.place(avatar.x, avatar.y);
      avatar.label.container.setDepth(index);
    });
  }

  /**
   * Zooms to the integer scale for the View setting and the current width (Req 6.16, 58.6;
   * re-checked every frame, so a resize or a new View picks a new zoom), then centers the local Avatar, clamped to Map edges, or
   * centers a small Map (Req 6.10, 6.11), all in the zoomed visible world extent.
   */
  private updateCamera(): void {
    const cam = this.cameras.main;
    const zoom = viewZoom(viewSetting.getSnapshot(), cam.width, TILE_SIZE);
    if (cam.zoom !== zoom) {
      cam.setZoom(zoom);
      for (const avatar of [...this.avatars.values(), ...this.dissolving]) {
        avatar.label.setResolution(zoom);
      }
      this.interaction?.setResolution(zoom);
      this.wispBubble?.setResolution(zoom);
    }
    const local = this.localAvatarId === null ? undefined : this.avatars.get(this.localAvatarId);
    const center = local
      ? { x: local.x + TILE_SIZE / 2, y: local.y + TILE_SIZE / 2 }
      : { x: this.mapSize.width / 2, y: this.mapSize.height / 2 };
    const screen = { width: cam.width, height: cam.height };
    const visible = visibleWorldSize(screen, zoom);
    const topLeft = computeCamera(this.mapSize, visible, center);
    this.cameraView = { x: topLeft.x, y: topLeft.y, width: visible.width, height: visible.height };
    const scroll = toPhaserScroll(topLeft, screen, zoom);
    cam.setScroll(scroll.x, scroll.y);
  }
}

/** Shows the Presence's name and Status on the Avatar's label (Req 12.5, 12.7). */
function updateLabel(avatar: RenderedAvatar, presence: PresenceUpdate): void {
  avatar.label.setName(presence.name);
  avatar.label.setStatus(presence.status);
}

/** The ring of localHighlightPixels in the candle-orange highlight color. */
function createLocalHighlight(scene: Phaser.Scene): Phaser.GameObjects.Graphics {
  const g = scene.add.graphics();
  g.fillStyle(color(LOCAL_AVATAR_HIGHLIGHT.color), LOCAL_AVATAR_HIGHLIGHT.alpha);
  for (const [x, y] of localHighlightPixels()) g.fillRect(x, y, 1, 1);
  return g;
}

function destroyAvatar(avatar: RenderedAvatar): void {
  avatar.effect?.view.destroy();
  avatar.effect = null;
  avatar.label.destroy();
  avatar.view.destroy();
}

/** Eye positions (left eye x) per facing; north shows the back, so no eyes. */
const EYE_X: Readonly<Record<CardinalDirection, number | null>> = {
  south: 11,
  east: 14,
  west: 8,
  north: null,
};

/**
 * Draws the placeholder bedsheet ghost facing `facing` in the palette color `tint`;
 * `bob` lifts it while walking.
 */
function drawGhost(
  g: Phaser.GameObjects.Graphics,
  facing: CardinalDirection,
  bob: number,
  tint: string,
): void {
  g.clear();
  g.setPosition(0, bob);
  g.fillStyle(color(VOID_BLACK), 1);
  g.fillRoundedRect(5, 3, 22, 27, { tl: 11, tr: 11, bl: 2, br: 2 });
  g.fillStyle(color(tint), 1);
  g.fillRoundedRect(6, 4, 20, 25, { tl: 10, tr: 10, bl: 1, br: 1 });
  const eyeX = EYE_X[facing];
  if (eyeX !== null) {
    g.fillStyle(color(VOID_BLACK), 1);
    g.fillRect(eyeX, 11, 3, 4);
    g.fillRect(eyeX + 7, 11, 3, 4);
  }
}

/** A pixel X in wax red with a void-black outline, filling one 32×32 Tile (Req 10.3). */
function drawInvalidMarker(g: Phaser.GameObjects.Graphics): void {
  const pass = (hex: string, inset: number, size: number): void => {
    g.fillStyle(color(hex), 1);
    for (let i = 0; i <= 18; i++) {
      g.fillRect(6 + i - inset, 6 + i - inset, size, size);
      g.fillRect(24 - i - inset, 6 + i - inset, size, size);
    }
  };
  pass(VOID_BLACK, 1, 4);
  pass(WAX_RED, 0, 2);
}
