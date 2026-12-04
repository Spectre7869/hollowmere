# Design Document

## Overview

Hollowmere is a browser-based, multiplayer, 2D top-down pixel-art gathering world. This design covers the P0 demo core, and the section "P1 Additions" (after Data Models) covers Requirements 35–56: roles and moderation, claimable desks, quick interactions, workplace chat, and screen sharing. The P0 demo core: a judge opens an invite link, picks a haunted avatar, passes a device check, and is in an automatic proximity call with another visitor within 60 seconds. Every spooky visual carries one UI meaning (fog = voice reach context, candle flame = active speaker, cyan glow = interactive, darkened fog-blur map = inside a private room).

The world is the **Hollowmere Office**: a bright, modern office decorated for Halloween, with an outdoor Pumpkin Patch courtyard that holds a small graveyard. It is drawn as saturated top-down three-quarter pixel art with depth (2-Tile-tall walls, multi-tile furniture, 3–4 shade ramps, drop shadows) from a 64-color Hollowmere_Palette. The full look is defined in `.kiro/steering/art-direction.md`; the room list is in `.kiro/steering/product.md`.

The system is a TypeScript monorepo with four build targets and one shared library:

- **`client/`** — React for UI panels and screens; Phaser 3 for world rendering (tilemaps, avatars, lighting, atmosphere); Vite as the bundler/dev server.
- **`server/`** — Node.js with Colyseus authoritative rooms running at 15–20 Hz; issues LiveKit tokens; computes media subscriptions from authoritative Presence; routes chat; serves Spaces and sessions; persists to PostgreSQL via Prisma.
- **`shared/`** — Pure, dependency-light TypeScript: map parsing/printing, collision rules, pathfinding, proximity geometry, distance→volume curve, chat routing predicates, Avatar_Config (de)serialization, and all validation. This is the property-tested core.
- **`assets/`** — Output directory for generated sprite sheets, icons, UI ornaments, and synthesized sound files.
- **`scripts/`** — Deterministic Asset_Generator and the palette/asset check scripts.

### Key design decisions and rationale

| Decision | Rationale |
|---|---|
| Authoritative server owns all Presence; clients send movement *requests* | Prevents cheating/teleporting and makes media subscriptions trustworthy (Req 8.4, 13.6). Clients predict locally and reconcile (Req 9.7–9.8). |
| Media subscriptions computed server-side from Presence only, pushed to LiveKit | Single source of truth; a client cannot grant itself audio by lying about position (Req 13.6, 18.6). |
| Pure logic isolated in `shared/` | Lets the same code run on client and server (identical collision/pathfinding, Req 7.8) and be exercised by property-based tests with fast-check. |
| Tiled-compatible JSON maps loaded by both client and server | One map format, one parser, byte-stable round-trip (Req 7). |
| Deterministic asset generation from scripts, no third-party art | Contest originality + reproducibility (Req 29); palette check enforces the 64-color rule. |
| Office art from part Tiles plus a tile-index object table | Multi-tile furniture (Req 6.15, 29.15) stays inside the existing 32×32 Tile grid and Map_File format; the tile index records each object's part offsets so the map generator, its tests, and the renderer share one definition. No Map_File or Map_Loader change is needed. |
| Every Area is lit (ceiling lights indoors, moonlight in the Pumpkin Patch) | Keeps the office bright and colorful (Req 30.9) while the 40% darkness rule (Req 30.1) still applies to corridors and to Tiles outside every Area that are far from a light source. Private_Area darkening (Req 18.5) is unaffected. |
| Phaser for world, React for chrome, bridged by an event bus | Phaser excels at tilemap/sprite/camera rendering; React excels at panels/forms. They share state through a thin typed event layer rather than fighting over the DOM. |

### Research notes informing the design

- **Colyseus** synchronizes a schema-defined room state to clients as delta-encoded binary patches; the default patch rate is 50 ms (20 Hz), which sits inside the required 15–20 Hz window. Disconnect handling uses an `onLeave` hook that can `allowReconnection(client, seconds)` to hold Presence open for a grace window — this maps directly to the 10-second reconnection rules (Req 11.6–11.7, 21.7, 26.5–26.6). Source: [Colyseus state sync](https://docs.colyseus.io/state) and [Reconnection](https://docs.colyseus.io/room/reconnection). Content was rephrased for compliance with licensing restrictions.
- **LiveKit** server SDK exposes room/participant management including selective track subscriptions and a `ParticipantPermission` with a `canSubscribe` flag. We model each Space as one LiveKit room and drive per-pair audibility by updating subscriptions, which lets the server open/close proximity and private-area audio without the client's cooperation. Source: [LiveKit server SDK](https://github.com/livekit/node-sdks/blob/main/packages/livekit-server-sdk/README.md) and [ParticipantPermission](https://docs.livekit.io/server-sdk-js/interfaces/ParticipantPermission.html). Content was rephrased for compliance with licensing restrictions.
- **Yjs** provides a CRDT whose concurrent edits converge to the same state regardless of apply order, which satisfies the whiteboard confluence requirement (Req 25.4) without a custom merge.

## Architecture

```mermaid
graph TB
  subgraph Browser["Hollowmere_Client (browser)"]
    React["React UI<br/>(panels, screens, chrome)"]
    Phaser["Phaser 3 World_Renderer<br/>(tilemap, avatars, lighting, atmosphere)"]
    Bus["Typed client event bus"]
    LKClient["LiveKit client<br/>(publish mic/cam, play remote)"]
    SharedC["shared/ (pure logic)"]
    React <--> Bus
    Phaser <--> Bus
    Bus <--> SharedC
    Bus <--> LKClient
  end

  subgraph Server["Node.js server"]
    Colyseus["World_Server<br/>(Colyseus room per Space)"]
    SpaceSvc["Space_Service"]
    SessionSvc["Session_Service"]
    MediaSvc["Media_Service"]
    ChatSvc["Chat_Service"]
    SharedS["shared/ (pure logic)"]
    Colyseus <--> MediaSvc
    Colyseus <--> ChatSvc
    Colyseus <--> SharedS
  end

  LKServer["LiveKit server<br/>(SFU, one room per Space)"]
  DB[("PostgreSQL<br/>(Prisma)")]
  YjsDoc["Yjs doc per Chalkboard<br/>(hosted in World_Server)"]

  Browser <-->|"WebSocket: movement requests,\nPresence patches, chat, status"| Colyseus
  LKClient <-->|"WebRTC media"| LKServer
  MediaSvc -->|"updateSubscriptions / permissions"| LKServer
  SpaceSvc --> DB
  SessionSvc --> DB
  ChatSvc --> DB
  Colyseus <--> YjsDoc
  React -->|"join token request"| SessionSvc
  SpaceSvc -->|"Invite_Link"| React
```

### Request/connection lifecycle (arrival to call)

```mermaid
sequenceDiagram
  participant V as Visitor browser
  participant S as Session_Service
  participant Sp as Space_Service
  participant W as World_Server (Colyseus)
  participant M as Media_Service
  participant LK as LiveKit

  V->>V: Show lantern loader (<1s)
  V->>S: Open Invite_Link (spaceId)
  S->>Sp: Resolve Space, check Space_Member.banned
  alt invalid / banned
    S-->>V: Error (Space not found / access denied)
  else ok
    S-->>V: Temporary_Session (Guest) or reuse existing
    V->>V: Avatar_Customizer -> Seance_Mirror
    V->>W: joinOrCreate(spaceId, session, avatarConfig, devices)
    W->>W: Create Presence, spawn placement
    W-->>V: Initial state (map ref, all Presence)
    W->>M: Presence changed
    M->>M: Recompute subscription set from Presence
    M->>LK: updateSubscriptions / permissions
    LK-->>V: Remote audio/video for in-range peers
  end
```

### Tick model and client prediction

- The World_Server advances Presence on message receipt and broadcasts delta patches at a fixed patch rate within 15–20 Hz (Colyseus default 50 ms = 20 Hz; configurable via `setPatchRate`).
- Movement is tile-stepped and server-authoritative. The client **predicts** the local avatar immediately (Req 9.7, within 50 ms) and **reconciles** to the authoritative tile when a patch disagrees (Req 9.8, within 200 ms).
- Remote avatars are **interpolated** between received tiles so drawn motion never jumps more than one tile per frame (Req 11.3), except for large corrections which snap (Req 11.8). Stale patches are dropped by sequence/timestamp (Req 11.9).

## Components and Interfaces

### shared/ (pure logic — the property-tested core)

```ts
// ---- Avatar ----
type BodyType = 'bedsheet' | 'skeleton' | 'zombie' | 'vampire'
             | 'witch' | 'plagueDoctor' | 'porcelainDoll' | 'headlessGentleman';
type Aura = 'none' | 'wisps' | 'embers' | 'coldMist' | 'greenGlow' | 'bats';
interface AvatarConfig {
  body: BodyType; outfit: string; head: string;
  accessory: string; tint: string; aura: Aura;
}
function serializeAvatar(c: AvatarConfig): string;            // JSON with all six parts
function deserializeAvatar(s: string): Result<AvatarConfig>;  // validates part ids exist
function isValidAvatarConfig(c: unknown): c is AvatarConfig;

// ---- Map ----
type LayerName = 'floor' | 'walls' | 'objects' | 'aboveAvatar' | 'effects';
interface Tile { col: number; row: number; }
interface MapObject { id: string; type: 'bookshelf' | 'chalkboard'; col: number; row: number;
                      w: number; h: number; props: Record<string, string>; }
interface Area { name: string; type: 'private' | 'spawn' | 'public';
                 col: number; row: number; w: number; h: number; }
interface GameMap {
  width: number; height: number; tileSize: 32;
  layers: Record<LayerName, number[]>;   // length === width*height each
  objects: MapObject[]; areas: Area[];
}
function parseMapFile(json: string, name: string): Result<GameMap>;  // Req 7.2–7.5
function printMapFile(map: GameMap): string;                         // Req 7.6
function collisionSet(map: GameMap): Set<number>;                    // Req 7.8 (index = row*width+col)
function isWalkable(map: GameMap, t: Tile): boolean;

// ---- Movement / pathfinding ----
function isAdjacent4(a: Tile, b: Tile): boolean;
function inBounds(map: GameMap, t: Tile): boolean;
function findPath(map: GameMap, start: Tile, goal: Tile): Tile[] | null; // Req 10.1, 10.4, 10.5
function bfsPathLength(map: GameMap, start: Tile, goal: Tile): number | null; // model oracle

// ---- Rate-limit correction coalescing (Req 8.8, 8.9) ----
// Pure reducer: at most one combined correction per 150 ms window per User.
interface CorrectionState { lastSentAt: number | null; pending: boolean; latest: Tile | null; }
type CorrectionEvent =
  | { type: 'rejected'; at: number; authoritative: Tile }  // a rate-limit rejection
  | { type: 'tick'; at: number };                          // timer fire
function coalesceCorrection(s: CorrectionState, e: CorrectionEvent, windowMs?: number /* 150 */):
  { state: CorrectionState; send: Tile | null };           // send = correction to emit now, or null

// ---- Proximity & areas ----
function tileCenter(t: Tile): { x: number; y: number };
function dist(a: Presence, b: Presence): number;             // Euclidean, tile units
function areaContaining(map: GameMap, t: Tile): Area | null;
function privateAreaIdAt(map: GameMap, t: Tile): string | null;
// Returns the set of ordered pairs that should have a media subscription.
function computeSubscriptions(
  presences: Presence[], map: GameMap,
  cfg: { proximityRadius: number; disconnectRadius: number },
  previous: Set<PairKey>            // for hysteresis (Req 13.3)
): Set<PairKey>;                    // Req 13, 18.6, 18.7

// ---- Distance -> volume ----
function volumeFor(d: number, disconnectRadius: number): number; // 0..100, Req 14.2–14.5

// ---- Remote video quality hysteresis (Req 32.5–32.8) ----
// 'reduced' at count >= 9; 'full' at count <= 6; at 7–8 keep the current state.
function videoQualityTarget(count: number, currentlyReduced: boolean): 'reduced' | 'full';
// Req 32.7: retry after 1 s, 2 s, 4 s, then every 15 s until the change succeeds (no retry cap).
const RESOLUTION_RETRY_DELAYS_MS = [1000, 2000, 4000] as const;
const RESOLUTION_RETRY_STEADY_MS = 15000;

// ---- Interactive objects (Req 23.2, 23.3, 23.8) ----
type Facing = 'up' | 'down' | 'left' | 'right';
// Objects within Chebyshev distance 1 of any occupied Tile are candidates. Pick the smallest
// center distance; ties -> object whose center lies in the 90° (±45°) zone around `facing`,
// measured from the Avatar center; then Map_File order. Returns null when no candidate.
function nearestInteractive(avatar: Tile, facing: Facing, objects: MapObject[]): MapObject | null;
// The single source for both the "Press X" hint and the strengthened highlight.
function interactionView(avatar: Tile, facing: Facing, objects: MapObject[]):
  { hintObjectId: string | null; highlightedObjectId: string | null };

// ---- Lighting (Req 30.1, 30.2, 27.2, 27.6) ----
interface LightSource { col: number; row: number; kind: 'candle' | 'lantern' | 'jackOLantern' | 'aura'; }
// Names of Areas lit as a whole: Ceiling_Lit_Areas plus moonlit outdoor Areas (Req 30.9).
// For the Hollowmere Office: every Area; only the spawn Area (Pumpkin Patch) is moonlit.
function litAreasFor(map: GameMap): { ceilingLit: string[]; moonlit: string[] };
// True when the Tile is within 2 Tiles of any light source or inside any lit Area.
function isLit(map: GameMap, t: Tile, lights: LightSource[], litAreas: string[]): boolean;
// Luminance factor 0..1 applied to the Tile's full-brightness color.
function tileLuminance(map: GameMap, t: Tile, lights: LightSource[], litAreas: string[],
                       opts: { lightsOn: boolean; insidePrivateAreaId: string | null }): number;

// ---- Chat routing (predicates, no I/O) ----
function nearbyRecipients(sender: Presence, all: Presence[], radius: number): UserId[]; // Req 19.1–19.2
function dmAllowed(sender: Member, recipient: Member | null): boolean;                  // Req 19.4,19.10
function validateChatBody(body: string): Result<string>;                               // Req 19.6

// ---- Whiteboard sync (pure decision over ack coverage) ----
function validateWhiteboardText(text: string): Result<string>;   // Req 25.7 (1..500 chars)
// Given the set of pending local update ids and the latest server ack's merged ids
// (derived from the ack state vector), decide whether the not-syncing indicator shows.
function whiteboardNotSyncing(pending: Set<string>, ackedByLatest: Set<string>): boolean; // Req 25.9-25.12

// ---- Palette ----
function isPaletteColor(rgb: [number,number,number]): boolean;   // Req 29.5, 29.11

// ---- Notification queue (Req 20.6–20.8, 31.8–31.12) ----
interface AppNotification {
  id: string; kind: 'generic' | 'dm'; text: string;
  senderId?: string; senderName?: string; unread?: number;  // dm letters only
  createdAt: number; shownAt?: number;                       // shownAt set when it becomes visible
}
interface NotificationQueueState { visible: AppNotification[]; queued: AppNotification[]; } // visible.length <= 3
type NotificationEvent =
  | { type: 'push'; n: AppNotification; now: number }                  // generic notification
  | { type: 'dm'; senderId: string; senderName: string; now: number }  // DM while Chat_Panel closed
  | { type: 'dismiss'; id: string; now: number }                       // click / Escape / letter activated
  | { type: 'tick'; now: number };                                     // timer fire
// A 'dm' event for a sender whose letter is already visible or queued increments that letter's
// `unread` in place; if the letter is visible, it also sets its `shownAt` to `now`, which restarts
// its 5-second removal timer (Req 20.8, 31.9). A 'tick' removes a visible item only when
// now >= shownAt + NOTIFICATION_LIFETIME_MS.
function reduceNotifications(s: NotificationQueueState, e: NotificationEvent): NotificationQueueState;
const NOTIFICATION_MAX_VISIBLE = 3;
const NOTIFICATION_LIFETIME_MS = 5000;
```

`Result<T>` is `{ ok: true; value: T } | { ok: false; error: { field: string; message: string } }` so parse/validation failures name the first failing field (Req 7.3).

`shared/src/spawn.ts` exports `SPAWN_AREA_NAME = 'Pumpkin Patch'`; `findSpawnArea` prefers the spawn Area with that name and otherwise falls back to the first spawn Area, as before (Req 5.1, 5.3).

### Asset_Generator: Hollowmere Office tileset and Template map

The Asset_Generator (`scripts/`) produces the office look defined in `art-direction.md` and the Template map. It keeps the existing framework (seeded RNG, palette-checked PNG writer, staging directory, manifest) and the existing output paths for UI chrome (`ui/*`) and icons (`icons/*`), so client code that loads chrome and icons does not change. Only the tile set and the map change.

**Palette.** `shared/src/palette.ts` mirrors the 64-row table in `art-direction.md`, in table order, with one named constant per id (`birch-light` → `BIRCH_LIGHT`). The 32 existing ids keep their names, so every generator that imports them still compiles; several of their hex values are brighter. `isPaletteColor`, the PNG writer, and `check-assets.ts` all read the palette through `@hollowmere/shared`, so none of them parses the steering file. Only `palette.test.ts` parses it, to check that the two stay in sync (Req 29.5, 29.11).

**Tile groups** (all 32×32, light from the upper left, `void-black` outlines, 3–4 shade ramps):

| Group (path) | Tiles |
|---|---|
| `tiles/floor/` | Calm, low-contrast floors (2–3 close shades, no busy dither or single-pixel speckle, seamless tiling with no visible 32-px grid): `wood` (subtle plank seams), `brick-bond` (tan/beige corridor), `carpet-grey`, `carpet-navy` (flat desk-zone carpet with faint texture), `checker` (soft kitchen tile), `carpet-purple`, `carpet-orange`, `carpet-teal` |
| `tiles/walls/` | For each wall material (`light`, `accent`): `{material}-top` (Wall_Top_Tile) and `{material}-face` (Wall_Front_Face_Tile); Wall_Decor_Tiles drawn on a `light-face`: `wall-picture`, `wall-poster`, `wall-clock`, `wall-banner` (Halloween banner) (Req 29.14). No window tiles. |
| `tiles/objects/` | Single-tile furniture and décor: `office-chair` (back view), `office-chair-front`, `office-chair-left`, `office-chair-right`, `armchair`, `bean-bag`, `potted-plant`, `water-cooler`, `fridge`, `coffee-machine`, `bookshelf`, `jack-o-lantern`, `candle`, `cauldron-coffee-pot`, `ghost-plush`, `cobweb-tl`, `cobweb-tr`, `server-rack`; multi-tile parts: `desk-left`, `desk-right` (clean light top, darker front edge, dark monitor with a colorful screen, keyboard, mouse, and a per-desk personal item), `coffee-table-left`, `coffee-table-mid`, `coffee-table-right` (3 wide, as wide as the sofa it faces), `sofa-left`, `sofa-mid`, `sofa-right`, `kitchen-counter-left`, `kitchen-counter-mid`, `kitchen-counter-right`, `meeting-table-*` (a 3×2 run of tops and front edges), `rug-*` (corner, edge, and center parts `rug-tl`, `rug-tm`, `rug-tr`, `rug-ml`, `rug-mm`, `rug-mr`, `rug-bl`, `rug-bm`, `rug-br`, so a rug tiles to any size of at least 2×2), `reception-counter-left`, `reception-counter-mid`, `reception-counter-right` (seamless Lobby front desk), `vending-machine-top`, `vending-machine-bottom`, `ping-pong-table-tl`, `ping-pong-table-tr`, `ping-pong-table-bl`, `ping-pong-table-br`, `monstera-bottom`, `autumn-tree-trunk-l`, `autumn-tree-trunk-r`. Desk monitors come in screen variants (code, dashboard, design) and a desk may draw a second monitor, a laptop, or a tower; the whiteboard is drawn as a Multi_Tile_Object (`whiteboard-left`, `whiteboard-right`) so it reads larger. |
| `tiles/above/` | Parts an Avatar walks behind: `string-lights` (drawn over wall tops), `monstera-top`, `autumn-tree-crown-tl`, `autumn-tree-crown-tr`, `awning` (over the Lobby front door) |
| `tiles/courtyard/` | `grass` plus the seamless variants `grass-tufts` and `grass-leaves` (same edges as `grass`, details kept inside the Tile), `dirt-path`, `pumpkin`, `tombstone`, `open-grave`, `iron-fence` |
| `tiles/effects/` | `fog`, `dust`, `rain`, `embers` (semi-transparent, unchanged roles) |

Every furniture object and every jack-o'-lantern, candle, cauldron coffee pot, ghost plush, tombstone, and autumn tree gets a Drop_Shadow: `void-black` at alpha 64–96, drawn below and to the right of the object on the object's bottom-row and right-column parts (Req 29.16). Floors and walls are fully opaque.

**Tile index.** `maps/tile-index.json` keeps its `tileSize` and `tiles` entries (`{ id, name, image }`, with `collision` as the only image-less entry) and adds an `objects` table for Multi_Tile_Objects (Req 29.15):

```ts
interface TileIndexObject {
  object: string;                       // 'desk', 'sofa', 'coffee-table', 'kitchen-counter', 'meeting-table', 'rug', 'whiteboard', 'vending-machine', 'ping-pong-table', 'autumn-tree', 'monstera'
  parts: { tile: string;                // tile name, `${object}-${part}`
           dx: number; dy: number;      // offset from the object's top-left cell, in Tiles
           layer: 'floor' | 'objects' | 'aboveAvatar'; }[];
  repeat?: 'x' | 'xy';                  // variable-size object: `parts` is a stretch template
}
interface TileIndex { tileSize: 32; tiles: TileIndexEntry[]; objects: TileIndexObject[]; }
```

**Variable-size objects.** An object with `repeat` lists a template instead of a fixed layout: 3 parts wide for `'x'` (the `reception-counter`, 3×1, any width ≥ 2) and 3×3 for `'xy'` (the `rug`, any W×H ≥ 2×2). The first and last columns (rows) are the ends and the middle column (row) repeats. `sizedParts(obj, w, h)` in `scripts/src/generators/tiles.ts` expands a template to a placed size, and map furnishings give a size for these objects (`['rug', col, row, 5, 3]`). Each template is drawn so its middle parts join without a seam: features stay inside the end parts, and the middle is periodic with a period that divides 32. Map tests check that each placed stretchable object is a full rectangle matching `sizedParts` at its size.

The client's `parseTileIndex` accepts the `objects` table, including `repeat` (which must be `'x'` or `'xy'` with a full 3-wide or 3×3 template), and still rejects malformed input. The renderer draws by tile id exactly as before; the `objects` table is used by the map generator to place parts and by tests to check arrangements (Req 6.15).

**Template map.** `scripts/src/generators/office-map.ts` replaces `manor-map.ts` and writes `maps/hollowmere-office.json` through `printMapFile`, plus the tile index. Exports: `OFFICE_MAP_FILE`, `TILE_INDEX_FILE`, `OFFICE_TILES`, `OFFICE_OBJECTS`, `SPAWN_AREA` (re-using `SPAWN_AREA_NAME` from `shared`), `T` (tile ids), `buildOfficeMap(rng)`, and `officeMapGenerator`. Tile ids are renumbered for the new set; this is safe because no Space has stored a copy of the Template yet (the Space_Service is not built), and from this point ids must stay stable. Layout (60×46 Tiles; walls 2 Tiles tall wherever floor lies below them):

```
row 0-1    outer wall: light-top above light-face (one material along the whole wall);
           wall décor (picture, poster, clock, Halloween banner) on the face. No windows.
row 2-11   | Séance Conference Room | The Library | Focus Room | Crypt Server Room |   (private)
           | cols 1-16              | cols 18-33  | cols 35-42 | cols 44-58        |
             Séance: two meeting-table Multi_Tile_Objects pushed into one 6×2 table,
             centered, chairs evenly on all four sides, the Chalkboard whiteboard centered
             on the back wall; The Library: bookshelves along the back and side walls,
             two reading nooks (two armchairs on a rug each), a reading desk in the middle;
             Focus Room: one desk with a chair, bookshelves, plants, two armchairs;
             Crypt: two mirrored blocks of server racks with a center aisle, cobwebs
row 12-13  wall (top + face) with a doorway into each private room (Focus Room's
           doorway at cols 38-39 opens onto the Lobby/Break Room doorway)
row 14-19  | Open Office (cols 1-20) | Lobby (cols 22-37) | Break Room (cols 39-58) |
             Open Office: five 2-desk pods, each on a navy carpet patch, each chair on the
             Tile below its desk; Break Room: a kitchen-counter run along the back wall
             with a fridge, coffee machine, cauldron, water cooler, and vending machine,
             two mirrored lunch tables, checker floor
row 20-21  wall (top + face) with doorways  |  (Lobby runs rows 14-27)  | wall with doorway
row 22-27  | Game Room (cols 1-20)  |    Lobby    | Lounge (cols 39-58)        |
             Lobby: front desk facing the front door, an orange carpet runner from the
             door, two mirrored lounge sets; Game Room: two mirrored ping-pong tables
             with bean-bag rugs and board-game shelves; Lounge: two mirrored lounge sets
             (a sofa facing a 3-wide coffee table with an armchair at each side, the
             table on a rug) and two armchair corners on rugs
           Side doorways through 1-Tile vertical walls (cols 21 and 38) sit in the top
           two rows of the room, below the horizontal wall, so no wall stub shows above them.
row 28-29  front wall (top + face) with the Lobby front door and awning
row 30-44  Pumpkin Patch (spawn): grass (varied, non-repetitive), dirt paths from the door,
           pumpkins, autumn trees, a small graveyard of tombstones and open graves in one
           corner under a soft, light fog
row 45     iron fence (also columns 0 and 59 in the courtyard)
```

Zones are symmetric and grid-aligned, never scattered; each room reads as full but organized with wide clear walkways and no large empty half. Halloween décor is a sprinkle: jack-o'-lanterns at doorways, cobwebs in corners, string lights along wall tops, a few candles.

Vertical walls between rooms are 1 column of a dedicated vertical wall-side tile (`{material}-side`, a shaded front face seen edge-on) rather than a repeated `{material}-top`, so 1-Tile vertical walls do not band; horizontal walls use `{material}-top` above `{material}-face`. The generator draws no stray wall stub above a side doorway and keeps one wall material across the whole top wall so the material does not change abruptly. Furniture that blocks movement (desks, sofas, coffee tables, kitchen counters, meeting table, vending machines, the ping-pong table, bookshelves, the whiteboard, server racks, fridge, water coolers, tree trunks, tombstones) puts the `collision` id on the walls layer under it; chairs, armchairs, bean bags, rugs, plush, pumpkins, candles, cobwebs, and string lights do not block. Each Area gets at least one décor item; the Cursed_Bookshelf (https `url`) is in The Library and the Chalkboard (drawn as the `whiteboard` Multi_Tile_Object) is in the Séance Conference Room, each with a walkable Tile within 1 Tile (Req 6.6, 6.7). The `rng` only scatters fog wisps (never two side by side), dust, grass variants, and pumpkins; the layout itself is fixed.

**Client and server references.** `client/src/game/world-data.ts` exports `OFFICE_MAP_PATH = 'maps/hollowmere-office.json'` in place of `MANOR_MAP_PATH`; the boot scene and tests use it. The Space_Service copies the same Map_File for the "Hollowmere Office" Template. Regenerating assets replaces `assets/` from staging, so the old `hollowmere-manor.json` and the manor-only tiles (`roof-slate`, `arch-stone`, `fireplace`, `candelabra`, `table`, `wallpaper`, `stone` walls) disappear on the next `npm run assets`.

### World_Server (Colyseus room, one per Space)

- `onCreate`: load the Space's Map via `parseMapFile`, build `collisionSet`, initialize `MapSchema<PresenceSchema>`.
- `onJoin`: validate session + Space_Member (not banned), place spawn (Req 5), set status Available (Req 21.3), add Presence, trigger Media recompute.
- `onMessage('move', req)`: validate adjacency, bounds, collision, rate limit (≤1 accepted step / 200 ms, Req 8.8); update Presence or echo authoritative position back on rejection (Req 8.1–8.3).
  - **Rate-limit corrections (Req 8.9):** rejections caused by the rate limit do not echo per request. Each User has a `CorrectionState` fed to `shared.coalesceCorrection`. The first rate-limit rejection after a quiet window sends one correction immediately. Further rejections inside the same 150 ms window only mark the state pending and record the latest authoritative Tile. A per-User timer fires at `lastSentAt + 150 ms` and sends one combined correction with the latest authoritative Tile, covering every rejection in that window. Adjacency, bounds, and collision rejections (Req 8.1–8.3) that are not rate-limit rejections keep their per-request correction within 150 ms.
- `onMessage('status' | 'avatar' | 'chat')`: validate and apply; broadcast.
- `onMessage('wb:update', { chalkboardId, update, updateId })`: apply the Yjs update to that Chalkboard's doc, broadcast it to the other viewers, and send a `wb:ack` carrying the post-merge state vector back to the originator (Req 25.10). On open, answer `wb:sync` with the current doc state (Req 25.1).
- `onLeave(client, consented)`: if not consented, `allowReconnection(client, 10)`; on timeout or consented leave, save last position (Req 26.2), remove Presence, close media (Req 26.3), broadcast removal.
- After every Presence mutation that changes position/status/area, call `MediaService.sync(spaceId)`.

### Media_Service

Pure decision in `shared.computeSubscriptions`; side effects here. It diffs the desired subscription set against the current LiveKit state and issues `updateSubscriptions`/permission updates. Each Space is one LiveKit room; proximity and private-area audibility are both expressed as the pairwise subscription set, so a user in a private area simply has subscriptions only to co-area peers. After each sync the Media_Service pushes each client its current desired peer set (the pairs from `computeSubscriptions` that include that User), which the client uses to gate retries.

**Call retries (Req 13.10, 13.11, 18.10).** Retries are driven by the Hollowmere_Client. When a Proximity_Call fails to connect within 2 s or drops, the client retries up to 3 times within 10 s, but only while the remote User is still in the desired peer set last pushed by the Media_Service, which means the pair still meets the connect conditions (Req 13.1) or the keep conditions (Req 13.3). When the pair leaves the desired set, the client cancels pending retries for that User and shows no connection-failed indicator. It also clears an indicator that is already shown. The failure indicator appears on the remote User's Portrait_Bar frame only after all 3 retries fail while the pair is still eligible. Private_Area_Call retries: up to 3 retries at 2 s intervals; after all fail, stop auto-retrying and show the error with a Try again button; leaving and re-entering the Private_Area restarts the retries; the error clears when the call connects. The Avatar and Presence stay inside the Private_Area throughout (Req 18.10). Retries never block movement or other calls.

### Space_Service / Session_Service

- `createSpace(userId, templateName, name)` → validates name 1–64 trimmed, template = "Hollowmere Office", copies Template Map, creates Owner member, returns Invite_Link (Req 2). Transactional: any failure leaves nothing (Req 2.8).
- `resolveInvite(token)` → Space or not-found (Req 1.3).
- `issueOrReuseSession(spaceId, existingSession?)` → Temporary_Session with Guest role; reuse if valid (Req 1.2, 1.7); reject banned (Req 1.4).

### Chat_Service

Uses `shared` predicates to pick recipients; stores Everyone/DM messages before delivery (Req 19.5), never stores Nearby. Enforces plain-text rendering on the client (Req 19.7).

### Whiteboard sync (Yjs over Colyseus)

The World_Server holds one Yjs doc per Chalkboard id in memory (Req 25.1, 25.5) and relays updates between the clients viewing that Chalkboard. Three Colyseus message types carry the protocol:

- `wb:update` (client → server): a binary Yjs update plus a client-generated `updateId`. The server applies it to that Chalkboard's doc, then broadcasts it to the other viewers.
- `wb:sync` (server → client): the current doc state (or a diff against a client state vector) sent on open so a newly opened Chalkboard shows the current shared drawing state (Req 25.1).
- `wb:ack` (server → client): a merge acknowledgement the server sends to the originating client after it has applied that client's `wb:update`(s). The ack carries the server's post-merge **Yjs state vector** (and may list the `updateId`s now merged) so the client can tell exactly which of its local updates the shared state now covers.

**Client pending-update tracking and the not-syncing indicator.** The client keeps a set of *pending* local `updateId`s: an id is added when the client emits a `wb:update` and removed when a `wb:ack` whose state vector covers that update arrives. The not-syncing indicator is shown whenever the pending set is non-empty *and* the connection is down or unconfirmed, and cleared only once every pending update is covered by the latest ack:

- On connection loss while the Whiteboard is open, the client shows the not-syncing indicator within 2 s and keeps the user's unsent (pending) edits visible locally (Req 25.8).
- On reconnect, the client resends all pending `wb:update`s and keeps the indicator shown (Req 25.9, 25.11) — it does **not** clear on reconnect alone.
- When a `wb:ack` confirms the server has received and merged every pending update (the ack's state vector covers them all), the client clears the pending set and removes the indicator within 500 ms of receiving that confirmation (Req 25.10).
- While any pending update remains unconfirmed, the indicator stays shown and the pending edits stay visible (Req 25.11).
- A 5-second resend timer runs per outstanding send: if no covering `wb:ack` arrives within 5 s of sending the pending updates, the client resends the still-unconfirmed updates and keeps the indicator shown (Req 25.12). Because Yjs updates are idempotent (applying the same update twice converges to the same state), resending is always safe and never corrupts the merged state.

Throughout, the Whiteboard being open does not affect calls — the client keeps the user's Proximity_Calls and Private_Area_Call active (Req 25.6).

### Client: World_Renderer (Phaser), UI (React), bridge

- **World_Renderer**: layered draw order (Req 6.1), avatars sorted by y, then x, then User id for a stable order (Req 6.2), integer camera zoom (Req 6.16), camera follow+clamp (Req 6.10–6.11), interpolation (Req 11.3), spawn/despawn effects (Req 5, 26.1), name tags/status dots above atmosphere (Req 12), lighting + fog + Lights_On_Mode (Req 27, 30), candle flame on active speaker (Req 17).
  - **Camera zoom (Req 6.16):** a pure `chooseZoom(viewportWidth, tileSize)` returns an integer scale factor (≥2) such that 20–30 Tiles are visible across the width at 1280 px (for 32-px Tiles, 2× shows 20 Tiles at 1280 px). The World scene calls `cam.setZoom(z)` with Phaser `pixelArt`/`roundPixels` on for nearest-neighbor scaling, and `computeCamera` runs in the same Map-pixel space; because `scrollX/scrollY` are in world units, the existing follow+clamp math (Req 6.10, 6.11) is unchanged by the zoom, and `pointerToTile` keeps using `cameras.main.getWorldPoint` so clicks map correctly under zoom. The viewport width/height passed to `computeCamera` are `cam.width / z` and `cam.height / z` (visible world extent), keeping the Avatar centered and the camera clamped to Map edges in zoomed space.
  - **Lighting (Req 30.1, 30.2):** the darkness pass multiplies each Tile by `shared.tileLuminance`. A Tile is *lit* when `isLit` is true: it is within 2 Tiles of a candle, lantern, jack-o'-lantern, or Avatar Aura light source, or it lies in a lit Area from `litAreasFor(map)` (a Ceiling_Lit_Area or an outdoor Area lit by moonlight). For the Hollowmere Office every Area is lit (Req 30.9), so darkness shows only on Tiles outside every Area that are far from a light source. With Lights_On_Mode disabled, only unlit Tiles are capped at ≤40% luminance. Lit Tiles are not capped, and this includes non-walkable Tiles such as walls and furniture. Lit walkable Tiles render at ≥70%. With Lights_On_Mode enabled, the Req 27.2 and 27.6 floors replace these values.
- **Movement_Controller**: keyboard (Req 9) and click-to-move (Req 10) → movement requests + local prediction. A new click while the Avatar is between Tiles is held until the current step finishes; the route is then computed from the Tile where the step ends, and only the latest pending click is used (Req 10.7).
- **Interaction_System**: proximity highlight, "Press X", panel open (Req 23). On every change of the local Avatar's Tile or facing direction, it calls `shared.interactionView`. The hint and the strengthened highlight are both drawn from that single result, so they always mark exactly the object `nearestInteractive` returns, which is also the object X opens (Req 23.2, 23.3, 23.8). The facing tie-break uses a 90° (±45°) zone centered on the facing direction and measured from the Avatar center. The update runs within 100 ms of the change.
- **Client media controller** (LiveKit client wrapper):
  - Holds the User's mic/camera on/off states and selected devices, and applies them to every new call (Req 16.7).
  - Retries Proximity_Calls only while the peer is in the Media_Service's desired peer set (Req 13.10, 13.11). See Media_Service above.
  - **Device failure latch (Req 16.6, 16.8; World only):** when a selected camera or microphone fails or disconnects while the User is in the World, the controller at once stops sending it (mic muted or camera off), shows the matching off icon, records the device's previous on/off state, and keeps the User in the World with all calls open. It then retries starting that device, or another reported device of the same type, for up to 5 s. If a retry succeeds within the 5 s, the controller restores the device's previous on/off state and shows no failure message. If the device still fails when the 5 s ends, the controller stops retrying, sets the device off, sets a `userMustReenable` latch, and shows a message naming the device that failed. The latch applies only after this 5 s retry failure: if the device becomes available again later (for example through a `devicechange` event), it stays muted or off, and only the User's mic or camera toggle clears the latch and turns the device on. This latch applies only in the World. While the Seance_Mirror is open, Req 4.10 applies instead: on disconnect the Seance_Mirror names the device within 2 s and selects another reported device of the same type with that device type's current on/off state kept unchanged, or sets the device to off if no other device of that type remains.
  - **Remote video quality (Req 32.5–32.8):** on every change in the connected-peer count it calls `shared.videoQualityTarget(count, currentlyReduced)`. The target is reduced at 9 or more, kept at 7–8, and restored at 6 or fewer. When the target differs from the current state, it requests the new resolution: ≤320×180 for every peer when reducing, or the pre-reduction resolution when restoring. A failed request keeps the current resolution and retries after `RESOLUTION_RETRY_DELAYS_MS` (1 s, 2 s, 4 s), then every `RESOLUTION_RETRY_STEADY_MS` (15 s) until the change succeeds, with no cap on the number of retries. Before each retry it re-evaluates `videoQualityTarget` and stops retrying as soon as the change is no longer called for.
- **Notification center** (Req 20.6–20.8, 31.8–31.12): React state driven by `shared.reduceNotifications`, so generic notifications and DM letters share one queue.
  - At most 3 notifications are visible. A new item goes on screen if a slot is free; otherwise it is appended to a FIFO queue, and no visible item is removed to make room.
  - Each visible item records `shownAt`, the time it appeared or the time its timer was last restarted. A timer dispatches `tick` at `shownAt + 5000`, and the reducer removes the item only on a `tick` at or after that time or on `dismiss` (click, or Escape while focused). When `shownAt` changes, the timer is rescheduled to the new `shownAt + 5000`.
  - Any removal promotes the queue front in the same reduction, so the next item renders well within 500 ms.
  - A `dm` event is dispatched only while the Chat_Panel is closed. If a letter for that sender is already visible or queued, the reducer increments its `unread` count in place without moving it. If that letter is visible, the reducer also sets its `shownAt` to the event time, which restarts its 5-second timer (Req 20.8). A queued letter has no running timer, so only its count changes. Otherwise it creates one letter with `unread = 1` and enqueues it like any other notification.
  - Activating a letter opens the Chat_Panel on the Direct messages tab with that sender selected and dispatches `dismiss` (Req 20.7).
- **React panels**: Avatar_Customizer, Seance_Mirror, Portrait_Bar, Chat_Panel, People_Panel, Link_Panel, Whiteboard, settings, haunted chrome (Req 31).
  - **Seance_Mirror (Req 4.6):** Camera/mic start off when permission is denied, pending, or unknown; a pending permission that becomes granted while the mirror is open turns that device on.
- **Bridge**: a typed event bus (`emit('presence:update', …)`, `on('avatar:open', …)`) is the only coupling between Phaser and React.

## Data Models

### Persistent (PostgreSQL via Prisma)

```prisma
model User {
  id           String   @id @default(uuid())
  displayName  String   // 1..32 chars
  avatarConfig Json     // serialized AvatarConfig
  createdAt    DateTime @default(now())
  members      SpaceMember[]
  messages     ChatMessage[] @relation("sender")
}

model Space {
  id        String   @id @default(uuid())
  name      String   // 1..64 trimmed
  template  String   // "Hollowmere Office"
  mapJson   Json     // copied from Template at creation
  createdAt DateTime @default(now())
  members   SpaceMember[]
  messages  ChatMessage[]
}

model SpaceMember {
  id       String  @id @default(uuid())
  spaceId  String
  userId   String
  role     Role    // OWNER | ADMIN | MEMBER | GUEST
  banned   Boolean @default(false)
  lastCol  Int?    // saved last position (Req 26.2)
  lastRow  Int?
  lastDir  String? // up|down|left|right
  @@unique([spaceId, userId])      // one member per (space,user) (Req 2.6)
}

enum Role { OWNER ADMIN MEMBER GUEST }

model ChatMessage {
  id          String   @id @default(uuid())
  spaceId     String
  channel     String   // 'everyone' | 'direct'  (Nearby not stored, Req 19.5)
  senderId    String
  recipientId String?  // null/empty for Everyone
  body        String   // 1..2000 chars
  createdAt   DateTime @default(now())
  @@index([spaceId, channel, createdAt])
}
```

A DB-level or application constraint enforces exactly one OWNER per Space (Req 2.3). The Invite_Link is `/s/{inviteCode}`, and the Invite_Code identifies only that Space, making it unique per Space (Req 2.2). The P1 additions change this: the code is a separate `Space.inviteCode` column that the Owner or an Admin can replace (see "P1 Additions: Data model changes"). The models above are the P0 baseline; the P1 section lists every added model and field.

### In-memory (Colyseus schema, synchronized)

```ts
class PresenceSchema extends Schema {
  @type('string') userId: string;
  @type('string') mapId: string;
  @type('number') x: number;          // tile col
  @type('number') y: number;          // tile row
  @type('string') direction: string;  // shared CardinalDirection: north|south|west|east (also the saved lastDir)
  @type('string') status: string;     // 'available'|'busy'|'away'|'dnd'
  @type('string') inPrivateAreaId: string; // '' when none
  @type('string') avatarConfig: string;
  @type('string') name: string;
  @type('number') seq: number;        // monotonic for stale-update rejection (Req 11.9)
}
class SpaceState extends Schema {
  @type({ map: PresenceSchema }) presences = new MapSchema<PresenceSchema>();
}
```

### Map_File format (Tiled-compatible JSON)

A single JSON document with `width`, `height`, `tilewidth/tileheight` = 32, a `layers` array (four tile layers `floor/walls/objects/aboveAvatar` + `effects`, each `data` length = width×height), an object layer carrying MapObjects (with `props` including bookshelf `url`), and an `areas` collection (name, type, rectangle). `walls` layer nonzero tiles define Collision_Tiles. `printMapFile` emits keys in a fixed canonical order so printing is byte-stable (Req 7.7).

### PairKey

`computeSubscriptions` works over `PairKey = ordered "min(userA,userB)|max(userA,userB)"` so the subscription set is symmetric and set operations are cheap.

## P1 Additions

This section designs Requirements 35–56. It grounds each change in the existing code: `server/src/space-world.ts` (SpaceWorld), `space-room.ts` (SpaceRoom), `media-service.ts`, `space-service.ts`, `space-store.ts`, `chat-store.ts`, `server/prisma/schema.prisma`, `shared/src/protocol.ts`, `notifications.ts`, `map.ts`, `spawn.ts`, `client/src/net/people-directory.ts`, `client/src/chat/chat-center.ts`, `client/src/ui/PortraitBar.tsx`, `scripts/src/generators/office-map.ts`, and `TILE_OBJECTS` in `tiles.ts`. P0 behavior is unchanged except where this section lists a change.

### P1 design decisions and rationale

| Decision | Rationale |
|---|---|
| One pure permission module, `shared/src/permissions.ts`, holds the permission table and every targeting rule. The server calls it on every privileged message and HTTP request. The client calls the same functions only to hide controls. | Client and server cannot disagree, and the rules are property-tested (Properties 55–58). |
| All Space-mutating admin actions are room messages (`admin:*`, `desk:*`, `channel:*`), never HTTP writes. HTTP serves reads (members, settings, channels, history, thread, attachments) and file upload. | The SpaceRoom holds the live sessions, so a kick, ban, or role change can act on the target at once. One room per Space is the single writer, so the room's cached role per session cannot go stale. |
| Roles stay `OWNER`, `ADMIN`, `MEMBER`, and `GUEST` (the Prisma enum already has `ADMIN`). Invite-link joiners stay Guests (Req 2.4). Members come only from promotion. | No change to the P0 join flow. See the ambiguity note in the final report. |
| Guests may chat, call, react, wave, ring, knock, edit the whiteboard, and open the Link_Panel. They may not claim a desk, create a channel, upload a file, or share a screen. | Keeps the 60-second demo path complete for a Guest while limiting resource-heavy features. |
| Invite rotation uses a separate `Space.inviteCode` column. The Space id stays the stable primary key, room key, and API path id. | Rotating the code never touches room keys, LiveKit room names, or stored data. The old code simply stops resolving. |
| Kick is a disconnect plus a desk release. Ban is the `banned` flag plus the same disconnect. Both reuse the P0 leave flow, the P0 "Access denied" join path, and `Media_Service` removal. | Smallest change; the join path already rejects banned members (Req 1.4). |
| Desk claims live in the database and in room state (`SpaceState.desks`). A claim is cleared by release, reassignment, kick, ban, or demotion to Guest. | Late joiners get plates from the initial state patch (Req 11.5) with no extra message. |
| The existing Everyone channel becomes the default Topic_Channel `general`. Its rows are backfilled, and `GET /chat?channel=everyone` keeps its shape. | Old clients and stored messages keep working. |
| Screen shares ride the existing pairwise subscription set, so the screen-share audience equals the audio audience by construction. | One decision function (`computeSubscriptions`), no second audience logic to keep in sync (Property 72). |
| Reactions are written with an explicit `on` flag instead of a blind toggle. | A duplicated or retried message cannot flip the state (Property 68). |

### Research notes for the P1 additions

- LiveKit supports screen sharing natively as a video track published like a camera track, and a participant's `ParticipantPermission` carries `canPublishSources`, a list of the track sources it may publish. The Media_Service therefore grants the screen-share source only to roles that hold `screen.share` and revokes it on demotion. Sources: [LiveKit screen sharing](https://docs.livekit.io/transport/media/screenshare/) and [ParticipantPermission](https://docs.livekit.io/server-sdk-js/classes/ParticipantPermission.html). Content was rephrased for compliance with licensing restrictions.
- Colyseus 0.18 lets a room close one client with an application close code (`client.leave(code, reason)`); codes 4000–4999 are free for applications. The kick and ban close codes below use that range.
- Prisma `migrate diff` can compare two schema files and print SQL without a database connection, which fits a build with no dev database.

### Permission model and shared modules

`shared/src/permissions.ts` (pure, no Node or DOM APIs):

```ts
type SpaceRole = 'OWNER' | 'ADMIN' | 'MEMBER' | 'GUEST';           // re-exported by server/space-store.ts
const ROLE_RANK: Record<SpaceRole, number> = { OWNER: 3, ADMIN: 2, MEMBER: 1, GUEST: 0 };
type Permission =
  | 'chat.send' | 'chat.react' | 'chat.deleteOwn' | 'world.interact' | 'media.publish' | 'channel.join'
  | 'channel.create' | 'attachment.upload' | 'desk.claim' | 'screen.share'
  | 'channel.archive' | 'message.deleteAny' | 'desk.assign' | 'members.view' | 'members.moderate' | 'space.settings';
const PERMISSION_MIN_ROLE: Record<Permission, SpaceRole>;          // the table in requirements.md
function hasPermission(role: SpaceRole, p: Permission): boolean;   // rank(role) >= rank(min(p))
function canCreateChannel(role: SpaceRole): boolean;               // hasPermission(role, 'channel.create')
function canAssignDesk(actor: SpaceRole, assignee: SpaceRole | null): boolean; // actor holds desk.assign; assignee non-null and holds desk.claim
function canKick(actor: SpaceRole, target: SpaceRole): boolean;    // actor holds members.moderate && rank(target) < rank(actor)
function canBan(actor: SpaceRole, target: SpaceRole): boolean;     // same rule as canKick
function canUnban(actor: SpaceRole, target: SpaceRole): boolean;   // same rule, target's stored Role
function canChangeRole(actor: SpaceRole, target: SpaceRole, newRole: SpaceRole): boolean;
//   OWNER: target != OWNER && newRole != OWNER.  ADMIN: target in {MEMBER, GUEST} && newRole in {MEMBER, GUEST}.  else false.
// Self-targeting and unknown targets are handled by the wrappers below, which add the identity checks.
interface RoleActor { userId: string; role: SpaceRole }
type TargetedAction = 'role' | 'kick' | 'ban' | 'unban';
function authorizeTargeted(kind: TargetedAction, actor: RoleActor, target: RoleActor, newRole?: SpaceRole): Result<void>;
//   Fails with the single message FORBIDDEN_MESSAGE for self-targeting, rank violations, and an Owner target.
// Roster reducer used by the server transaction and by the invariant property.
interface Roster { members: ReadonlyMap<string, SpaceRole> }
function applyRoleChange(r: Roster, actorId: string, targetId: string, newRole: SpaceRole): Result<Roster>;
```

The wrappers return the same `FORBIDDEN_MESSAGE` ("You do not have permission to do that.") for every failure, whatever the target is, so the denial does not depend on the target (Property 58).

Other new pure modules in `shared/src/` (all exported from the barrel `index.ts`):

| Module | Exports |
|---|---|
| `rate-limit.ts` | `SlidingWindow = { max; windowMs }`, `slidingWindowCheck(state, now, limit)` (generalizes `chatRateCheck`, which stays as is), `RATE_LIMITS` (the table of Req 56.1), `retryAfterMs(state, now, limit)` |
| `desks.ts` | `DeskClaims = ReadonlyMap<deskId, userId>`, `claimDesk`, `releaseDesk`, `assignDesk`, `clearDesk`, `clearUserClaim`, `deskOf`, `desksOf(map)`, `deskVisitTile(map, desk, from)`, `plateLabel(name, maxChars)` |
| `spawn.ts` (extended) | `chooseArrival(map, { replacedTile, deskSeat, saved }, rng): Result<{ tile; source: 'replaced' \| 'desk' \| 'saved' \| 'spawn' }>`; `chooseSpawnTile` stays and calls it without a desk |
| `map.ts` (extended) | `'desk'` added to `MAP_OBJECT_TYPES`; `INTERACTIVE_OBJECT_TYPES = ['bookshelf', 'chalkboard']`; `deskSeat(obj): Tile`; `doorTiles(map, area): Tile[]` |
| `template-desks.ts` | `addTemplateDesks(spaceMap, templateMap): GameMap` (idempotent) |
| `knock.ts` | `knockAreasAvailable(map, avatarTile): Area[]` (Private_Areas within 1 Tile of a Door_Tile that do not contain the Tile) |
| `reactions.ts` | `REACTION_ICONS = ['heart','thumbs-up','laugh','clap','party','ghost']`, `ReactionSet`, `setReaction(set, userId, icon, on)`, `summarizeReactions(set)`, `reactionFloat(tMs, lightsOn)` |
| `channels.ts` | `DEFAULT_CHANNEL_NAME = 'general'`, `CHANNEL_NAME_RULE_MESSAGE`, `validateChannelName(name): Result<string>`, `MAX_CHANNELS_PER_SPACE = 50` |
| `threads.ts` | `mainFeed(messages)`, `replyCounts(messages)`, `threadOf(messages, parentId)`, `threadUnread(...)` |
| `attachments.ts` | `ATTACHMENT_LIMITS`, `sniffAttachmentType(bytes: Uint8Array)`, `validateAttachment({ name, size, head })`, `sanitizeAttachmentName` |
| `screen-share.ts` | `screenShareAudience(sharerId, desired: Set<PairKey>)`, `audioAudience(userId, desired)` (the same `peersOf` over the pair set) |
| `invite.ts` | `rotateInviteCodes(codes: ReadonlyMap<spaceId, code>, spaceId, newCode)`, `resolveInviteCode(codes, code)` for the rotation property (the server's store implements the same contract) |
| `notifications.ts` (extended) | per-letter lifetime and the `ring` event, see "Notification reducer change" |
| `protocol.ts` (extended) | the messages in the next section |

### Protocol additions (`shared/src/protocol.ts`)

Message names are exported constants like the existing ones. All client-to-server payloads are plain objects, validated by `parse*` functions in `server/src/world-actions/*.ts` (non-objects are ignored, bad fields get `action:denied` with reason `invalid`).

| Constant (value) | Direction | Payload |
|---|---|---|
| `ROLE_MESSAGE` (`role`) | S→C, target session | `{ role: SpaceRole }`, sent after join and after every Role change |
| `ACTION_DENIED_MESSAGE` (`action:denied`) | S→C, requester | `{ action: string; reason: 'forbidden' \| 'invalid' \| 'conflict' \| 'not_found' \| 'rate' \| 'dnd'; field?: string; message: string; retryAfterMs?: number }` |
| `SESSION_ENDED_MESSAGE` (`session:ended`) | S→C, then close | `{ reason: 'kicked' \| 'banned'; message: string }`; close codes `KICKED_CLOSE_CODE = 4001`, `BANNED_CLOSE_CODE = 4002` |
| `MEMBERS_CHANGED_MESSAGE` (`members:changed`) | S→C, `members.view` sessions only | `{}` (the panel refetches `GET /members`) |
| `SPACE_RENAMED_MESSAGE` (`space:renamed`) | S→C, all | `{ name: string }` |
| `ADMIN_ROLE_MESSAGE` (`admin:role`) | C→S | `{ userId: string; role: 'ADMIN' \| 'MEMBER' \| 'GUEST' }` |
| `ADMIN_KICK_MESSAGE`, `ADMIN_BAN_MESSAGE`, `ADMIN_UNBAN_MESSAGE` | C→S | `{ userId: string }` |
| `ADMIN_RENAME_MESSAGE` (`admin:rename`) | C→S | `{ name: string }` |
| `ADMIN_ROTATE_INVITE_MESSAGE` (`admin:rotate-invite`) | C→S | `{}` |
| `ADMIN_RESULT_MESSAGE` (`admin:result`) | S→C, requester | `{ action: string; ok: true; inviteLink?: string }` (the only place the new link is sent) |
| `DESK_CLAIM_MESSAGE` (`desk:claim`) | C→S | `{ deskId: string }` (claims, or moves the existing claim) |
| `DESK_RELEASE_MESSAGE` (`desk:release`) | C→S | `{}` |
| `ADMIN_DESK_ASSIGN_MESSAGE` (`admin:desk-assign`), `ADMIN_DESK_CLEAR_MESSAGE` (`admin:desk-clear`) | C→S | `{ deskId: string; userId: string }`, `{ deskId: string }` |
| `WAVE_MESSAGE` (`wave`) | C→S | `{ targetId: string }` |
| `WAVE_RECEIVED_MESSAGE` (`wave:received`) | S→C, target | `{ fromId; fromName }` |
| `WAVE_SHOWN_MESSAGE` (`wave:shown`) | S→C, sender + target + `nearbyRecipients` | `{ userId; at: number }` |
| `KNOCK_MESSAGE` (`knock`) | C→S | `{ areaId: string }` (the Area name, as in `inPrivateAreaId`) |
| `KNOCK_HEARD_MESSAGE` (`knock:heard`) | S→C, Users inside the area, not DND | `{ userId; name; areaId; at }` |
| `KNOCK_RESULT_MESSAGE` (`knock:result`) | S→C, knocker | `{ areaId; delivered: number }` |
| `RING_MESSAGE` (`ring`) | C→S | `{ targetId: string }` |
| `RING_RECEIVED_MESSAGE` (`ring:received`) | S→C, target | `{ fromId; fromName; areaName: string }` |
| `REACTION_MESSAGE` (`reaction`) | C→S | `{ icon: ReactionIcon }` |
| `REACTION_SHOWN_MESSAGE` (`reaction:shown`) | S→C, sender + `nearbyRecipients` | `{ id: string; userId; icon; at }` |
| `CHANNEL_CREATE_MESSAGE`, `CHANNEL_JOIN_MESSAGE`, `CHANNEL_LEAVE_MESSAGE`, `CHANNEL_ARCHIVE_MESSAGE` | C→S | `{ name }`, `{ channelId }`, `{ channelId }`, `{ channelId }` |
| `CHANNEL_CHANGED_MESSAGE` (`channel:changed`) | S→C, all | `{ channel: ChannelInfo }` (`{ id; name; isDefault; archived; createdAt }`) after create or archive; join and leave answer the requester with a `channel:changed` that carries `joined` |
| `CHAT_REACT_MESSAGE` (`chat:react`) | C→S | `{ messageId: string; icon: ReactionIcon; on: boolean }` |
| `CHAT_REACTIONS_MESSAGE` (`chat:reactions`) | S→C, message audience | `{ messageId; reactions: { icon: ReactionIcon; userIds: string[] }[] }` |
| `CHAT_THREAD_MESSAGE` (`chat:thread`) | S→C, parent's audience | `{ parentId; replyCount: number }` |
| `CHAT_DELETE_MESSAGE` (`chat:delete`) | C→S | `{ messageId: string }` |
| `CHAT_DELETED_MESSAGE` (`chat:deleted`) | S→C, message audience | `{ messageId; parentId: string }` |

The existing `chat` request and `chat:message` delivery gain optional fields. `ChatChannel` becomes `'nearby' | 'everyone' | 'dm' | 'channel'`; `'channel'` is a Topic_Channel other than `general`.

```ts
interface ChatSendRequest { /* existing fields */ channelId?: string; parentId?: string; attachmentIds?: string[]; }
interface ChatDelivery   { /* existing fields */ channelId?: string; parentId?: string; replyCount?: number;
                           reactions?: { icon: ReactionIcon; userIds: string[] }[]; attachments?: AttachmentInfo[]; }
interface AttachmentInfo { id: string; name: string; size: number; contentType: string }
```

`channel: 'everyone'` carries no `channelId` on the request; the server maps it to the Space's `general` channel. Thread replies use `parentId` on `everyone` or `channel`. Absent fields keep their P0 meaning, so a P0 payload still works.

### HTTP endpoints and authorization

All routes sit under the existing `/api` router (origin guard, JSON body parser). Each route authenticates the session cookie first, then loads the caller's Space_Member record through the `Permission_Service`, then checks the Permission.

| Route | Who | Response |
|---|---|---|
| `POST /api/join/:inviteCode` (changed: the path segment is now the Invite_Code) | any visitor | existing `JoinedSession` (its `spaceId` is the Space id the client uses for the room and other routes); unknown or replaced code gives the existing 404 not-found |
| `GET /api/spaces/:spaceId/members` | `members.view` | `{ members: MemberListItem[] }`, `MemberListItem = { userId; displayName: string \| null; role; banned; online; deskId: string \| null }` |
| `GET /api/spaces/:spaceId/settings` | `space.settings` | `{ name; inviteLink }` (absolute URL built from the request origin) |
| `GET /api/spaces/:spaceId/channels` | any non-banned member | `{ channels: (ChannelInfo & { joined: boolean })[] }` |
| `GET /api/spaces/:spaceId/chat?channel=everyone` / `?dm=<userId>` | any non-banned member | unchanged shape; Everyone reads `general` and excludes replies |
| `GET /api/spaces/:spaceId/chat?channelId=<id>` | any non-banned member | latest 50 top-level messages of that Topic_Channel, oldest first, with `replyCount`, `reactions`, `attachments` |
| `GET /api/spaces/:spaceId/chat/thread?parentId=<id>` | any non-banned member who can read the parent | `{ parent: ChatDelivery; replies: ChatDelivery[] }` (latest 50, oldest first) |
| `POST /api/spaces/:spaceId/attachments` (optional) | `attachment.upload` | `AttachmentInfo`; body is the raw file (`application/octet-stream`, limit 2 MiB), name in the `X-Attachment-Name` header (URL-encoded) |
| `GET /api/spaces/:spaceId/attachments/:id` (optional) | message reader or uploader | file bytes with `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: sandbox`, `Cache-Control: private, no-store` |

Denial: no or invalid session gives 401 (existing message). A non-member or banned member gets 403 "Access denied" (existing). A member without the Permission gets 403 with `FORBIDDEN_MESSAGE`. Resource lookups that fail for a member who lacks access (an Attachment, a thread parent in a DM) return the same 404 as a missing resource. The Space id in a path is checked against the caller's member record before any resource is loaded.

`online` in the member list comes from an in-process `OnlineRegistry` (`userId` set per Space) that each SpaceRoom updates on join and leave. One room per Space runs in one process, so the registry is exact.

### Data model changes (Prisma)

```prisma
model Space {
  /* existing fields */
  inviteCode       String            @unique   // 22-char base64url; existing rows: = id (see migration)
  channels         Channel[]
  deskClaims       DeskClaim[]
  moderationEvents ModerationEvent[]
  attachments      Attachment[]
}

model DeskClaim {
  id           String   @id @default(uuid())
  spaceId      String
  deskId       String   // the Desk MapObject id in the Space's map
  userId       String
  assignedById String?  // null for a self-claim
  createdAt    DateTime @default(now())
  space        Space    @relation(fields: [spaceId], references: [id], onDelete: Cascade)
  user         User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  @@unique([spaceId, deskId])   // one member per desk
  @@unique([spaceId, userId])   // one desk per member
}

model Channel {
  id          String          @id @default(uuid())
  spaceId     String
  name        String          // lowercase letters, digits, hyphens, 1..32
  isDefault   Boolean         @default(false)   // the `general` channel (Everyone)
  createdById String?
  createdAt   DateTime        @default(now())
  archivedAt  DateTime?
  space       Space           @relation(fields: [spaceId], references: [id], onDelete: Cascade)
  members     ChannelMember[]
  messages    ChatMessage[]
  @@unique([spaceId, name])
}

model ChannelMember {   // `general` has no rows: every Space_Member is implicitly joined
  channelId String
  userId    String
  joinedAt  DateTime @default(now())
  channel   Channel  @relation(fields: [channelId], references: [id], onDelete: Cascade)
  user      User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  @@id([channelId, userId])
}

model ChatMessage {
  /* existing fields; `channel` is now 'everyone' | 'channel' | 'direct' */
  channelId   String?                 // set for 'everyone' (the general channel) and 'channel'
  parentId    String?                 // set only for a Thread reply
  channelRef  Channel?       @relation(fields: [channelId], references: [id], onDelete: Cascade)
  parent      ChatMessage?   @relation("thread", fields: [parentId], references: [id], onDelete: Cascade)
  replies     ChatMessage[]  @relation("thread")
  reactions   MessageReaction[]
  attachments Attachment[]
  @@index([channelId, parentId, createdAt])
  @@index([parentId, createdAt])
}

model MessageReaction {
  messageId String
  userId    String
  icon      String   // one of the six ids; validated in the application
  createdAt DateTime @default(now())
  message   ChatMessage @relation(fields: [messageId], references: [id], onDelete: Cascade)
  @@id([messageId, userId, icon])   // one record per (message, user, icon)
}

enum ModerationKind { ROLE_CHANGE KICK BAN UNBAN SPACE_RENAME INVITE_ROTATE DESK_ASSIGN DESK_CLEAR MESSAGE_DELETE CHANNEL_ARCHIVE }

model ModerationEvent {
  id        String         @id @default(uuid())
  spaceId   String
  actorId   String
  targetId  String?
  kind      ModerationKind
  detail    Json?          // e.g. { from: 'MEMBER', to: 'ADMIN' }; never message bodies or invite codes
  createdAt DateTime       @default(now())
  space     Space          @relation(fields: [spaceId], references: [id], onDelete: Cascade)
  @@index([spaceId, createdAt])
}

model Attachment {   // optional feature
  id          String       @id @default(uuid())
  spaceId     String
  uploaderId  String
  messageId   String?      // null until the message is sent
  name        String       // sanitized display name
  contentType String       // sniffed
  size        Int
  blobKey     String       @unique
  createdAt   DateTime     @default(now())
  space       Space        @relation(fields: [spaceId], references: [id], onDelete: Cascade)
  message     ChatMessage? @relation(fields: [messageId], references: [id], onDelete: Cascade)
  @@index([spaceId])
  @@index([messageId])
}
```

`Role` keeps its four values (`ADMIN` is already in the enum). The "exactly one Owner" rule stays an application rule enforced inside each store transaction, as `createSpace` already does (count of OWNER rows must be 1 after the change). A partial unique index is not used because Prisma's schema cannot express it and later `migrate diff` runs would report drift.

**Migration** (`server/prisma/migrations/<timestamp>_phase1/migration.sql`): generated with `npx prisma migrate diff --from-schema <copy of the old schema.prisma> --to-schema server/prisma/schema.prisma --script` (older Prisma versions name the flags `--from-schema-datamodel` and `--to-schema-datamodel`; check `--help`), which needs no database. The generated `ALTER TABLE "Space" ADD COLUMN "inviteCode" TEXT NOT NULL` fails on existing rows, so the task hand-edits it to four steps: add the column nullable, `UPDATE "Space" SET "inviteCode" = "id"`, set `NOT NULL`, create the unique index. The migration then adds the `general` channel for every Space (`INSERT INTO "Channel" ... SELECT gen_random_uuid()::text, "id", 'general', true ...`) and backfills `ChatMessage.channelId` for `channel = 'everyone'` rows. A unit test reads the SQL file and asserts these statements, since no database exists in dev.

**In-memory stores.** Each new store has a memory implementation next to its interface, in the style of `MemorySpaceStore` and `MemoryChatStore`, selected by the existing store-mode config: `SpaceStore` (extended), `ChannelStore`, `ReactionStore`, `AttachmentStore`, and `BlobStore` (`MemoryBlobStore`, `LocalDiskBlobStore`, and an `S3BlobStore` that takes an endpoint, bucket, region, and credentials from environment variables). `ChatStore` gains the thread, channel, delete, and reaction queries.

### Server components

**`Permission_Service`** (`server/src/permission-service.ts`). `authorize(spaceId, userId, permission): Promise<Result<MemberRecord>>` loads the Space_Member record, returns the "Access denied" error for a missing or banned member, and applies `hasPermission`. `authorizeTargeted(...)` loads actor and target records and applies `authorizeTargeted` from `shared`. Both return the same `FORBIDDEN_MESSAGE` error for every denial. Each SpaceRoom session also caches `{ role }`. The room updates the cache whenever it applies a Role change or a ban, so high-frequency messages (`reaction`, `wave`, `chat:react`) use the cache while every privileged message (`admin:*`, `desk:assign`, `channel:create`, uploads) re-reads the record from the store.

**`ModerationService`** (`server/src/moderation-service.ts`) runs `changeRole`, `kick`, `ban`, `unban`, `renameSpace`, `rotateInvite`, `assignDesk`, `clearDesk`, `deleteMessageAsModerator`, and `archiveChannel`. Each state-changing action runs in one `SpaceStore.transaction`: it re-reads the actor and target records, re-checks the rule with the shared functions, writes the change and the `ModerationEvent`, and returns the result. `changeRole` asserts that exactly one OWNER remains and clears the target's `DeskClaim` when the new Role is GUEST. `ban` sets `banned`, deletes the target's `DeskClaim`, and appends the event. The service returns what the room must do after commit (disconnect, role push, media update, state patch), and the room performs those effects, so a rolled-back transaction has no live effect.

**`SpaceRoom` and `SpaceWorld`.** To keep `space-world.ts` (813 lines) from growing further, the new message handlers live in `server/src/world-actions/` as factories that take a narrow `WorldContext` (session lookup, presence read, send, broadcast, role cache): `admin-actions.ts`, `desk-actions.ts`, `quick-actions.ts` (wave, knock, ring, reaction), and `chat-actions.ts` (channels, reactions, threads, deletion). `space-room.ts` registers them with `onMessage`. `SpaceWorld` changes are limited to: a `role` field on `Session`, a `desks` loader call in `join`, `chooseArrival` instead of `chooseSpawnTile`, a `disconnect(userId, reason)` method, and a name update hook that copies a changed display name into `SpaceState.desks`.

- **Kick and ban.** `world.disconnectUser(userId, reason)` sends each of the User's sessions `session:ended`, then `client.leave(KICKED_CLOSE_CODE | BANNED_CLOSE_CODE)`. Colyseus then calls `onLeave`, which runs the P0 leave flow (save position, remove Presence, `media.left`). The room also calls `media.eject(userId)`, which removes the participant from LiveKit at once without waiting for the 100 ms recompute window.
- **Role push.** `setRole(userId, role)` updates the cached role on every session of the User and sends `role`. When the new Role is GUEST, the room also calls `media.roleChanged(userId, { canShareScreen: false })`.
- **Rename.** `renameSpace` broadcasts `space:renamed`. A changed user display name goes through the existing `avatar` message, and `SpaceWorld.avatar` additionally sets `SpaceState.desks[deskId].name` when that User holds a Desk.
- **Invite rotation.** The new Invite_Link goes only to the requester in `admin:result`. Existing sessions and the reconnection window are untouched, because the room joins by Space id and member record, never by the code.

**Space_Service changes.** `createSpace` generates `inviteCode` with the same 16-byte base64url generator as ids (a second call, so it differs from the id) and returns `inviteLinkFor(inviteCode)`. `resolveInvite(link)` calls `store.findSpaceByInviteCode(code)`. `SessionService.join(inviteCode, token)` resolves the code, then proceeds exactly as before with `space.id`. `parseInviteLink` is unchanged (22-character check). `rotateInvite` picks a fresh code, retries on a unique-constraint collision, and stores it with its event in one transaction. A startup task `upgradeSpaceMaps(store, template)` calls `addTemplateDesks` on every Space whose map has no desk and saves the result.

**`SpaceStore` additions** (all on `SpaceTx`, so they run inside transactions): `findSpaceByInviteCode`, `setMemberRole`, `setBanned`, `listMembers(spaceId)` (joins `User.displayName`), `renameSpace`, `setInviteCode`, `listDeskClaims`, `upsertDeskClaim`, `deleteDeskClaimByDesk`, `deleteDeskClaimByUser`, `appendModerationEvent`. `SpaceRecord` gains `inviteCode`.

### Desks

**Map_File change.** `MAP_OBJECT_TYPES` becomes `['bookshelf', 'chalkboard', 'desk']`. A desk object is `{ id, type: 'desk', col, row, w, h, props: { area, seatCol, seatRow } }`. `parseMapFile` adds, after the existing MapObject checks, for each desk: integer `seatCol` and `seatRow` inside the bounds, the seat Tile walkable and within Chebyshev distance 1 of the rectangle, a non-empty `area`, and an id that no other desk uses; failures name the file and the MapObject (Req 42.3). `printMapFile` already prints every MapObject with its props in canonical order, so the round trip needs no new code beyond the generator for Property 60. Existing Map_Files have no desks and stay valid. `nearestInteractive` and `interactionView` filter with `INTERACTIVE_OBJECT_TYPES`, so a desk is never highlighted or opened with X (Property 53 holds with desks in the object list). `SpaceRoom` already filters chalkboards by type.

**Generator.** `office-map.ts` collects desk placements while it places furniture. For each `desk`, `desk-dual`, and `desk-laptop` placement inside the `Open Office` and `Focus Room` rectangles, it emits a MapObject with id `desk-open-office-N` or `desk-focus-room-N` (`N` counts in row-major order of the top-left cell, starting at 1), rectangle = the 2×1 Tiles of the object, `area` = the Area name, and the seat = the Tile directly below one of its two cells that holds an `office-chair` placement (the pods place chairs under the outer cells; the Focus Room chair is at (38, 5)). The Library's reading desk is not emitted. A test asserts 10 desks in the Open Office, 1 in the Focus Room, unique ids, walkable seats, and a chair on every seat.

**Existing Spaces.** `addTemplateDesks(spaceMap, templateMap)` copies the Template's desk objects into a Space map that has none, after checking that the Space's `objects` and `walls` layers equal the Template's at every desk cell (an edited map is skipped and logged). It returns the input unchanged when a desk already exists (Property 63).

**Claims.** `shared/src/desks.ts` holds the pure reducer: `claimDesk(claims, deskId, userId)` fails with `conflict` if another User holds the Desk and otherwise sets the claim after removing the User's previous claim. `assignDesk` removes the Desk's current claim and the assignee's previous claim, then sets the new one. `clearDesk`, `releaseDesk`, and `clearUserClaim` remove entries. Every operation keeps the `deskId → userId` map injective in both directions (Property 59). The room applies the reducer in memory, writes through `SpaceStore` (`upsertDeskClaim` and the two deletes), and mirrors the result in `SpaceState.desks`.

**Room state.**

```ts
class DeskSchema extends Schema {
  @type('string') deskId: string;
  @type('string') userId: string;
  @type('string') name: string;   // the owner's current display name; '' draws "Unnamed visitor"
}
// SpaceState gains: @type({ map: DeskSchema }) desks = new MapSchema<DeskSchema>();   // keyed by deskId
```

The room loads claims in `onCreate`, drops any whose `deskId` is not in the map (Req 42.14), and fills names from the `User` records. An offline owner's plate shows the name stored at load time.

**Arrival.** `chooseArrival` orders: the live-session replacement Tile, then the claimed Desk's seat Tile, then the saved Tile, then a random Pumpkin Patch Tile. A candidate is used only when `inBounds` and `isWalkable` hold (Property 61). The spawn effect choice stays on the client in `avatar-effects.ts`, which now returns `fade-in` for a Tile equal to a claimed desk's seat Tile (the client reads `SpaceState.desks` and the map's desk objects) and keeps `rise-from-grave` for the spawn Area and `fade-in` for the Lobby.

**Client.** `client/src/desks/desk-store.ts` is a React external store (like `PeopleDirectory`) fed by `space-state.ts`; it exposes `deskByUser`, `deskById`, and the local User's claim. `DeskChip.tsx` (the claim, move, release chip), a "Go to my desk" button in the World chrome, and a `Visit desk` action in `PeoplePanel.tsx` use the bus events `desk:go` and `desk:visit` (handled by `world-scene.ts`, which calls `movement.click(tile)` after cancelling Follow and Locate; `deskVisitTile` picks the visit Tile). A Phaser `NamePlateView` draws one `ui/name-plate` three-slice per entry of `SpaceState.desks`, at the desk's top edge (`y = desk.row * 32 - 6`), at the objects-layer depth, and shortens text with `plateLabel(name, 12)` (fits 64 world pixels at 8 px). Plates update from state patches within the patch interval.

### Quick interactions and World reactions

`server/src/world-actions/quick-actions.ts` implements all four.

- **Wave.** Validate `targetId` (string, not self, has a Presence on the same Map, not DND), check the per-target and global rate windows, then send `wave:received` to the target's session and `wave:shown` to the sender, the target, and `nearbyRecipients(sender, presences, proximityRadius)`. DND gives reason `dnd` to the sender only. The client turns `wave:received` into a generic letter ("{name} waved at you", 5 s) and `wave:shown` into a 2-second `WaveIconView` over the sender's Avatar (static in Lights_On_Mode).
- **Knock.** Validate that `areaId` names a Private_Area of the map and that the knocker's `inPrivateAreaId` differs. Recipients are the Presences whose `inPrivateAreaId` equals the Area and whose status is not DND. Send `knock:heard` to each and `knock:result { delivered }` to the knocker. The client draws `effects/knock` at `doorTiles(map, area)[0]` (row-major first) for 3 s, only for recipients. The door action in the World chrome uses `knockAreasAvailable(map, localTile)` (Property 65), and the People_Panel shows Knock on rows whose Area is a Private_Area the local Avatar is not in.
- **Ring.** Validate like Wave. The server fills `areaName` from `areaContaining(map, ringerTile)?.name ?? ''` and sends `ring:received`. The client dispatches a `ring` notification event (below). Go calls a new `RingGo` routine in the Movement_Controller: it reads the ringer's current Tile from `PeopleDirectory`, picks the best of the four neighbors of that Tile with `findPath` (shortest route wins), starts one route, and dispatches `dismiss`. A ringer inside a Private_Area is not special-cased: the neighbor Tiles inside the room are valid targets. With no route, it shows the "cannot find a way" message.
- **World reactions.** `reaction { icon }` is validated against `REACTION_ICONS`, rate checked (6 per 3 s), then `reaction:shown { id, userId, icon, at }` goes to the sender and `nearbyRecipients`. The client keeps up to 6 `ReactionSprite`s per Avatar (oldest removed on the seventh), each placed by `reactionFloat(elapsedMs, lightsOn)` which returns `{ dy, alpha }`: `dy = lightsOn ? 0 : 24 * min(t, 2000) / 2000`, `alpha = 1 - min(t, 2000) / 2000` (Property 67). The picker (`ReactionPicker.tsx`) lives in the World chrome; the number keys 1–6 are handled by a `reaction-keys.ts` handler that uses the existing `text-focus.ts` check, so it does nothing while a text input has focus.

### Notification reducer change

`shared/src/notifications.ts` gains a per-letter lifetime and a `ring` event; ordinary letters keep every rule.

```ts
export const RING_LETTER_LIFETIME_MS = 30000;
interface AppNotification {
  id: string; kind: 'generic' | 'dm' | 'ring'; text: string;
  senderId?: string; senderName?: string; unread?: number;      // dm letters
  action?: { type: 'go'; userId: string };                      // ring letters
  lifetimeMs?: number;                                          // default NOTIFICATION_LIFETIME_MS
  createdAt: number; shownAt?: number;
}
type NotificationEvent = /* existing events */
  | { type: 'ring'; fromId: string; fromName: string; areaName: string; now: number };
```

- A `tick` removes a visible item when `now >= shownAt + (lifetimeMs ?? NOTIFICATION_LIFETIME_MS)`. `nextNotificationDeadline` uses the same per-item lifetime. Existing `push`, `dm`, `dismiss`, and promotion logic is unchanged, so Properties 49–52 hold as written.
- A `ring` event for a ringer whose `ring` letter is visible or queued updates that letter's `text` in place, and sets `shownAt = now` when it is visible (restarting its 30 s timer), keeping its position. Otherwise it creates one letter with `lifetimeMs = 30000` and `action = { type: 'go', userId: fromId }` and places it like any other (Property 66).
- `NotificationLetters.tsx` renders a "Go" button on a `ring` letter and calls the `ring-go` bus event, then dispatches `dismiss`.
- Generic letters ("{name} waved at you", "{name} is knocking on {Area}", "Your desk was reassigned") use `push` with the 5 s default.

### Workplace chat

**Channels.** `ChannelStore` (`list(spaceId)`, `create`, `archive`, `join`, `leave`, `membersOf(channelId)`, `isMember`, `findByName`) with memory and Prisma versions. `general` is created by `createSpace` (inside its transaction) and by the migration. The room keeps `channelMembers: Map<channelId, Set<userId>>` loaded lazily. Delivery picks sessions by that set for `channel` messages and sends to every connected User for `everyone`. A Space has at most 50 channels (`MAX_CHANNELS_PER_SPACE`). `validateChannelName` accepts exactly `^[a-z0-9-]{1,32}$` and returns the Result error `{ field: 'name', message: CHANNEL_NAME_RULE_MESSAGE }` otherwise (Property 70); uniqueness is checked by the store against `(spaceId, name)`.

**Everyone ↔ general mapping.** `ChatStore.insert` writes `channelId = general.id` for `channel: 'everyone'`. `recentEveryone(spaceId, limit)` becomes `recentChannel(spaceId, channelId, limit)` plus a compatibility wrapper that resolves `general`. Both exclude rows with a `parentId`. Existing stored messages keep working through the migration backfill.

**Reactions.** `ReactionStore` (`set(messageId, userId, icon, on)`, `summary(messageIds)`) uses the pure `setReaction`/`summarizeReactions` in the memory version, and a single `INSERT ... ON CONFLICT DO NOTHING` or `DELETE` in the Prisma version. The room checks read access with `canReadMessage(message, userId)` (everyone: any member; channel: any member, because Topic_Channels are public to read; dm: sender or recipient), and sends the same `not_found` denial for a missing message and for no access. The audience for `chat:reactions` is: all connected (everyone), the joined members (channel), the two parties (dm) (Property 69).

**Threads.** `chat-actions.ts` accepts `parentId` on `chat` for `everyone` and `channel`. It loads the parent, checks it is top-level, in this Space, not a DM, and in a non-archived channel, stores the reply, delivers `chat:message` (with `parentId`) to the parent's audience, and sends `chat:thread { parentId, replyCount }`. `replyCount` comes from `ChatStore.countReplies(parentId)`, and the history queries return `replyCount` with each top-level row. `shared/src/threads.ts` has the pure `mainFeed` and `replyCounts` the client reducer uses to keep its counts consistent with received events (Property 71). `chat-state.ts` gains `threads: Record<parentId, { replies; participants; unread }>`; the unread rule is `threadUnread`: replies by others after the last open, counted only for the parent's author and for Users who have replied.

**Deletion.** `chat:delete { messageId }` loads the message; the actor may delete when `message.senderId === actor` (any stored message) or when they hold `message.deleteAny` and the message is `everyone` or `channel`. DMs by other Users are never deletable. On success the store deletes the row (cascade removes reactions, replies, and attachments), the room deletes blobs, appends a `MESSAGE_DELETE` event when the actor is not the sender, and sends `chat:deleted` to the audience.

**Client.** `chat-center.ts` gains `channels`, `threads`, and `reactions` state through `chat-state.ts` actions (`channelsLoaded`, `channelChanged`, `reactionsChanged`, `threadChanged`, `deleted`) and new send helpers (`react`, `reply`, `deleteMessage`, `createChannel`, `joinChannel`, `leaveChannel`). `ChatPanel.tsx` gains the Channels tab, a message action row (react, reply, delete), reaction chips, the "N replies" control, and a `ThreadView` component. `chat-api.ts` gains `fetchChannels`, `fetchChannelHistory`, and `fetchThread`.

**Attachments (optional).** `shared/src/attachments.ts`:

```ts
const ATTACHMENT_LIMITS = { maxBytes: 2_097_152, maxPerMessage: 3, maxNameLength: 100 } as const;
type AttachmentType = 'png' | 'jpeg' | 'gif' | 'webp' | 'pdf' | 'txt';
function sniffAttachmentType(bytes: Uint8Array): AttachmentType | null;
//  png 89 50 4E 47 0D 0A 1A 0A; jpeg FF D8 FF; gif "GIF87a" or "GIF89a"; webp "RIFF"+4 bytes+"WEBP";
//  pdf "%PDF-"; txt: valid UTF-8 without a NUL byte (checked over the whole body, not only the head).
function validateAttachment(input: { name: string; size: number; bytes: Uint8Array }): Result<{ name: string; type: AttachmentType; contentType: string }>;
//  extension map: png→png, jpeg→jpg|jpeg, gif→gif, webp→webp, pdf→pdf, txt→txt; svg/html/others → rejected.
```

The upload route reads the body with a hard 2 MiB limit, calls `validateAttachment` on the bytes, checks the per-user rate window and the per-Space quota (`AttachmentStore.totalBytes(spaceId)` plus the new size must be at most 200 MiB), writes the blob through `BlobStore.put(key, bytes)` with `key = <spaceId>/<uuid>`, and stores the metadata with `messageId = null`. `chat` with `attachmentIds` verifies each id (uploader is the sender, same Space, unattached, at most 3), attaches them in the same transaction as the message insert, and delivers `attachments` in `ChatDelivery`. A `sweepOrphans` job runs every 10 minutes: it deletes unattached rows older than 1 hour and any blob without a row. There is no virus scanning (documented limitation). The client shows chips and downloads through a normal link request with the session cookie; no inline rendering.

### Screen sharing (Media_Service changes)

**LiveKitGateway.** `createToken(room, identity, name, opts: { canShareScreen: boolean })` sets the grant's `canPublishSources` to `['camera', 'microphone']`, plus `'screen_share'` when `canShareScreen`. A new `setScreenSharePermission(room, identity, allowed)` calls `RoomServiceClient.updateParticipant` with the same source list, which LiveKit applies to the connected participant (and unpublishes a source that is no longer allowed). `ListedParticipant` gains `screenTrackSids: string[]`, the subset of `trackSids` whose source is screen share. Existing fakes keep working because `screenTrackSids` is optional and defaults to `[]`.

**SpaceMedia.** `SpaceMediaOptions` gains `canShareScreen(userId): boolean` (reads the room's role cache). `SpaceMedia` gains `roleChanged(userId)` (calls `setScreenSharePermission` and `presenceChanged()`), and `eject(userId)` (adds the User to a permanent `ejected` set for the life of the room, removes the participant now, and removes it again whenever a listing shows it). In `applyOne`, the target track set for subscriber S is the union of `tracks(peer)` over `peersOf(S)`, minus `screenTrackSids(peer)` when `canShareScreen(peer)` is false. Screen tracks need no separate audience rule: `peersOf` is the pair set from `computeSubscriptions`, so S receives P's screen track exactly when S receives P's audio (Property 72). The `desired` set is recomputed on movement, status change, Private_Area entry and exit, and leave through the existing `presenceChanged`/`left` hooks, which gives the same 2-second timing as audio. `screenShareAudience(sharerId, desired)` in `shared/src/screen-share.ts` is the pure statement of that rule, used by the property test and by a unit test that drives `SpaceMediaSync` with a fake gateway.

**Decisions.** Video only, no tab audio (no echo, one fewer permission prompt). Members and above may share. Shares do not count toward the connected-peer count that drives the 320×180 reduction, and `video-quality.ts` never requests a reduced layer for a screen track.

**Client.** `media-adapter.ts` adds `startScreenShare()`, `stopScreenShare()`, and `onRemoteScreens(cb)`; `livekit-adapter.ts` implements them with `localParticipant.setScreenShareEnabled(true, { audio: false, video: { frameRate: { max: 15 } } })` and the `TrackSubscribed`/`TrackUnsubscribed`/`TrackUnpublished` room events filtered by `Track.Source.ScreenShare`. The browser's Stop-sharing button ends the captured track, which triggers `LocalTrackUnpublished`; the controller then updates its state within 500 ms. A pure `classifyShareError(error)` maps `NotAllowedError` with a "denied by system" or permission message to `denied`, other `NotAllowedError` and `AbortError` to `cancelled`, a missing `getDisplayMedia` to `unsupported`, and everything else to `failed`. `media-controller.ts` snapshots gain `sharing: boolean` and `screens: RemoteScreen[]`. `portrait-frames.ts` returns a `PortraitFrame` union with `kind: 'camera' | 'screen'`, a frame key `userId` or `screen:userId`, and the screen frame placed right after its owner's camera frame; `toggleEnlarged` and `enlargedAfter` work on that key, so the one-enlarged rule covers both kinds. In `PortraitBar.tsx`, a screen frame reuses `PortraitVideo`'s liveness hook with a "Waiting for {Name}'s screen" placeholder, gets no `data-speaking` glow, and when enlarged uses `width: max(80vw, …)` and `height: max(80vh, …)` with `object-fit: contain`. `MediaControls.tsx` gains the share button (`icons/screen-share.png`), hidden in basic mode and for Guests, with the `wax-red` dot and "Sharing, visible to N" text while sharing. Lights_On_Mode removes the enlarge transition.

### Members panel and settings (client)

`client/src/admin/` holds `members-api.ts` (`fetchMembers`, `fetchSettings`), `members-store.ts` (a React external store refreshed on `members:changed` and on open), `admin-actions.ts` (typed senders for the `admin:*` messages that await `admin:result` or `action:denied` for the same action), and `role-menu.ts` (pure `rowActions(localRole, row)` that lists the allowed actions using `canChangeRole`, `canKick`, `canBan`, `canUnban`, and `canAssignDesk`). `MembersPanel.tsx` is a `HauntedPanel` with a member list (name, role, online dot, desk), a Banned section with Unban, per-row actions (role select, Kick, Ban, Assign desk or Clear desk), and a settings block with a name field (Req 40.7), the invite link, a copy button, and a "Generate fresh invite link" action with a confirm step. It is opened from a new control in the World chrome that is rendered only when the local role holds `members.view`. The local role comes from the `role` message into `role-store.ts`, which also drives the Guest restrictions on the desk chip, channel creation, the share button, and the upload button. Every control is also hidden or disabled for roles that lack the Permission, and the server denies regardless.

`SpaceConnection` handles `session:ended`: it sets a terminal state, stops its reconnect logic, and shows `SessionEndedScreen` ("You were removed from the World by a Space admin. Open the invite link to return." with a Rejoin button, or the access-denied message for a ban).

### Asset_Generator additions

`scripts/src/generators/icons.ts` gains a 16×16 group (reaction icons and glyphs), `ui-chrome.ts` gains `ui/name-plate.png`, `effects.ts` gains `effects/knock.png` (3 frames), and `sounds.ts` gains `knock.wav` and `ring.wav`. All use palette constants and the existing seeded RNG, and follow the new rules in `art-direction.md` (P1 Additions). `scripts/src/check-assets.ts` gains the required-asset and size checks of Req 55.6, and `assets/manifest.json` lists the new files through the existing writer. Property 37 and Property 36 cover them without change.

### Rate limiter

`slidingWindowCheck(state: readonly number[], now, { max, windowMs })` returns `{ allowed, state, retryAfterMs }`: it drops timestamps at or before `now - windowMs`, allows when fewer than `max` remain, and appends `now` only when allowed. `server/src/rate-limits.ts` keeps `Map<userId, Map<bucketKey, readonly number[]>>` where `bucketKey` is `wave:{targetId}`, `wave:*`, `knock:{areaId}`, `knock:*`, `ring:{targetId}`, `ring:*`, `reaction`, `chat-react`, `channel-create`, `desk`, `admin`, and `upload`. A request needs every applicable bucket to allow it, and the buckets record the request only when all allow it. The existing chat limiter keeps its own state for `chat`, thread replies, and channel messages.

### Rollout order and compatibility

1. Schema, migration, `ADMIN` already present, shared modules, protocol constants.
2. Roles, Members panel, kick and ban, settings and invite rotation.
3. Desks (map change and generator first, then claims, then client).
4. Quick interactions and World reactions (assets and notification change first).
5. Chat reactions, threads, channels.
6. Screen sharing.
7. Optional file uploads.

A P0 client talking to a P1 server keeps working: new message fields are optional, `chat?channel=everyone` keeps its shape, and the join path accepts the old Space id as an Invite_Code until a rotation replaces it. The one intentional break is a replaced Invite_Code, which returns "Space not found" by design.


## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

All properties below target pure functions in `shared/` and are implemented with fast-check at a minimum of 100 iterations each.

### Property 1: Avatar_Config serialization round-trip

*For any* valid Avatar_Config, deserializing the result of serializing it produces an Avatar_Config equal to the original in all six parts (body, outfit, head, accessory, tint, aura), and the serialized JSON contains all six parts.

**Validates: Requirements 3.8, 3.9**

### Property 2: Avatar_Config rejection

*For any* input that is missing one of the six parts, names a part identifier that does not exist, or is not valid JSON, deserialization fails and no valid Avatar_Config is produced.

**Validates: Requirements 3.10**

### Property 3: Map_File round-trip

*For any* valid GameMap, printing it then parsing then printing again yields a byte-identical Map_File to the first print, and parsing the printed file yields a Map equal to the original in dimensions, every layer's tile values, every MapObject, and every Area.

**Validates: Requirements 7.6, 7.7**

### Property 4: Map_File validation rejects malformed files on the first failing field

*For any* Map_File mutated to violate exactly one rule (invalid JSON, missing layer, width/height outside 1–512, tile size other than 32×32, a layer whose tile count ≠ width×height, an Area with a bad type or out-of-bounds rectangle, or a MapObject outside bounds), parsing returns an error naming that failing field and returns no Map.

**Validates: Requirements 7.2, 7.3, 7.4, 7.5**

### Property 5: Map structural invariants

*For any* valid Map (and the Hollowmere Office template specifically), the Areas' rectangles are pairwise non-overlapping, each Area contains at least one walkable Tile, every Interactive_Object has at least one walkable Tile within one Tile of it, and every non-Collision Tile inside the bounds is reachable from the Spawn_Area through 4-directionally adjacent walkable Tiles.

**Validates: Requirements 6.5, 6.7, 6.8**

### Property 6: Collision set is a pure function of the Map_File

*For any* valid Map_File, two independent computations of the Collision_Tile set are identical, so the client and server always agree on which Tiles are Collision_Tiles.

**Validates: Requirements 7.8**

### Property 7: Movement acceptance predicate

*For any* current Avatar Tile and any target Tile, the World_Server accepts the move if and only if the target is inside the Map bounds, is not a Collision_Tile, and is 4-directionally adjacent to the current Tile; on rejection the Avatar's position is unchanged.

**Validates: Requirements 8.1, 8.2, 8.3, 8.5**

### Property 8: Collision invariant across request sequences

*For any* sequence of movement requests mixing valid and invalid ones, after the server applies them the Avatar's position is always a non-Collision Tile inside the Map bounds (and so is every intermediate position).

**Validates: Requirements 8.4**

### Property 9: Movement rate limit

*For any* burst of movement requests arriving faster than one per 200 ms, no two accepted steps are less than 200 ms apart.

**Validates: Requirements 8.8**

### Property 10: Keyboard direction resolution is 4-directional and most-recent-held

*For any* set of simultaneously held movement keys with a press order, the resolved movement direction equals the most recently pressed key still held, and the Avatar never moves diagonally.

**Validates: Requirements 9.10, 9.1**

### Property 11: Pathfinder route validity invariant

*For any* Map and any reachable start/target pair, the returned route's first Tile is adjacent to the start, every consecutive pair of Tiles is 4-directionally adjacent, every Tile is walkable and inside the Map bounds, and the last Tile is the target.

**Validates: Requirements 10.4**

### Property 12: Pathfinder length equals BFS (model-based)

*For any* pair of reachable Tiles, the length of the Pathfinder route equals the shortest route length computed by an independent breadth-first search over the same Map.

**Validates: Requirements 10.5**

### Property 13: Camera stays within Map bounds while centering the Avatar

*For any* Map size, viewport size, and local Avatar position, the camera rectangle lies entirely within the Map bounds and centers the Avatar, except along an axis where the Map is not larger than the viewport, on which the Map is centered.

**Validates: Requirements 6.10, 6.11**

### Property 14: Remote interpolation never jumps more than one Tile per frame

*For any* sequence of received remote positions where each is at most one Tile from the previous, the remote Avatar's drawn position moves at most one Tile between two consecutive rendered frames; when a received position is more than one Tile away, the Avatar snaps directly to it.

**Validates: Requirements 11.3, 11.8**

### Property 15: Stale Presence updates are discarded

*For any* interleaving of Presence updates carrying monotonic sequence numbers for one User, the position the client ends up applying is the one with the highest sequence number.

**Validates: Requirements 11.9**

### Property 16: Proximity subscription decision

*For any* set of Presences, Map, radius configuration, and previous subscription set, `computeSubscriptions` grants a symmetric subscription to a pair if and only if the two Users are on the same Map, both outside every Private_Area, neither has Do Not Disturb Status, and their center distance is within Proximity_Radius — or within the hysteresis band (greater than Proximity_Radius and at most Disconnect_Radius) while a subscription between them already existed. Pairs beyond Disconnect_Radius are never subscribed even when both share a subscription with a third User.

**Validates: Requirements 13.1, 13.2, 13.3, 13.4, 13.5, 13.8, 13.9**

### Property 17: Private-area and DND media isolation invariant

*For any* Users A and B and every Private_Area P where exactly one of A and B is inside P, `computeSubscriptions` grants neither User a subscription to the other; and *for any* User with Do Not Disturb Status, the function grants that User no subscription to anyone and no one a subscription to that User.

**Validates: Requirements 13.6, 13.7, 18.6, 18.7**

### Property 18: inPrivateAreaId matches the Tile's area

*For any* Tile on a Map, the inPrivateAreaId the World_Server assigns equals the id of the Private_Area whose rectangle contains that Tile, or empty when the Tile is in no Private_Area.

**Validates: Requirements 18.1, 18.8**

### Property 19: Distance-based volume is monotonic and bounded

*For any* pair of distances d1 ≤ d2, the computed playback volume at d1 is greater than or equal to the volume at d2, every computed volume lies between 0% and 100% inclusive, the volume is 100% at distance ≤ 1 Tile and 0% at distance ≥ Disconnect_Radius, and between those bounds matches 100% × (Disconnect_Radius − d) / (Disconnect_Radius − 1) within ±1 percentage point.

**Validates: Requirements 14.2, 14.3, 14.4, 14.5**

### Property 20: Active-speaker classifier hold times

*For any* timeline of microphone audio levels, a User becomes an Active_Speaker only after the level stays above the Speech_Detection_Threshold (−45 dBFS) for at least 100 ms continuously, and stops being an Active_Speaker only after the level stays below the threshold for 500 ms continuously; each User's classification depends only on that User's own timeline.

**Validates: Requirements 17.2, 17.5, 17.8**

### Property 21: Nearby chat recipients

*For any* set of Presences, the recipients of a Nearby Chat_Message sent from outside a Private_Area are exactly the sender plus the Users outside every Private_Area within Proximity_Radius of the sender; sent from inside a Private_Area, they are exactly the Users whose inPrivateAreaId equals the sender's, including the sender, regardless of distance.

**Validates: Requirements 19.1, 19.2**

### Property 22: Direct_Message recipient subset invariant

*For all* Chat_Messages on the Direct_Message Channel, the set of Users that receive the message is a subset of {sender, recipient}.

**Validates: Requirements 19.9, 19.4**

### Property 23: Chat body validation

*For any* string, `validateChatBody` accepts it if and only if it has 1 to 2000 characters and is not entirely whitespace.

**Validates: Requirements 19.6**

### Property 24: Chat is rendered as literal plain text

*For any* Chat_Message body containing HTML tags, script content, or markup characters, the text the Chat_Panel renders equals the input character-for-character and no markup is interpreted or executed.

**Validates: Requirements 19.7**

### Property 25: Unread-count badge formatting

*For any* non-negative unread count n, the tab badge shows n for 1 ≤ n ≤ 99 and "99+" for n greater than 99.

**Validates: Requirements 20.4**

### Property 26: Chat ordering by createdAt

*For any* set of stored Chat_Messages for a Channel, the Chat_Panel renders them in non-decreasing createdAt order (oldest first).

**Validates: Requirements 20.3, 19.8**

### Property 27: Invalid Status is rejected

*For any* Status value that is not Available, Busy, Away, or Do Not Disturb, the World_Server rejects the change and keeps the User's previous Status.

**Validates: Requirements 21.6**

### Property 28: Interactive-object proximity and nearest selection

*For any* local Avatar Tile, facing direction, and set of Interactive_Objects, `nearestInteractive` returns an object if and only if some Tile occupied by an object lies within Chebyshev distance 1 of the Avatar's Tile (the 8 surrounding Tiles or the Avatar's Tile). The returned object equals a brute-force oracle's choice: smallest Avatar-center-to-object-center distance, with ties broken first by whether the object's center lies within the 90° (±45°) zone centered on the facing direction and measured from the Avatar center, and then by Map_File order.

**Validates: Requirements 23.2, 23.3**

### Property 29: Cursed_Bookshelf URL validation

*For any* string, the Link_Panel treats the configured URL as loadable if and only if it uses the https scheme and has length 1 to 2048; otherwise it shows the unavailable message and no open-in-new-tab action.

**Validates: Requirements 24.5, 24.1**

### Property 30: Whiteboard confluence

*For all* sets of concurrent Whiteboard edits applied in any order across replicas, every replica reaches the same final drawing state.

**Validates: Requirements 25.4**

### Property 31: Whiteboard text validation

*For any* text item, the Whiteboard accepts it if and only if it has 1 to 500 characters; otherwise the shared drawing state is unchanged.

**Validates: Requirements 25.7**

### Property 32: Spawn placement is always valid

*For any* Map and saved last-position state, the chosen spawn Tile equals the valid saved position when one exists and is walkable and in bounds; otherwise it is a Tile inside the Pumpkin Patch Spawn_Area rectangle that is not a Collision_Tile.

**Validates: Requirements 5.1, 5.2, 5.3**

### Property 33: Lights_On brightness and fog bounds

*For any* base Tile luminance, the Lights_On_Mode transform renders a walkable Tile at no less than 50% of its base brightness, renders fog at no more than 30% of default fog opacity, and renders a Private_Area outside-overlay Tile at between 50% and 60% of its base brightness.

**Validates: Requirements 27.2, 27.6**

### Property 34: Atmosphere brightness bounds (Lights_On disabled)

*For any* Map, set of light sources, set of lit Areas (Ceiling_Lit_Areas and moonlit outdoor Areas), and Tile, with Lights_On_Mode disabled, a Tile outside every light radius (more than 2 Tiles from every candle, lantern, jack-o'-lantern, and Aura source and not in a lit Area) renders at no more than 40% luminance. A walkable Tile inside a light radius renders at no less than 70% luminance. A lit non-walkable Tile (wall or furniture) is not subject to the 40% cap.

**Validates: Requirements 30.1, 30.2**

### Property 35: Default sound volume cap

*For any* ambient or UI sound played under the default settings, its playback volume is at most 40% of maximum output.

**Validates: Requirements 28.4**

### Property 36: Asset generation determinism

*For any* run of the Asset_Generator at a fixed script version, running it twice produces the same set of file names with byte-identical contents.

**Validates: Requirements 29.3**

### Property 37: Palette compliance of generated assets

*For any* generated image, every fully opaque pixel's color is a member of the Hollowmere_Palette, and every semi-transparent pixel uses a Hollowmere_Palette RGB value with only its alpha varying (fully transparent pixels exempt).

**Validates: Requirements 29.5, 29.11**

### Property 38: Mobile mode selection decision

*For any* combination of (reports touch input, has mouse/trackpad pointer, viewport width at load), the Hollowmere_Client loads basic mode if and only if the device reports touch, reports no mouse/trackpad pointer, and the load-time viewport width is less than 768 CSS pixels; otherwise it loads standard mode.

**Validates: Requirements 33.1, 33.2**

### Property 39: Mobile particle cap

*For any* Map view and Atmosphere settings, basic mode renders no more than 50% of the Atmosphere particles that standard mode renders for the same view.

**Validates: Requirements 33.6**

### Property 40: Name validation (Avatar and Space)

*For any* string, the Avatar name is accepted if and only if its trimmed length is 1 to 32, and the Space name is accepted if and only if its trimmed length is 1 to 64; rejected names enable no save/create and persist nothing.

**Validates: Requirements 3.6, 2.5**

### Property 41: Invite_Link uniqueness and resolution

*For any* set of created Spaces, their Invite_Links are pairwise distinct and each resolves back to exactly the Space it was issued for.

**Validates: Requirements 2.2**

### Property 42: Membership invariants

*For any* sequence of join operations, each Space has exactly one Owner, each Space_Member holds exactly one Role, and repeated joins by the same User never create a second Space_Member or change the existing Role.

**Validates: Requirements 2.3, 2.4, 2.6**

### Property 43: Random default Avatar_Config is valid

*For any* RNG seed, the Avatar_Customizer's preselected default Avatar_Config is valid, so the save action is enabled once a valid name is present.

**Validates: Requirements 3.7**

### Property 44: Avatar y-sort render order

*For any* set of Avatars, the computed render order sorts by Map y ascending, then by x ascending, then by User id ascending, so the Avatar with greater y, then greater x, then greater User id draws in front; and *for any* two calls with the same Avatar positions, the order is identical.

**Validates: Requirements 6.2**

### Property 45: Portrait_Bar frame set deduplication

*For any* multiset of call connections (a User may be reachable by more than one call), the set of frames rendered equals the set of distinct connected remote Users — one frame per User.

**Validates: Requirements 15.1**

### Property 46: Body-text contrast ratio

*For any* body-text/background color pair the client uses (including under Lights_On_Mode), the WCAG 2.1 relative-luminance contrast ratio is at least 4.5:1, and for headings 24 px or larger at least 3:1.

**Validates: Requirements 31.7**

### Property 47: Whiteboard not-syncing indicator reflects unconfirmed edits

*For any* sequence of local Whiteboard updates and server `wb:ack` state vectors applied in any order, the not-syncing indicator is shown if and only if at least one local update is not covered by the latest received ack; equivalently, the indicator clears exactly when every pending update is covered.

**Validates: Requirements 25.9, 25.10, 25.11, 25.12**

### Property 48: Rate-limit correction coalescing

*For any* burst of timestamped rate-limit rejections with changing authoritative positions, the corrections `coalesceCorrection` emits number at most 1 in any 150 ms window. Each correction carries the latest authoritative position at its send time, and every rejection is followed by a correction sent at or after that rejection's time.

**Validates: Requirements 8.8, 8.9**

### Property 49: At most 3 notifications visible

*For any* sequence of push, dm, dismiss, and tick events, after every reduction by `reduceNotifications` the visible list holds at most 3 notifications.

**Validates: Requirements 31.10**

### Property 50: No automatic removal before 5 seconds

*For any* event sequence, no visible notification is removed automatically before 5 seconds have passed since it appeared or since its timer was last restarted. Before that time it leaves the visible list only through a `dismiss` event for its id. Any `tick` at or after `shownAt + 5000` ms, where `shownAt` is the time it appeared or its timer was last restarted, removes it.

**Validates: Requirements 31.9**

### Property 51: Notification queue is FIFO without eviction

*For any* event sequence, notifications become visible in the order they were first enqueued. A push never removes a visible notification. Whenever a removal leaves a free slot and the queue is non-empty, the front of the queue becomes visible in that same reduction.

**Validates: Requirements 31.11, 31.12**

### Property 52: One DM letter per sender with an accurate count

*For any* sequence of dm events from any set of senders interleaved with other events, the visible and queued lists together hold at most one DM letter per sender. Each letter's `unread` count equals the number of dm events from that sender since the letter was created. Incrementing a letter's count leaves its position in the visible list or queue unchanged. An increment on an on-screen letter at time `now` resets that letter's removal time to `now + 5000` ms.

**Validates: Requirements 20.6, 20.8**

### Property 53: Highlight and hint mark the X target

*For any* sequence of local Avatar Tile and facing changes over a set of Interactive_Objects, after every change `interactionView` returns a `hintObjectId` and a `highlightedObjectId` that are equal to each other and to the id of the object `nearestInteractive` returns (both null when it returns null).

**Validates: Requirements 23.2, 23.3, 23.8**

### Property 54: Remote video quality hysteresis

*For any* sequence of connected-peer counts, folding `videoQualityTarget` over the sequence yields 'reduced' whenever the count is 9 or more and 'full' whenever the count is 6 or fewer. At counts 7 and 8 it yields the previous state unchanged, so the result never switches state at 7 or 8.

**Validates: Requirements 32.5, 32.6, 32.8**

### Property 55: Permission monotonicity

*For any* two Roles r1 and r2 where r1 ranks at or below r2, and *for any* Permission p, if `hasPermission(r1, p)` is true then `hasPermission(r2, p)` is true. Also, for every Permission p, the set of Roles that hold p is exactly the Roles whose rank is at or above `PERMISSION_MIN_ROLE[p]`, and `hasPermission('GUEST', p)` is false for `channel.create`, `attachment.upload`, `desk.claim`, `screen.share`, `channel.archive`, `message.deleteAny`, `desk.assign`, `members.view`, `members.moderate`, and `space.settings`.

**Validates: Requirements 35.2, 35.9**

### Property 56: Role-change rules and the exactly-one-Owner invariant

*For any* actor, target, and new Role, and *for any* roster, `canChangeRole` and `authorizeTargeted('role', ...)` accept exactly these cases: the actor is the Owner, the target is not the Owner, the target is not the actor, and the new Role is Admin, Member, or Guest; or the actor is an Admin, the target is a Member or Guest who is not the actor, and the new Role is Member or Guest. *For any* roster with exactly one Owner and *for any* sequence of role-change requests applied with `applyRoleChange`, the roster has exactly one Owner after every request, whether the request was accepted or denied, and a denied request leaves the roster equal to its input.

**Validates: Requirements 37.1, 37.2, 37.3, 37.4, 37.5, 37.6, 37.11, 2.3**

### Property 57: Kick, ban, and unban targeting

*For any* pair of Roles (actor, target) and *for any* self flag, `canKick`, `canBan`, `canUnban`, and the matching `authorizeTargeted` kinds accept exactly when the actor's Role holds `members.moderate`, the target's Role ranks strictly below the actor's Role, and the target is not the actor. As a result, no Role can act on the Owner or on itself, an Admin can act only on Members and Guests, and the Owner can act on everyone else.

**Validates: Requirements 38.4, 38.8, 39.6**

### Property 58: Denials do not depend on the target

*For any* actor who lacks the right to perform a targeted action, and *for any* two targets (existing or not, of any Role), `authorizeTargeted` returns the same error value, with the same field and message, so a denial reveals nothing about the target.

**Validates: Requirements 35.4, 35.6**

### Property 59: One claim per member and one member per desk

*For any* sequence of claim, release, assign, clear, and clear-user operations over any set of desk ids and user ids, the claim map has at most one desk per user and at most one user per desk after every operation. A claim of a desk that another user holds leaves the map unchanged, a claim by a user who already holds a desk moves the claim, an assignment replaces both the desk's claim and the assignee's previous claim, and clearing a user's claim removes only that user's entry.

**Validates: Requirements 42.6, 42.7, 42.8, 42.9, 42.13, 42.16**

### Property 60: Desk objects in Map_Files

*For any* valid Map that contains Desk MapObjects, printing then parsing then printing produces a byte-identical Map_File, and the parsed Map equals the original in every Desk's id, rectangle, and Seat_Tile. *For any* Map_File whose Desk has a seat outside the bounds, a seat that is a Collision_Tile, a seat more than 1 Tile from the rectangle, a non-integer seat, or a duplicate id, `parseMapFile` returns an error that names the file and the failing MapObject and returns no Map. A Map_File with no Desk objects parses as before.

**Validates: Requirements 42.3, 42.4, 42.5**

### Property 61: Arrival Tile precedence

*For any* Map, *for any* replaced-session Tile, Desk seat Tile, saved Tile, and RNG value, `chooseArrival` returns the first of these that is inside the bounds and not a Collision_Tile, in this order: the replaced-session Tile, the Desk seat Tile, the saved Tile, then a walkable Pumpkin Patch Tile. Its `source` field names that choice, and the returned Tile is always inside the bounds and not a Collision_Tile.

**Validates: Requirements 43.1, 43.2, 5.1, 5.2, 5.3**

### Property 62: Desk visit Tile

*For any* Map, Desk, and start Tile from which some Tile next to the Desk is reachable, `deskVisitTile` returns a Tile that is walkable, 4-directionally adjacent to a Desk Tile or to the Seat_Tile, not the Seat_Tile, and whose Pathfinder route from the start has the least length among all such Tiles. It returns null when no such Tile is reachable.

**Validates: Requirements 43.7**

### Property 63: Template desks are added once

*For any* Space map that equals the Template map without its Desk objects, `addTemplateDesks(map, template)` returns a map that has the Template's Desk objects and equals the input in every layer, Area, and other MapObject. Applying it a second time returns a map equal to the first result. *For any* map that already has a Desk object, or whose layers differ from the Template's at a desk cell, it returns the input unchanged.

**Validates: Requirements 42.15**

### Property 64: Name_Plate label fits

*For any* display name and *for any* maximum length of 1 or more characters, `plateLabel(name, max)` returns a string of at most `max` characters. It returns the trimmed name unchanged when that name has at most `max` characters, and otherwise returns a prefix of the trimmed name followed by an ellipsis. It returns "Unnamed visitor" (shortened by the same rule) for an empty or whitespace-only name.

**Validates: Requirements 43.4**

### Property 65: Knock availability and Door_Tiles

*For any* Map and *for any* Avatar Tile, `knockAreasAvailable(map, tile)` returns exactly the Private_Areas that do not contain the Tile and have at least one Door_Tile within Chebyshev distance 1 of the Tile, where a Door_Tile is a walkable Tile outside the Area's rectangle that is 4-directionally adjacent to a walkable Tile inside it. `doorTiles(map, area)` lists every such Tile in row-major order.

**Validates: Requirements 45.1, 45.5, 45.9**

### Property 66: Ring letters in the notification reducer

*For any* sequence of push, dm, ring, dismiss, and tick events, the visible list never holds more than 3 letters. A `ring` letter stays visible until `shownAt + 30000` ms while every other letter stays until `shownAt + 5000` ms, unless dismissed. The visible and queued lists together hold at most one `ring` letter per ringer. A second `ring` event for a ringer with a visible or queued letter keeps that letter's position and restarts its timer when it is visible. When the sequence contains no `ring` event, the reducer's output equals the output of the P0 reducer (Properties 49 to 52).

**Validates: Requirements 46.4, 46.5, 31.9, 31.10, 31.11, 31.12**

### Property 67: Reaction float curve

*For any* elapsed time t from 0 to 2000 ms and any `lightsOn` flag, `reactionFloat(t, lightsOn)` returns `dy` between 0 and 24 and `alpha` between 0 and 1. As t grows, `dy` never decreases and `alpha` never increases. At t = 0, `dy` is 0 and `alpha` is 1, and at t = 2000, `alpha` is 0 and `dy` is 24 when `lightsOn` is false and 0 when it is true. For t above 2000, the values equal those at 2000.

**Validates: Requirements 47.4, 47.7, 47.10**

### Property 68: Reaction set idempotence and uniqueness

*For any* reaction set and *for any* request (userId, icon, on), applying `setReaction` twice gives the same set as applying it once. Setting then clearing the same (user, icon) on a set that did not contain it restores the original set. The set never holds two records for the same (user, icon), the summary count of an icon equals the number of distinct users who hold it, and requests for one (user, icon) never change any other user's records.

**Validates: Requirements 49.1, 49.2, 49.10**

### Property 69: Delivery audiences for reactions, threads, and deletions

*For any* stored message and connected Users, the audience of a `chat:reactions`, `chat:thread`, or `chat:deleted` update is: every connected User for an Everyone message, exactly the connected Users who joined the Topic_Channel for a Topic_Channel message, and a subset of {sender, recipient} for a Direct_Message. A User who is neither the sender nor the recipient of a Direct_Message is never in the audience and never passes the read check for that message.

**Validates: Requirements 49.3, 49.6, 50.1, 51.1, 19.9**

### Property 70: Topic_Channel name validation

*For any* string, `validateChannelName` returns ok if and only if the string has 1 to 32 characters and every character is a lowercase letter `a` to `z`, a digit, or a hyphen. A rejected name returns the error `{ field: 'name', message: CHANNEL_NAME_RULE_MESSAGE }`.

**Validates: Requirements 48.2, 48.3, 48.10**

### Property 71: Thread reply counts equal stored replies

*For any* set of stored Chat_Messages (parents and replies, in any order), `replyCounts(messages)` gives each parent a count equal to the number of messages whose `parentId` is that parent's id, and `mainFeed(messages)` returns exactly the messages whose `parentId` is empty, in createdAt order. Adding a reply raises its parent's count by 1 and leaves the main feed unchanged. Deleting a reply lowers its parent's count by 1. Deleting a parent removes the parent and all its replies.

**Validates: Requirements 50.3, 50.4, 50.7, 50.8, 19.8**

### Property 72: Screen-share audience equals audio audience

*For any* set of Presences (any positions, Statuses, and Private_Areas), any previous pair set, and *for any* User U, `screenShareAudience(U, desired)` equals `audioAudience(U, desired)`, where `desired = computeSubscriptions(presences, map, cfg, previous)`. Both contain only Users who are not in Do Not Disturb Status, who are in the same Private_Area as U (or both outside every Private_Area and within the proximity rules), and never U itself.

**Validates: Requirements 52.5, 52.6, 52.7, 52.15, 18.6**

### Property 73: Invite rotation invalidates exactly the old code

*For any* mapping from Spaces to Invite_Codes with distinct codes, *for any* Space S, and *for any* new code that no Space holds, rotating S's code gives a mapping where the new code resolves to S, the old code resolves to no Space, and every other Space's code resolves exactly as before. Rotating to a code that another Space holds is rejected and leaves the mapping unchanged.

**Validates: Requirements 40.3, 40.4, 40.6**

### Property 74: Attachment validation

*For any* name, size, and byte sequence, `validateAttachment` accepts the file if and only if all of these hold: the size is 1 to 2,097,152 bytes; the leading bytes match the signature of png, jpeg, gif, webp, or pdf, or the whole body is valid UTF-8 with no NUL byte (txt); and the name's extension is one of the extensions of that detected type. Files whose bytes look like svg, html, or an executable, and files whose extension names a different allowed type, are rejected, and the accepted type comes from the bytes, never from the name. The sanitized name never contains a path separator or a control character and has at most 100 characters.

**Validates: Requirements 54.1, 54.2, 54.3, 54.12**

### Property 75: Rate limiter behavior

*For any* limit {max, windowMs} and *for any* non-decreasing sequence of request times, `slidingWindowCheck` accepts a request exactly when fewer than `max` previously accepted requests lie in `(now - windowMs, now]`. It never accepts more than `max` requests inside any interval of length `windowMs`, a rejected request does not change the recorded accepted times, and the `retryAfterMs` of a rejection is the time until the oldest counted request leaves the window.

**Validates: Requirements 56.1, 56.2, 56.6**

## Error Handling

| Area | Failure | Handling |
|---|---|---|
| Invite / session (Req 1.3, 1.4, 1.9) | Malformed/unknown Space, banned member, Session_Service error | Show specific message (not found / access denied / joining failed + retry); never show Avatar_Customizer; issue no session. |
| Asset load (Req 1.8) | Assets fail or exceed 30 s | Replace loader with load-failed message + retry that restarts the load. |
| Space creation (Req 2.5, 2.7, 2.8) | Invalid name, unknown template, mid-creation failure | Validation errors create nothing; creation runs in a DB transaction so any failure rolls back to leave no partial Space/member/link. |
| Avatar save (Req 3.10, 3.13) | Invalid config to server / storage failure | Server rejects and keeps previous config for all Users; client keeps the form open, enabled, with an error. |
| Device check (Req 4.7, 4.9, 4.10) | Permission denied, no device, disconnect | Mark device unavailable/off, keep join enabled; on disconnect pick another device or set off. |
| Movement (Req 8, 9.8) | Rejected or out-of-sync move | Server echoes authoritative position within 150 ms; client reconciles within 200 ms. |
| Movement rate limit (Req 8.8, 8.9) | Requests faster than one accepted step per 200 ms | Reject the excess and keep the Avatar on its Tile. `coalesceCorrection` sends at most one combined correction per 150 ms window with the latest authoritative Tile, in place of per-request corrections. |
| Proximity/private call (Req 13.10, 13.11, 18.10) | Cannot connect / call drops while in range | Retry up to 3 times within 10 s, only while the pair is in the Media_Service's desired peer set. Show the per-frame failure indicator only if all retries fail while the pair is still eligible. If the pair leaves the set, stop retrying and show no indicator. Private_Area_Call: up to 3 retries at 2 s intervals; after all fail, stop auto-retrying and show the error with a Try again button; leaving and re-entering the Private_Area restarts the retries; the error clears when the call connects. Never block movement or other calls. |
| Media device (Req 16.5, 16.6, 16.8) | Permission denied, device fails to start, or device disconnects in the World | Permission denied: keep the device off with the off icon and a permission message. Failure or disconnect in the World: mute the mic or turn the camera off at once, show the off icon, keep the User in the World with calls open, and retry starting that device or another device of the same type for up to 5 s. If a retry succeeds within the 5 s, restore the device's previous on/off state with no failure message. If it still fails after 5 s, set it off, latch it off, and show a message naming the device. Only after that 5 s failure, if the device returns later, keep it muted or off until the User turns it on with the toggle. World only; the Seance_Mirror follows Req 4.10 (select a replacement device and keep that device type's on/off state, or set off if none remains). |
| Remote video resolution (Req 32.5–32.7) | Resolution change request fails | Keep the current resolution. Retry after 1 s, 2 s, and 4 s, then every 15 s until the change succeeds, with no retry cap. Re-evaluate `videoQualityTarget` before each retry and stop as soon as it no longer calls for the change. |
| Notifications (Req 20.6–20.8, 31.9–31.12) | More than 3 notifications at once; repeated DMs from one sender | Queue overflow FIFO without evicting visible items. Promote the queue front when a slot frees. Merge DMs into one letter per sender by incrementing its count in place and, if the letter is on screen, restart its 5-second timer (Req 20.8). |
| Chat (Req 19.6, 19.10, 19.11) | Invalid body, bad recipient, store failure | Reject without delivering/storing; show the rule or error; keep typed text. |
| Link_Panel (Req 24.3, 24.5) | Embed refused / load error / timeout / invalid URL | Replace frame with "cannot be shown" and keep open-in-new-tab; invalid URL shows unavailable. |
| Whiteboard (Req 25.7–25.12) | Invalid text, connection loss, unconfirmed edits | Reject invalid text (1–500) leaving state unchanged; on disconnect show the not-syncing indicator and keep unsent edits visible; on reconnect resend pending `wb:update`s and keep the indicator shown; clear the indicator only when a `wb:ack` state vector covers every pending update (within 500 ms of that confirmation); if no `wb:ack` arrives within 5 s of a send, resend the unconfirmed (idempotent) Yjs updates and keep the indicator. |
| Leave / disconnect (Req 11.6, 11.7, 26.5–26.7) | Drop vs. reconnect within 10 s; save-position failure | Hold Presence 10 s via `allowReconnection`; on timeout treat as leave using last authoritative Tile; if save fails, still complete leave and keep prior saved position. |
| Fonts / storage (Req 27.11, 31.6) | Font or localStorage failure | Fall back to system font at same size; keep current Lights_On choice for the session and fall back to OS reduced-motion next start. |
| Authorization (Req 35) | Missing Permission, banned or non-member session | WebSocket: no state change and one `action:denied` (`forbidden`, generic message) to the requester. HTTP: 401 without a session, 403 "Access denied" for a non-member or banned member, 403 `FORBIDDEN_MESSAGE` for a missing Permission. Lookups that fail for lack of access return the same response as a missing resource. |
| Moderation transactions (Req 37, 39, 40, 41) | Store or audit write fails | The transaction rolls back and the actor gets `action:denied` (`invalid`) with a generic "could not be saved" message. Live effects (disconnect, role push, media update, state patch) run only after commit. A failed audit write for a kick is logged and the kick still happens. |
| Kick and ban of a connected User (Req 38, 39) | Target has several sessions, LiveKit removal fails | Every session gets `session:ended` and is closed. A failed `removeParticipant` is logged and retried by the Media_Service poll, and a banned identity stays in the `ejected` set for the life of the room. |
| Rate limits (Req 56) | Action over its window | No state change, `action:denied` with reason `rate` and `retryAfterMs`. |
| Invite rotation (Req 40) | Code collision, replaced code opened | A unique-constraint collision on the new code is retried with a fresh code. A replaced or unknown code returns the existing "Space not found" response and issues no session. |
| Desks (Req 42, 43) | Claim conflict, stored claim for a missing desk, unreachable desk | Conflict gives `action:denied` (`conflict`) and no change. A claim whose desk is not in the map is ignored when the room loads. An unreachable "Go to my desk" or "Visit desk" shows a message and leaves the Avatar in place. |
| Quick interactions (Req 44–47) | Target in Do Not Disturb, target gone, empty room | `action:denied` with `dnd` or `invalid` to the sender only, and nothing is delivered. A Knock with no recipients answers `knock:result` with `delivered: 0`. A Go with no route dismisses the Ring_Letter with a message. |
| Chat (Req 48–51) | Unknown or unreadable message, archived channel, join required | Missing and unreadable messages give the same `not_found` denial. Archived channels and unjoined channels reject posts with the messages of Requirements 48.6 and 48.7. A failed delete changes nothing and shows an error. |
| Screen share (Req 52, 53) | Permission denied, picker cancelled, no `getDisplayMedia`, Guest token, capture ended | `classifyShareError` picks the message of Requirement 52.3 and the control stays idle. A Guest identity cannot publish a screen track, and the Media_Service never subscribes anyone to one. A browser Stop-sharing ends the track and the frame disappears within 1 s. |
| Attachments (Req 54, optional) | Bad type, too large, quota, blob store failure | Validation errors name the first failing field and store nothing. A failed blob write stores no metadata. A failed blob delete is logged and swept later. Unauthorized and missing downloads both return 404. |

Validation errors from `shared` are the `Result` error shape `{ field, message }`, surfaced consistently by UI panels and server responses.

## Testing Strategy

### Dual approach

- **Property-based tests (fast-check, ≥100 iterations each)** cover the 75 correctness properties above (Properties 1–54 for P0 and 55–75 for the P1 additions), all exercising pure `shared/` logic. Each test is tagged with a comment in the format **`Feature: hollowmere, Property {number}: {property_text}`** and references the design property it implements. One property is implemented by exactly one property-based test. Generators produce valid and deliberately malformed Maps, Avatar_Configs, Presence sets, audio-level timelines, key-press sequences, color pairs, URL strings, timestamped rate-limit rejection bursts, notification event sequences (push/dm/dismiss/tick), Avatar Tile/facing change sequences, light-source layouts, and connected-peer count sequences.
- **Unit tests** cover specific examples, edge cases, and the component/UI behaviors classified as EXAMPLE in prework: selector counts (Req 3.2), status→color mapping (Req 12.4), screen ordering (Req 1.6), spawn/despawn effect play-vs-skip (Req 5.4–5.7), invalid-target marker (Req 10.3), wax-seal primary-button rules (Req 31.2–31.4), notification lifecycle (Req 31.9), and keyboard reachability/focus indicator (Req 27.8–27.9). With fake timers, unit tests also cover: Proximity_Call retry cancellation with no failure indicator once the peer leaves the desired set (Req 13.10, 13.11); the device-failure latch keeping a returned device off until the User toggles it (Req 16.8); resolution-change retries at 1 s/2 s/4 s and then every 15 s, with no cap, that stop when no longer needed (Req 32.7); and DM letter activation opening the Direct messages tab for that sender (Req 20.7).
- **Office art and Template unit tests** (EXAMPLE in prework; one fixed map and one deterministic tile set, so 100 iterations add nothing): the generated `hollowmere-office.json` has exactly the 10 named Areas, exactly the 4 Private_Areas, and the Pumpkin Patch as the only spawn Area (Req 6.3, 6.4); every walkable Tile with an office-building wall directly above it has a Wall_Front_Face_Tile above it and a Wall_Top_Tile above that, both Collision_Tiles (Req 6.12); every required furniture and décor object appears, with tombstones and autumn trees inside the Pumpkin Patch (Req 6.13, 6.14); every placed Multi_Tile_Object part has all sibling parts at the tile-index offsets on the right layers (Req 6.15); each wall material has a top and a face Tile, plus a window face (Req 29.14); every tile-index object's parts exist, are 32×32, and are named `{object}-{part}` (Req 29.15); each shadowed object has at least one `void-black` pixel at alpha 64–96 on its bottom-row or right-column parts (Req 29.16); `litAreasFor` on the office map returns every Area, with only the Pumpkin Patch moonlit (Req 30.9); and `palette.test.ts` checks the 64-row steering table against `palette.ts` with unique ids and hex values (Req 29.5).
- **P1 additions testing.** The P0 build ended without its optional property tests, so the P1 properties 55–75 are required tasks, not optional ones (tasks 26.x). Generators for them produce roles and role triples, rosters with one Owner, claim operation sequences, maps with and without Desk MapObjects, arrival Tile inputs, channel-name strings (valid, too long, uppercase, symbols), message sets with replies, reaction request sequences, Presence sets for the screen-share audience, invite-code mappings, attachment byte sequences with every signature and with spoofed extensions, and request-time sequences for the rate limiter. The Property 3 generator is extended to emit Desk objects. Unit tests with the in-memory stores and fake gateways cover the room handlers (kick, ban, role push, desk claims, wave, knock, ring, reactions, threads, channels, deletion, uploads), the Media_Service screen-track subscriptions and the Guest block, the migration SQL text, the `upgradeSpaceMaps` startup task, the Members_Panel and Portrait_Bar behavior, and the notification letters. File upload tests are optional like their tasks.
- **Integration tests** cover cross-process and infrastructure behavior that does not vary meaningfully with input: session issuance and reuse (Req 1.2, 1.7), transactional space creation failure (Req 2.8), LiveKit call open/close and retries within the 2 s / 10 s windows (Req 13, 18), Colyseus patch-rate window and reconnection grace (Req 11.1, 11.6, 11.7), and whiteboard real-time sync and the offline → reconnect → ack-confirmed merge flow including the 5 s resend of unconfirmed edits (Req 25.2, 25.3, 25.8, 25.9, 25.10, 25.11, 25.12).
- **Performance benchmarks** (not property tests) measure the latency/frame-rate/time-budget targets on reference hardware: 60 fps with 25 Users (Req 32.1), p95 position latency < 150 ms (Req 11.2, 32.2), cold-load to Avatar_Customizer < 5 s (Req 32.3), the 60-second arrival-to-call target (Req 32.4), pathfinding < 10 ms on the office map (Req 10.6), and the >8-peer video downscale (Req 32.5, 32.6).
- **Asset checks** run the generator twice for determinism (Property 36) and scan every generated image for palette compliance (Property 37) and required-asset inventory/size (Req 29.6–29.9, 29.13); the palette/asset check scripts exit non-zero on any violation (Req 29.11, 29.13).
- **Submission smoke checks** (single-run, not property tests): a `scripts/check-submission` script verifies the root license file and README sections and links (Req 34.1–34.5, 34.10, 34.15), the steering files and `.kiro` tracking (Req 34.7, 34.8), and the presence of both agent hooks (Req 34.11, 34.12). A post-deploy smoke test opens the public https URL and confirms the loader renders (Req 34.9). The fresh-clone install/start check runs in CI (Req 34.6). The demo video and write-up (Req 34.13, 34.14) are checked manually before submission.

### Why PBT applies here

Hollowmere's core is rich in pure functions over large input spaces — map parsing/printing, pathfinding, collision rules, proximity/subscription decisions, the distance→volume curve, chat routing predicates, validators, the active-speaker classifier, and CRDT convergence. These have universal "for all inputs" statements (round-trips, invariants, model equivalence, monotonicity, confluence, idempotence), so property-based testing is the right tool. Rendering, media/device plumbing, LiveKit/Colyseus timing, and repo-packaging checks do not, and are covered by unit, integration, benchmark, and script checks instead. Keeping the pure logic in `shared/` is what makes this split clean: the property-tested code is the same code that runs in production on both client and server.

### Property test library

- Language/runtime: TypeScript on Node.js.
- Library: **fast-check** (chosen; not implemented from scratch).
- Configuration: each property test runs a minimum of 100 generated cases; failing cases are shrunk automatically and the minimal counterexample is reported.

## Deployment and submission

**Deployment (Req 34.9, 34.10).** The Hollowmere_Client is a static Vite build served from a static host with a CDN over https. The World_Server (Colyseus plus the Space, Session, Media, and Chat services) runs as a container on a container host such as AWS, behind an https/wss endpoint. The LiveKit server also runs on the container host, with TLS and its WebRTC UDP/TCP ports open. PostgreSQL is a managed instance reachable only from the World_Server. The client reads the World_Server and LiveKit URLs from build-time environment variables. LiveKit API keys and the database URL are server-side secrets and never reach the client. The README states the public https URL, which opens in a current desktop Chrome, Edge, or Firefox with no install.

**Agent hooks (Req 34.11, 34.12).** Two hooks live under `.kiro/hooks`:
- `regenerate-assets`: triggers when a file under `scripts/` that belongs to the Asset_Generator changes, and runs the Asset_Generator command followed by the asset check.
- `test-on-save`: triggers when a source file under `client/`, `server/`, or `shared/` is saved, and runs the test suite in single-run mode (for example `vitest --run`).

**Submission materials (Req 34.13–34.15).**
- A demo video between 2:30 and 3:30 that follows the demo script in `.kiro/steering/product.md`.
- A written summary of how Kiro was used, covering specs, steering files, and agent hooks.
- The README links to both, alongside the license name, the haunted-UI section, the Asset_Generator section, and the local setup section (Req 34.2–34.5).
