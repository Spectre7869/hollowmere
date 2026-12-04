# Implementation Plan: Hollowmere (P0 Demo Core)

## Overview

This plan builds Hollowmere as a TypeScript monorepo (`client/`, `server/`, `shared/`, `assets/`, `scripts/`) in the brief's build order. The steps are: project setup, steering docs and the asset pipeline; then tilemap, collisions, the first Template map and single-player movement; then the rework of the art and map into the Hollowmere Office (task 23: 64-color palette, modern Halloween office tiles with depth, refreshed UI chrome, and the office map); then the multiplayer server; then character sprites and the customizer; then proximity A/V, the Portrait_Bar and the speaking indicator; then private areas, fog and chat; then interactive objects; then the People_Panel, statuses and locate/follow; then atmosphere, sound, UI polish and Lights_On_Mode; and last, performance, mobile basic mode and packaging.

Pure logic lives in `shared/` and is property-tested with fast-check (at least 100 runs per property, tagged `Feature: hollowmere, Property N: ...`). Each task wires its code into the code from earlier tasks, so no code is left unused.

## Tasks

- [x] 1. Set up the monorepo, steering docs, and shared foundations
  - [x] 1.1 Scaffold the TypeScript monorepo
    - Create root `package.json` with npm workspaces `client`, `server`, `shared`, `scripts`; root `tsconfig.base.json` (strict mode); per-package `tsconfig.json`
    - Add Vitest (run mode, `vitest --run`) and fast-check as dev dependencies; add ESLint and Prettier config
    - Create empty `assets/` directory with a `.gitkeep`
    - Create `.gitignore` that ignores `node_modules`, build output, and `.env`, and has no rule that excludes any file under `.kiro`
    - _Requirements: 34.8_

  - [x] 1.2 Write the steering files
    - Create `.kiro/steering/product.md`, `art-direction.md`, `tech.md`, `structure.md`, each with at least one heading and one paragraph
    - In `art-direction.md`, define the Hollowmere_Palette as at most 32 exact RGB hex values covering midnight blue/bruised purple, moss/swamp green, bone/parchment, candle orange, and ghostly cyan, and name the 32×32 top-down three-quarter view rule
    - _Requirements: 34.7, 29.4, 29.5_

  - [x] 1.3 Implement `shared/` core types and palette module
    - Create `shared/src/result.ts` with `Result<T>` (`{ ok, value } | { ok: false, error: { field, message } }`)
    - Create `shared/src/palette.ts` with the palette constants mirrored from `art-direction.md`, named color constants (moss green, bruised purple, bone, midnight blue, candle orange, ghostly cyan) and `isPaletteColor(rgb)`
    - Create `shared/src/index.ts` barrel export
    - _Requirements: 29.5, 7.3_

- [x] 2. Build the deterministic asset pipeline
  - [x] 2.1 Implement the Asset_Generator framework
    - Create `scripts/generate-assets.ts`: seeded RNG, a PNG writer limited to palette colors, a WAV writer for pre-generated sounds, and a registry of generator scripts
    - Write to a staging directory, then replace `assets/` only when every script succeeds; on failure, report the failing script name, exit non-zero, and leave `assets/` unchanged
    - Add the `npm run assets` script
    - _Requirements: 29.1, 29.2, 29.3, 29.12_

  - [x] 2.2 Implement tile, UI chrome, and icon generators
    - Generate 32×32 manor tiles (floor, walls, objects such as bookshelf and chalkboard, above-avatar roof/arch, graveyard, effects textures)
    - Generate parchment texture, dark wood borders, iron corner ornaments, the wax-seal button (enabled and desaturated disabled), and the wax-sealed letter notification
    - Generate icons for mic on/off, camera on/off, screen share, chat, people, map, settings, lock, and the 4 Statuses
    - _Requirements: 29.4, 29.9, 31.1, 31.2, 31.4, 31.8_

  - [x] 2.3 Implement the asset check script
    - Create `scripts/check-assets.ts`: scan every PNG and report the file name and color of each non-transparent pixel whose RGB is not in the palette
    - Check the required-asset inventory from Requirement 29.6–29.9 and the 32×32 size rule; report missing or wrong-size assets
    - Exit non-zero on any violation; add the `npm run assets:check` script
    - _Requirements: 29.11, 29.13_

  - [ ]* 2.4 Write property test for asset generation determinism
    - **Property 36: Asset generation determinism**
    - **Validates: Requirements 29.3**

  - [ ]* 2.5 Write property test for palette compliance
    - **Property 37: Palette compliance of generated assets**
    - **Validates: Requirements 29.5, 29.11**

- [x] 3. Implement map parsing, printing, and the Hollowmere Manor map
  - [x] 3.1 Implement the Map_Loader and Map_Printer in `shared/src/map.ts`
    - Define `GameMap`, `MapObject`, `Area`, `Tile`, `LayerName`
    - Implement `parseMapFile(json, name)` validating JSON, width/height 1–512, 32×32 tile size, five layers with width×height tiles, Area types and bounds, and MapObject bounds; return an error naming the file and first failing field, Area, or MapObject
    - Implement `printMapFile(map)` with canonical key order, plus `collisionSet`, `isWalkable`, `inBounds`, `areaContaining`, `privateAreaIdAt`
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.8, 6.9_

  - [ ]* 3.2 Write property test for Map_File round-trip
    - **Property 3: Map_File round-trip**
    - **Validates: Requirements 7.6, 7.7**

  - [ ]* 3.3 Write property test for Map_File validation
    - **Property 4: Map_File validation rejects malformed files on the first failing field**
    - **Validates: Requirements 7.2, 7.3, 7.4, 7.5**

  - [ ]* 3.4 Write property test for collision set determinism
    - **Property 6: Collision set is a pure function of the Map_File**
    - **Validates: Requirements 7.8**

  - [x] 3.5 Generate the Hollowmere Manor Template map
    - Add a map generator to the Asset_Generator that writes `assets/maps/hollowmere-manor.json` through `printMapFile`
    - Lay out exactly the 10 named, non-overlapping Areas; mark The Library, The Séance Parlor, The Study, and The Conservatory as private and Graveyard grounds as spawn
    - Place at least one Cursed_Bookshelf with an https `url` property and at least one Chalkboard, each with a walkable Tile within 1 Tile
    - _Requirements: 6.3, 6.4, 6.5, 6.6, 6.7, 6.8_

  - [ ]* 3.6 Write property test and unit tests for map structural invariants
    - **Property 5: Map structural invariants**
    - **Validates: Requirements 6.5, 6.7, 6.8**
    - Unit tests: the manor has exactly the 10 named Areas, exactly 4 Private_Areas, at least one https bookshelf and one chalkboard (Requirements 6.3, 6.4, 6.6)

- [x] 4. Implement movement rules, pathfinding, and spawn placement in `shared/`
  - [x] 4.1 Implement movement validation and the Pathfinder
    - Create `shared/src/movement.ts` with `isAdjacent4`, `validateMove(map, current, target)` (bounds, collision, adjacency), and a step rate limiter enforcing at most one accepted step per 200 ms
    - Create `shared/src/pathfinding.ts` with A* `findPath(map, start, goal)` returning a 4-directional route or `null`, and `bfsPathLength` as the model oracle
    - _Requirements: 8.1, 8.2, 8.3, 8.5, 8.8, 10.1, 10.4, 10.5_

  - [ ]* 4.2 Write property test for the movement acceptance predicate
    - **Property 7: Movement acceptance predicate**
    - **Validates: Requirements 8.1, 8.2, 8.3, 8.5**

  - [ ]* 4.3 Write property test for the collision invariant
    - **Property 8: Collision invariant across request sequences**
    - **Validates: Requirements 8.4**

  - [ ]* 4.4 Write property test for the movement rate limit
    - **Property 9: Movement rate limit**
    - **Validates: Requirements 8.8**

  - [ ]* 4.5 Write property test for route validity
    - **Property 11: Pathfinder route validity invariant**
    - **Validates: Requirements 10.4**

  - [ ]* 4.6 Write property test for Pathfinder vs. BFS
    - **Property 12: Pathfinder length equals BFS (model-based)**
    - **Validates: Requirements 10.5**

  - [x] 4.7 Implement the keyboard direction resolver
    - Create `shared/src/input.ts` with a held-key stack mapping Up/W, Down/S, Left/A, Right/D to north/south/west/east and returning the most recently pressed key still held
    - _Requirements: 9.1, 9.10_

  - [ ]* 4.8 Write property test for direction resolution
    - **Property 10: Keyboard direction resolution is 4-directional and most-recent-held**
    - **Validates: Requirements 9.10, 9.1**

  - [x] 4.9 Implement spawn placement
    - Create `shared/src/spawn.ts` with `chooseSpawnTile(map, savedPosition, rng)`: use a saved position that is in bounds and walkable; otherwise pick a walkable Tile inside the Graveyard grounds Spawn_Area
    - _Requirements: 5.1, 5.2, 5.3_

  - [ ]* 4.10 Write property test for spawn placement
    - **Property 32: Spawn placement is always valid**
    - **Validates: Requirements 5.1, 5.2, 5.3**

- [x] 5. Build the single-player client world
  - [x] 5.1 Scaffold the client
    - Create `client/` with Vite, React, and Phaser 3; mount a React root and a Phaser game canvas
    - Implement the typed event bus in `client/src/bus.ts` as the only coupling between React and Phaser
    - Implement an asset loader that loads images, audio, maps, and fonts only from the repository `assets/` directory and bundled fonts
    - _Requirements: 29.10, 6.9_

  - [x] 5.2 Implement the World_Renderer scene
    - Load the manor map with `parseMapFile`; draw floor, walls, objects, Avatars, above-avatar, and effects in that order at 32×32
    - Sort Avatars via a pure `renderOrder(avatars)` function: by y ascending, then x ascending, then User id ascending, so greater y, then greater x, then greater User id draws in front and the order is stable between frames
    - Implement a pure `computeCamera(mapSize, viewport, avatarPos)` that centers the Avatar, clamps to Map edges, and centers the Map on axes smaller than the viewport; apply it every frame
    - _Requirements: 6.1, 6.2, 6.9, 6.10, 6.11_

  - [ ]* 5.3 Write property test for the camera
    - **Property 13: Camera stays within Map bounds while centering the Avatar**
    - **Validates: Requirements 6.10, 6.11**

  - [ ]* 5.4 Write property test for Avatar y-sort
    - **Property 44: Avatar y-sort render order**
    - **Validates: Requirements 6.2**

  - [x] 5.5 Implement the Movement_Controller (single-player)
    - Keyboard: tile steps at 250 ms per Tile using the direction resolver, finish the current step on release, idle within 100 ms, face-but-don't-move into Collision_Tiles or out of bounds, ignore movement keys while a text input has focus
    - Click-to-move: route with `findPath`, follow at the same step rate, on a new click while the Avatar is between Tiles, finish the current step first, then route from the Tile where it ends, using only the latest click, cancel on keypress after the current step, cancel on clicking the Avatar's own Tile, and show a 1-second invalid-target marker on unreachable or Collision_Tile clicks
    - _Requirements: 8.6, 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.9, 9.10, 10.1, 10.2, 10.3, 10.7, 10.9_

  - [ ]* 5.6 Write unit tests for the Movement_Controller
    - Test invalid-target marker, own-Tile click, keyboard cancelling a route, and text-focus suppression
    - _Requirements: 9.5, 9.6, 10.3, 10.9_

- [x] 6. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 23. Rework the art and map into the Hollowmere Office (modern Halloween office)
  - [x] 23.1 Update the palette module to the 64-color Hollowmere_Palette
    - Rewrite `shared/src/palette.ts` to mirror the 64-row table in `.kiro/steering/art-direction.md` in table order: keep the 32 existing ids and constant names with their new hex values, and add one named constant per new id (for example `birch-light` → `BIRCH_LIGHT`, `pumpkin` → `PUMPKIN`); update the doc comments that say 32
    - Update `shared/src/palette.test.ts` to expect 64 steering rows, unique ids, and unique hex values, and to check that the required families (base, nature, highlight, candle, spirit) are present
    - Confirm `scripts/src/png.ts`, `scripts/src/check-assets.ts`, and their tests read the palette only through `@hollowmere/shared` and need no parsing change; keep every off-palette test fixture color (for example `#ff00ff`, `#123456`) off the new palette
    - _Requirements: 29.5, 29.11_

  - [x] 23.2 Point spawn placement at the Pumpkin Patch
    - In `shared/src/spawn.ts`, set `SPAWN_AREA_NAME = 'Pumpkin Patch'` and update the doc comments that name the Graveyard grounds and the Hollowmere Manor
    - Update fixtures and test names in `shared/src/spawn.test.ts` and `shared/src/map.test.ts` from `Graveyard grounds` and `manor.json` to `Pumpkin Patch` and `office.json`
    - _Requirements: 5.1, 5.3, 6.3_

  - [x] 23.3 Rework the floor, wall, courtyard, and effects tile generators
    - In `scripts/src/generators/tiles.ts`, replace the manor floor, wall, above-avatar, and graveyard tiles with the office set from the design: `floor/wood`, `floor/herringbone`, `floor/carpet-purple`, `floor/carpet-orange`, `floor/carpet-teal`, `floor/checker`; `walls/light-top`, `walls/light-face`, `walls/light-window`, `walls/accent-top`, `walls/accent-face`; `courtyard/grass`, `courtyard/dirt-path`, `courtyard/pumpkin`, `courtyard/tombstone`, `courtyard/open-grave`, `courtyard/iron-fence`; keep `effects/fog`, `effects/dust`, `effects/rain`, `effects/embers`
    - Draw in the bright office style from `art-direction.md`: 3–4 shade ramps per material from one family, light from the upper left, Wall_Front_Face_Tiles with a `wall-trim` baseboard, windows with `glass` panes, and fully opaque floors and walls
    - _Requirements: 29.1, 29.4, 29.5, 29.14_

  - [x] 23.4 Add furniture and Halloween décor tiles with multi-tile parts and drop shadows
    - In `scripts/src/generators/tiles.ts`, generate the single-tile objects (`office-chair`, `bean-bag`, `potted-plant`, `water-cooler`, `bookshelf`, `whiteboard`, `jack-o-lantern`, `candle`, `cauldron-coffee-pot`, `ghost-plush`, `cobweb-tl`, `cobweb-tr`, `server-rack`) and the Multi_Tile_Object parts for `desk`, `sofa`, `vending-machine`, `ping-pong-table`, `monstera`, and `autumn-tree`, with above-avatar parts under `tiles/above/` (`string-lights`, `monstera-top`, `autumn-tree-crown-tl`, `autumn-tree-crown-tr`, `awning`)
    - Export a `TILE_OBJECTS` table (`object`, and per part `tile`, `dx`, `dy`, `layer`) as the single definition of each Multi_Tile_Object arrangement
    - Draw every piece of furniture with a top surface and a front face one ramp step darker; draw a `void-black` Drop_Shadow at alpha 64–96 below and to the right of every furniture object and every jack-o'-lantern, candle, cauldron coffee pot, ghost plush, tombstone, and autumn tree, on its bottom-row and right-column parts
    - Remove the manor-only tiles (`roof-slate`, `arch-stone`, `fireplace`, `candelabra`, `table`, `chalkboard`, the `wallpaper` and `stone` walls) from `TILE_ASSETS`
    - _Requirements: 6.13, 6.14, 6.15, 29.4, 29.15, 29.16_

  - [x] 23.5 Update the tile generator tests
    - Update `scripts/src/generators/tiles.test.ts` for the new groups (`floor`, `walls`, `objects`, `above`, `courtyard`, `effects`) and the opacity rules (floors, walls, and courtyard ground opaque)
    - Test that each wall material has a top and a face Tile plus a window face; that every `TILE_OBJECTS` part image exists, is 32×32, is named `{object}-{part}`, and has a unique offset; and that each shadowed object has at least one `void-black` pixel with alpha 64–96 on its bottom-row or right-column parts
    - _Requirements: 29.4, 29.14, 29.15, 29.16_

  - [x] 23.6 Refresh the UI chrome and icons to the modern haunted style
    - In `scripts/src/generators/ui-chrome.ts`, redraw the parchment content texture (flat bright fill with edge grain), thin `dark-wood` borders with an `oak-brown` highlight line, small `iron-grey` corner ornaments, the `wax-red` wax seal with a `blood-red` shadow and `bone-white` highlight, its desaturated disabled state, and the wax-sealed letter, keeping every existing file name under `ui/`
    - In `scripts/src/generators/icons.ts`, redraw every icon as a bold flat icon with a 1-pixel `void-black` outline and bright palette fills, keeping the file names under `icons/` and the status dot colors (`moss-green`, `bruised-purple`, `bone`, `midnight-blue` with a `bone` ring)
    - Update `ui-chrome.test.ts` and `icons.test.ts` for any changed drawing rules
    - _Requirements: 29.9, 31.1, 31.2, 31.4, 31.8, 12.4_

  - [x] 23.7 Replace the manor map generator with the office map generator
    - Create `scripts/src/generators/office-map.ts` exporting `OFFICE_MAP_FILE = 'maps/hollowmere-office.json'`, `TILE_INDEX_FILE`, `OFFICE_TILES`, `OFFICE_OBJECTS`, `SPAWN_AREA` (from `SPAWN_AREA_NAME`), `T`, `buildOfficeMap(rng)`, and `officeMapGenerator`; write the tile index with `tileSize`, `tiles`, and the `objects` table from `TILE_OBJECTS`
    - Lay out the 60×46 map from the design: exactly the 10 Areas (Pumpkin Patch spawn; Lobby, Open Office, Break Room, Lounge, Game Room public; Séance Conference Room, The Library, Focus Room, Crypt Server Room private), non-overlapping, with every camera-facing building wall drawn 2 Tiles tall (Wall_Top_Tile above Wall_Front_Face_Tile, both Collision_Tiles), doorways into every room, and a front door from the Lobby to the Pumpkin Patch
    - Place every required furniture and décor object, Multi_Tile_Objects as complete part arrangements, tombstones and autumn trees inside the Pumpkin Patch, `collision` under blocking furniture, the Cursed_Bookshelf with an https `url` in The Library, and the Chalkboard (drawn as `whiteboard`) in the Séance Conference Room, each with a walkable Tile within 1 Tile
    - Register `officeMapGenerator` in `scripts/src/registry.ts` in place of `manorMapGenerator`, and delete `manor-map.ts` and `manor-map.test.ts`
    - _Requirements: 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.12, 6.13, 6.14, 6.15, 29.15_

  - [x] 23.8 Write the office map generator tests
    - Create `scripts/src/generators/office-map.test.ts`: the Map_File parses and prints back byte-identically; exactly the 10 named Areas with the 4 Private_Areas and the Pumpkin Patch as the only spawn Area; disjoint Area rectangles each with a walkable Tile; the https Cursed_Bookshelf and the Chalkboard each next to a walkable Tile; every walkable Tile connected to the Pumpkin Patch; only tile ids from the tile index; deterministic output for a seed
    - Add office-specific checks: the 2-Tile wall rule for every walkable Tile below a building wall; at least one of each required furniture and décor object; tombstones and autumn trees only inside the Pumpkin Patch; every placed Multi_Tile_Object part has all sibling parts at their `objects` offsets and layers
    - _Requirements: 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.12, 6.13, 6.14, 6.15_

  - [x] 23.9 Update client references to the office map and tile index
    - In `client/src/game/world-data.ts`, replace `MANOR_MAP_PATH` with `OFFICE_MAP_PATH = 'maps/hollowmere-office.json'` and update the doc comments; update `client/src/game/boot-scene.ts` to use it
    - Extend `parseTileIndex` to accept the `objects` table (rejecting a malformed one with an error Result) and add tests in `client/src/game/world-data.test.ts`; point its `?raw` map import at `assets/maps/hollowmere-office.json`
    - Update `client/src/assets/asset-url.test.ts` to use `/assets/maps/hollowmere-office.json`
    - _Requirements: 6.1, 6.3, 6.9, 29.10, 29.15_

  - [x] 23.10 Checkpoint - Verify the office rework end to end
    - Run `npm run assets` first (the client tests import the generated `hollowmere-office.json`), then `npm test`, `npm run typecheck`, `npm run lint`, `npm run format:check`, and the client production build (`npm run build -w @hollowmere/client`)
    - Run `npm run assets:check`: it must report no palette or tile-size violations and may fail only on the character and effect assets still awaiting task 11.1
    - Ensure all tests pass, ask the user if questions arise.

- [x] 24. Polish the Hollowmere Office visuals
  - [x] 24.1 Zoom the camera around the local Avatar
    - Add a pure `chooseZoom(viewportWidth, tileSize)` in `client/src/game/camera.ts` that returns an integer scale factor of 2 or greater so that 20–30 Tiles are visible across the width at 1280 px (at 32-px Tiles, 2× shows 20 Tiles wide); add unit tests in `client/src/game/camera.test.ts` for the 1280 px case and other widths
    - Wire it into `client/src/game/world-scene.ts`: call `cam.setZoom(chooseZoom(cam.width, TILE_SIZE))`, keep Phaser `pixelArt`/`roundPixels` on in `create-game.ts` for nearest-neighbor scaling, and keep `pointerToTile` using `cameras.main.getWorldPoint` so clicks map correctly under zoom
    - Make `computeCamera` run in zoomed space by passing the visible world extent (`cam.width / z`, `cam.height / z`) as the viewport, so Avatar centering and Map-edge clamping (Req 6.10, 6.11) still hold; update the `updateCamera` call site and any affected tests
    - _Requirements: 6.16, 6.10, 6.11_

  - [x] 24.2 Redraw floors in the calm, low-contrast style and add rugs
    - In `scripts/src/generators/tiles.ts`, redraw the floor group to 2–3 close shades with large calm patterns, no busy dither and no single-pixel speckle, tiling seamlessly with no visible 32-px grid: `floor/wood` (subtle seams), `floor/brick-bond`, `floor/carpet-grey`, `floor/carpet-navy`, `floor/checker`, and the accent `floor/carpet-purple`, `floor/carpet-orange`, `floor/carpet-teal` for rugs
    - Add a `rug` Multi_Tile_Object (a 3×2 tiled rug) to the single `TILE_OBJECTS` table so lounge and desk zones sit on a rug
    - Update `scripts/src/generators/tiles.test.ts` for the new floor tiles, the opacity rule (floors opaque), and the `rug` object arrangement
    - _Requirements: 29.4, 29.15, 6.13, 6.15, 6.17_

  - [x] 24.3 Remove window tiles and add wall décor
    - In `scripts/src/generators/tiles.ts`, remove `walls/light-window` and any window drawing, and add Wall_Decor_Tiles drawn on a `light-face`: `wall-picture`, `wall-poster`, `wall-clock`, `wall-banner` (Halloween banner), each a 1-pixel `void-black` outline with bright fills and a single highlight
    - Update `scripts/src/generators/tiles.test.ts`: each wall material has a top and a face Tile and no window Tile; at least one Wall_Decor_Tile exists and is 32×32
    - _Requirements: 29.14, 6.18_

  - [x] 24.4 Redraw desks and workstations and clean up every furniture object
    - In `scripts/src/generators/tiles.ts`, redraw `desk-left`/`desk-right` with a clean light top and darker front edge and draw a dark monitor with a colorful screen variant (code, dashboard, design), a keyboard, a mouse, an optional second monitor, a PC tower or laptop, and a per-desk personal item (plant, mug, or lamp); keep the office chair as a separate single tile that sits below the desk facing it
    - Add the new objects: `armchair`, `coffee-table` (Multi_Tile_Object), `kitchen-counter` (Multi_Tile_Object), `fridge`, `coffee-machine`, `meeting-table` (Multi_Tile_Object), and the `whiteboard` as a Multi_Tile_Object (`whiteboard-left`, `whiteboard-right`) so it reads larger; record each in the `TILE_OBJECTS` table
    - Clean up micro detail on all existing furniture and décor to the Micro Detail rules (consistent 1-px outline, top-left highlights, 3–4 shades, no speckle): make the sofa and bean bag clearly distinct from pumpkins, raise ping-pong-table contrast against the floor, and tidy plants, vending machine, and server rack; keep every Drop_Shadow at `void-black` alpha 64–96 on bottom-row/right-column parts
    - Update `scripts/src/generators/tiles.test.ts` for the new objects, the whiteboard multi-tile arrangement, and the drop-shadow checks
    - _Requirements: 6.13, 6.15, 29.4, 29.15, 29.16_

  - [x] 24.5 Re-lay out the office map into organized zones
    - In `scripts/src/generators/office-map.ts`, re-lay out the map so zones are symmetric and grid-aligned with wide walkways: Open Office desk pods of 2–4 on a carpet patch with a chair below each desk; a Lounge set (sofa facing a coffee table with an armchair each side) on a rug; a meeting table with a chair on each of its four sides in the Séance Conference Room; a kitchen-counter run with fridge, coffee machine, water cooler, and vending machine in the Break Room; a filled Library (bookshelves along walls, armchairs on a rug) and Focus Room (one desk, chair, plant); place at least one Wall_Decor_Tile on a building wall face; sprinkle Halloween décor (jack-o'-lanterns at doors, cobwebs in corners, string lights on wall tops, a few candles)
    - Remove all window tiles from the layout; use the dedicated vertical wall-side tile for 1-Tile vertical walls to fix banding; remove stray wall stubs above side doorways; keep one wall material across the whole top wall; vary the Pumpkin Patch grass so it is not repetitive and soften the graveyard fog
    - Update `scripts/src/generators/office-map.test.ts` for the new required objects (armchair, coffee table, rug, meeting table, kitchen counter, fridge, coffee machine, wall décor), the chair-below-desk and meeting-table-chairs arrangement, and the absence of window tiles; keep the existing invariants (10 Areas, 4 Private_Areas, disjoint rectangles, connectivity to the Pumpkin Patch, byte-stable print, 2-Tile walls)
    - _Requirements: 6.13, 6.14, 6.15, 6.17, 6.18, 6.8, 6.12_

  - [x] 24.6 Checkpoint - Verify the visual polish end to end
    - Run `npm run assets` first, then `npm test`, `npm run typecheck`, `npm run lint`, `npm run format:check`, and the client production build (`npm run build -w @hollowmere/client`)
    - Run `npm run assets:check`: it must report no palette or tile-size violations and may fail only on the character and effect assets still awaiting task 11.1
    - Produce a composited map preview and review it against the `art-direction.md` floor, arrangement, no-windows, micro-detail, and camera-zoom rules
    - Ensure all tests pass, ask the user if questions arise.

- [x] 25. Fix remaining office visual issues
  - [x] 25.1 Clean wall micro detail
    - In `scripts/src/generators/tiles.ts`, remove the dithered band at the bottom of each wall face and the speckle on each wall top; draw the `{material}-top`, `{material}-face`, and `{material}-side` Tiles as flat shade bands (`wall-top`, `wall-face`, `wall-shade`, `wall-trim` baseboard) with a 1-px top-left highlight and clean edge lines
    - Keep the wall-side Tiles and the Wall_Decor_Tiles (`wall-picture`, `wall-poster`, `wall-clock`, `wall-banner`) consistent with the new face bands so décor sits on the same face background
    - Update `scripts/src/generators/tiles.test.ts` with a no-isolated-pixel check for every wall Tile (no opaque pixel whose four neighbors all differ from it)
    - _Requirements: 29.4, 29.15, 6.13_

  - [x] 25.2 Add chair facings and turn table chairs toward their tables
    - In `scripts/src/generators/tiles.ts`, add `office-chair-front`, `office-chair-left`, and `office-chair-right` Tiles next to `office-chair` (kept as the back view), each with the `slate`/`charcoal` ramp, a 1-px outline, and a Drop_Shadow at `void-black` alpha 64–96
    - In `scripts/src/generators/office-map.ts`, place the facing that points at the table for every meeting-table and lunch-table chair: `office-chair` (back view) for chairs below a table, `office-chair-front` for chairs above a table, `office-chair-right` for chairs on a table's left side, `office-chair-left` for chairs on its right side
    - Update `scripts/src/generators/tiles.test.ts` for the new chair Tiles, and add a test in `scripts/src/generators/office-map.test.ts` that every chair adjacent to a meeting or lunch table uses the facing that points at that table
    - _Requirements: 6.13, 6.15, 29.4, 29.16_

  - [x] 25.3 Make the Lobby front desk seamless and enlarge the lounge rugs
    - In `scripts/src/generators/tiles.ts`, add a `reception-counter` Multi_Tile_Object (`reception-counter-left`, `reception-counter-mid`, `reception-counter-right`) whose parts join without a seam at any width, with a Drop_Shadow on its bottom-row and right-column parts, and record it in `TILE_OBJECTS`
    - Extend the `rug` object with middle-row parts (`rug-ml`, `rug-mm`, `rug-mr`) so a rug tiles to any width and height of at least 2×2 from corner, edge, and center parts
    - In `scripts/src/generators/office-map.ts`, use the `reception-counter` for the Lobby front desk and size each lounge rug to sit under the whole lounge set (sofa, coffee table, and both armchairs)
    - Update `scripts/src/generators/tiles.test.ts` for the new parts and seamless joins, and `scripts/src/generators/office-map.test.ts` for the front desk being one `reception-counter` and each lounge set lying fully on its rug
    - _Requirements: 6.13, 6.15, 6.17, 29.4, 29.16_

  - [x] 25.4 Calm the courtyard tiles and the dust effect
    - In `scripts/src/generators/tiles.ts`, remove the single-pixel speckle from `courtyard/dirt-path` and `courtyard/grass-leaves`, keeping both seamless with `grass`
    - Soften `effects/dust` to fewer, softer motes or a low-alpha wisp drawn from palette colors
    - Extend the no-isolated-pixel check in `scripts/src/generators/tiles.test.ts` to `dirt-path` and `grass-leaves` (and to `dust` where it applies)
    - _Requirements: 29.4, 29.15, 6.13_

  - [x] 25.5 Fill the lower Lobby and calm the runner
    - In `scripts/src/generators/office-map.ts`, fill the lower Lobby near the front door symmetrically with existing objects: potted plants beside the door, waiting chairs (`office-chair-front` or `armchair`) on a rug, and a welcome rug built from the `rug` parts
    - Replace the orange runner with a calmer path (`floor/brick-bond` or a muted rug) so the floor recedes
    - Keep every existing `scripts/src/generators/office-map.test.ts` invariant passing and add a check that the lower Lobby rows near the front door contain furniture
    - _Requirements: 6.13, 6.14, 6.15, 6.17_

  - [x] 25.6 Checkpoint - Verify the office fixes end to end
    - Run `npm run assets` first, then `npm test`, `npm run typecheck`, `npm run lint`, `npm run format:check`, and the client production build (`npm run build -w @hollowmere/client`)
    - Run `npm run assets:check`: it must report no palette or tile-size violations and may fail only on the character and effect assets still awaiting task 11.1
    - Produce a composited 2× preview of each room and review it against the `art-direction.md` wall, furniture, arrangement, floor, and micro-detail rules
    - Ensure all tests pass, ask the user if questions arise.

- [x] 7. Build server persistence, Space_Service, and Session_Service
  - [x] 7.1 Scaffold the server and Prisma schema
    - Create `server/` with Node.js, an HTTP framework, and Colyseus; read config (DB URL, LiveKit keys) from environment variables
    - Write `server/prisma/schema.prisma` with User, Space, SpaceMember (unique `spaceId,userId`, saved last position), Role enum, and ChatMessage per the design; create the initial migration
    - _Requirements: 2.3, 26.2_

  - [x] 7.2 Implement name validators in `shared/src/validation.ts`
    - `validateDisplayName` (trimmed 1–32) and `validateSpaceName` (trimmed 1–64), returning `Result` with the rule message
    - _Requirements: 2.5, 3.6_

  - [ ]* 7.3 Write property test for name validation
    - **Property 40: Name validation (Avatar and Space)**
    - **Validates: Requirements 3.6, 2.5**

  - [x] 7.4 Implement the Space_Service
    - `createSpace(userId, template, name)` in one DB transaction: validate name, reject unknown Templates, deep-copy the Template map, create the Owner member, return `/s/{spaceId}` Invite_Link; return "could not be created" on any failure with nothing stored
    - `resolveInvite(link)` and `ensureMember(spaceId, userId)` creating a Guest member only when none exists; enforce exactly one Owner per Space
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8_

  - [ ]* 7.5 Write property test for Invite_Link uniqueness
    - **Property 41: Invite_Link uniqueness and resolution**
    - **Validates: Requirements 2.2**

  - [ ]* 7.6 Write property test for membership invariants
    - **Property 42: Membership invariants**
    - **Validates: Requirements 2.3, 2.4, 2.6**

  - [ ]* 7.7 Write integration tests for Space creation
    - Test that a failure injected mid-transaction leaves no Space, member, or link; test that the Template map is unchanged after the Space map is edited
    - _Requirements: 2.1, 2.8_

  - [x] 7.8 Implement the Session_Service and HTTP endpoints
    - `POST /api/join/:spaceId`: reuse a valid session (keeping Role) or issue a Temporary_Session with Guest Role and no credentials; return not-found for unknown/malformed Spaces without issuing a session; reject banned members
    - Endpoints for creating a Space and saving the User's name and Avatar_Config
    - _Requirements: 1.2, 1.3, 1.4, 1.7, 2.4, 3.4_

  - [ ]* 7.9 Write integration tests for the Session_Service
    - Test issue, reuse, not-found, and banned paths
    - _Requirements: 1.2, 1.3, 1.4, 1.7_

- [x] 8. Build the authoritative World_Server
  - [x] 8.1 Implement the Colyseus SpaceRoom
    - Define `PresenceSchema` and `SpaceState` with a monotonic `seq`; set patch rate to 50 ms (20 Hz)
    - `onJoin`: validate session and non-banned membership, place the Avatar with `chooseSpawnTile`, set Status to Available, send full state
    - `move` handler: apply `validateMove` and the rate limiter; on an adjacency, bounds, or collision rejection send the authoritative position back to the requester only, within 150 ms, once per request
    - Rate-limit rejections: send at most one combined authoritative-position correction per 150 ms window, carrying the latest authoritative Tile, via pure `coalesceCorrection` in `shared/src/correction.ts` (a per-User `CorrectionState` and a timer at `lastSentAt + 150 ms`), instead of one correction per rejected request
    - `onLeave`: `allowReconnection(client, 10)` on non-consented drops, keeping Presence and Status; on consented leave, tab close, or timeout, save last position and direction (keep prior value if the save fails), remove Presence, and broadcast removal
    - _Requirements: 1.4, 5.1, 5.2, 5.3, 8.1, 8.2, 8.3, 8.4, 8.5, 8.7, 8.8, 8.9, 11.1, 11.5, 11.6, 11.7, 21.3, 21.7, 26.2, 26.4, 26.5, 26.6, 26.7_

  - [x] 8.2 Implement Status handling
    - Add `isValidStatus` to `shared/src/validation.ts`; add the room `status` handler that rejects invalid values without broadcasting and otherwise updates Presence
    - _Requirements: 21.2, 21.6_

  - [ ]* 8.3 Write property test for invalid Status rejection
    - **Property 27: Invalid Status is rejected**
    - **Validates: Requirements 21.6**

  - [x] 8.4 Track Private_Area membership in Presence
    - In the `move` handler, set `inPrivateAreaId` from `privateAreaIdAt` after each accepted step, clearing it when outside every Private_Area
    - _Requirements: 18.1, 18.8_

  - [ ]* 8.5 Write property test for inPrivateAreaId
    - **Property 18: inPrivateAreaId matches the Tile's area**
    - **Validates: Requirements 18.1, 18.8**

  - [ ]* 8.6 Write integration tests for the SpaceRoom
    - Test patch rate within 15–20 Hz, reconnection within 10 s keeping Presence and Status, removal after 10 s, and saved last position on leave
    - _Requirements: 11.1, 11.6, 11.7, 21.7, 26.2, 26.5_

  - [ ]* 8.7 Write property test for rate-limit correction coalescing
    - **Property 48: Rate-limit correction coalescing**
    - **Validates: Requirements 8.8, 8.9**

- [x] 9. Connect the client to the multiplayer server
  - [x] 9.1 Implement client networking, prediction, and interpolation
    - Join the SpaceRoom; send movement requests from the Movement_Controller while predicting locally within 50 ms; reconcile to the authoritative Tile within 200 ms; cancel an active route on rejection
    - Pure `interpolateRemote` that moves at most 1 Tile per frame and snaps for jumps over 1 Tile; walk/idle animation after 200 ms without change; draw newly joined Avatars at their position without interpolation
    - Pure `applyPresenceUpdate` that discards updates with lower `seq` than the latest applied
    - _Requirements: 9.7, 9.8, 10.8, 11.3, 11.4, 11.5, 11.8, 11.9_

  - [ ]* 9.2 Write property test for remote interpolation
    - **Property 14: Remote interpolation never jumps more than one Tile per frame**
    - **Validates: Requirements 11.3, 11.8**

  - [ ]* 9.3 Write property test for stale update rejection
    - **Property 15: Stale Presence updates are discarded**
    - **Validates: Requirements 11.9**

  - [x] 9.4 Implement the arrival flow
    - Screen state machine: loader (lantern through fog, shown within 1 s) → Avatar_Customizer → Seance_Mirror → World, with no other screens
    - Handle not-found, access-denied, and joining-failed messages with retry; replace the loader with a load-failed message and retry after 30 s or on asset failure
    - _Requirements: 1.1, 1.3, 1.4, 1.5, 1.6, 1.8, 1.9_

  - [ ]* 9.5 Write unit tests for the arrival flow
    - Test screen order, error screens never showing the Avatar_Customizer, and the 30-second timeout
    - _Requirements: 1.3, 1.4, 1.6, 1.8, 1.9_

  - [x] 9.6 Render name tags, status dots, and spawn/despawn effects
    - Draw name tags (up to 32 characters, centered) and status dots (palette colors per Status, DND ring) above the above-avatar layer, attached to each Avatar
    - Play rise-from-grave (spawn Tile inside the Pumpkin Patch) or fade-in (spawn Tile inside the Lobby) for 500–2000 ms only when the spawn Tile is in the viewport at spawn time; skip for reconnects and late viewers; finish idle facing down
    - Play dissolve-into-mist within 1.5 s on removal for viewers who can see the Avatar
    - _Requirements: 5.4, 5.5, 5.6, 5.7, 11.6, 12.1, 12.2, 12.3, 12.4, 12.5, 12.6, 26.1_

- [x] 10. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 11. Build character sprites, the Avatar_Customizer, and the Seance_Mirror
  - [x] 11.1 Implement character and effect generators
    - Draw every character and effect in the bright, saturated Hollowmere Office style from `art-direction.md`: Halloween costumes on a cheerful office crowd, 64-color palette, 3–4 shade ramps per material, `void-black` outlines, light from the upper left, and a small `void-black` drop shadow under each Avatar at alpha 64–96
    - Generate 8 Body_Types × 4 directions with 2–4 idle frames and 4 walk frames at 32×32
    - Generate at least 6 outfits, 6 headwear, and 6 accessories with one aligned frame per body/direction/frame; generate effects for all 6 Auras and the rise-from-grave (Pumpkin Patch grass and dirt), fade-in (Lobby), and dissolve-into-mist effects
    - Write a part catalog JSON listing every part id
    - _Requirements: 29.4, 29.6, 29.7, 29.8, 3.2_

  - [x] 11.2 Implement Avatar_Config logic in `shared/src/avatar.ts`
    - Part catalog types, `serializeAvatar`, `deserializeAvatar` (rejects missing parts, unknown ids, invalid JSON), `isValidAvatarConfig`, and `randomAvatarConfig(rng)`; tints drawn from the palette
    - _Requirements: 3.2, 3.7, 3.8, 3.9, 3.10_

  - [ ]* 11.3 Write property test for Avatar_Config round-trip
    - **Property 1: Avatar_Config serialization round-trip**
    - **Validates: Requirements 3.8, 3.9**

  - [ ]* 11.4 Write property test for Avatar_Config rejection
    - **Property 2: Avatar_Config rejection**
    - **Validates: Requirements 3.10**

  - [ ]* 11.5 Write property test for random defaults
    - **Property 43: Random default Avatar_Config is valid**
    - **Validates: Requirements 3.7**

  - [x] 11.6 Implement the Avatar_Customizer screen
    - Name field plus selectors for body, outfit, head, accessory, tint, and aura, always with one option selected; preselect saved values or a random valid config
    - Layered idle preview updated within 100 ms; save disabled with the 1–32 rule for invalid names; on storage failure keep selections and show an error; on success go to the Seance_Mirror
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.6, 3.7, 3.11, 3.12, 3.13_

  - [x] 11.7 Wire Avatar_Config and name changes through the World_Server
    - Room `avatar` handler validates with `deserializeAvatar` and `validateDisplayName`, rejects invalid input keeping the previous config, and broadcasts accepted changes
    - Client renders layered body/outfit/head/accessory/tint/aura sprites per Avatar and updates within 1 s; show the "look could not be saved" error on rejection
    - _Requirements: 3.5, 3.10, 12.7_

  - [ ]* 11.8 Write unit tests for the Avatar_Customizer
    - Test selector counts, disabled save on invalid names, preselection, and storage-failure handling
    - _Requirements: 3.1, 3.2, 3.6, 3.11, 3.13_

  - [x] 11.9 Implement the Seance_Mirror
    - List cameras, microphones, and speakers with defaults preselected; mirror-framed camera preview within 2 s; mic level meter at ≥10 Hz; speaker test tone of 1–3 s at ≤50% volume via `setSinkId` when supported
    - Set camera/mic on when granted and off when denied, pending, unknown, or missing, with messages; turn a device on if its pending permission becomes granted while the Seance_Mirror is open; keep join enabled; handle device disconnects within 2 s by selecting a replacement device of the same type with that type's on/off state kept, or off if none remains (Req 4.10); join with the selected devices and states
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8, 4.9, 4.10_

  - [ ]* 11.10 Write unit tests for the Seance_Mirror
    - Mock `navigator.mediaDevices` to test denied permission, no device, disconnect fallback, and join state
    - _Requirements: 4.6, 4.7, 4.9, 4.10_

- [x] 12. Build proximity A/V, the Portrait_Bar, and the speaking indicator
  - [x] 12.1 Implement subscription logic in `shared/src/proximity.ts`
    - `tileCenter`, `dist`, and `computeSubscriptions(presences, map, cfg, previous)` with Proximity_Radius 3.5, Disconnect_Radius 4.5, hysteresis, DND exclusion, and Private_Area co-membership rules
    - _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 13.7, 13.8, 13.9, 18.2, 18.6, 18.7, 18.9_

  - [ ]* 12.2 Write property test for the proximity subscription decision
    - **Property 16: Proximity subscription decision**
    - **Validates: Requirements 13.1, 13.2, 13.3, 13.4, 13.5, 13.8, 13.9**

  - [ ]* 12.3 Write property test for private-area and DND isolation
    - **Property 17: Private-area and DND media isolation invariant**
    - **Validates: Requirements 13.6, 13.7, 18.6, 18.7**

  - [x] 12.4 Implement `volumeFor(d, disconnectRadius)` in `shared/src/volume.ts`
    - 100% at d ≤ 1, linear between, 0% at d ≥ Disconnect_Radius
    - _Requirements: 14.2, 14.3, 14.4, 14.5_

  - [ ]* 12.5 Write property test for distance-based volume
    - **Property 19: Distance-based volume is monotonic and bounded**
    - **Validates: Requirements 14.2, 14.3, 14.4, 14.5**

  - [x] 12.6 Implement the Media_Service
    - Issue LiveKit tokens (one LiveKit room per Space) at join; after every Presence change in position, Status, or area, recompute `computeSubscriptions` from server Presence only, diff against current state, and apply via the LiveKit server SDK within 2 s
    - Close all of a User's subscriptions on leave
    - Push each client its desired peer set (from `computeSubscriptions`) after every recompute, so the client media controller in 12.7 can stop retrying peers that are no longer eligible
    - _Requirements: 13.1, 13.2, 13.5, 13.6, 13.7, 18.2, 18.3, 18.4, 26.3, 13.11_

  - [x] 12.7 Implement client media
    - Publish mic/camera with the Seance_Mirror devices and states; mic/camera toggles within 200 ms with icons; permission-denied and device-failure messages; device switching within 2 s without leaving calls; carry states into new calls
    - Apply `volumeFor` using drawn positions within 100 ms, 500 ms linear fade-out past Disconnect_Radius, 100% for Private_Area_Call participants
    - Retry a failed or dropped Proximity_Call up to 3 times within 10 s only while the two Users still meet the connect/keep conditions (the peer is still in the desired peer set the Media_Service pushes); once they no longer do, stop retrying and show no failure indicator (clearing one already shown); show the per-frame failure indicator only when all 3 retries fail while the pair is still eligible
    - In the World only: when a camera or microphone fails or disconnects during a call, mute it or turn it off at once, show the off icon, keep all calls open, and retry starting it (or another device of the same type) for up to 5 s; if it still fails, set it off and show a message naming the device; if a retry succeeds within the 5 s, restore the device's previous on/off state with no failure message; only after the 5 s of retries failed does a device that returns later stay muted/off until the User turns it on
    - _Requirements: 13.2, 13.10, 13.11, 14.1, 14.6, 14.7, 14.8, 16.1, 16.2, 16.3, 16.5, 16.6, 16.7, 16.8_

  - [ ]* 12.8 Write integration tests for the Media_Service
    - Use a mocked LiveKit SDK to test subscription diffs on approach, separation, DND changes, private-area entry, and leave
    - _Requirements: 13.1, 13.2, 13.5, 13.7, 18.3, 26.3_

  - [x] 12.9 Implement the Portrait_Bar
    - Pure `portraitFrames(connections)` returning one frame per distinct remote User; gilded frames at the top edge with video or Avatar portrait (camera off or no frames for 3 s), name label with ellipsis and full name on hover/focus, muted indicator, one enlarged frame at a time (click/Escape to restore), horizontal scrolling, and hide within 1 s when no calls remain
    - _Requirements: 15.1, 15.2, 15.3, 15.4, 15.5, 15.6, 15.7, 15.8, 15.9, 16.4, 26.3_

  - [ ]* 12.10 Write property test for Portrait_Bar deduplication
    - **Property 45: Portrait_Bar frame set deduplication**
    - **Validates: Requirements 15.1**

  - [x] 12.11 Implement the active-speaker indicator
    - Pure per-User classifier in `shared/src/speaker.ts` (−45 dBFS threshold, 100 ms onset, 500 ms release, immediate clear on mute or leave)
    - Feed it from LiveKit audio levels; show the candle-orange frame glow and a candle flame above the Avatar (including the local Avatar) within 300 ms; render a static flame in Lights_On_Mode
    - _Requirements: 17.1, 17.2, 17.3, 17.4, 17.5, 17.6, 17.7, 17.8, 17.9_

  - [ ]* 12.12 Write property test for the active-speaker classifier
    - **Property 20: Active-speaker classifier hold times**
    - **Validates: Requirements 17.2, 17.5, 17.8**

- [x] 13. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 22. Deploy the client, World_Server, and LiveKit
  - [x] 22.1 Configure the client for a static host with a CDN
    - Add the production Vite build config and static-host/CDN config served over https
    - Read the World_Server and LiveKit URLs from build-time environment variables
    - _Requirements: 34.9_

  - [x] 22.2 Containerize the World_Server and LiveKit for a container host
    - Add a `server/Dockerfile` and container config for a container host such as AWS, behind an https/wss endpoint
    - Add LiveKit server config with TLS and its WebRTC UDP/TCP ports; keep LiveKit API keys and the database URL as server-side environment-variable secrets that never reach the client; point at a managed PostgreSQL reachable only from the World_Server
    - _Requirements: 34.9_

  - [ ] 22.3 Add the deployment smoke test and README URL
    - Write `scripts/smoke-deploy.ts` that opens the public https URL and confirms the loader renders, exiting non-zero on failure
    - Add a Deployment section to README.md (create the file if missing) stating the public https URL
    - _Requirements: 34.9, 34.10_

- [x] 14. Build private-area visuals and chat
  - [x] 14.1 Implement private-area client behavior
    - While inside a Private_Area, draw outside Tiles at ≤50% brightness with a fog-blur overlay, inside Tiles at normal brightness
    - If the Private_Area_Call fails to connect, retry up to 3 times at 2-second intervals; after all 3 fail, stop auto-retrying and show the room-call error with a "Try again" button; leaving and re-entering the Private_Area restarts the retries; clear the error when the call connects
    - _Requirements: 18.5, 18.10_

  - [x] 14.2 Implement chat predicates in `shared/src/chat.ts`
    - `nearbyRecipients`, `dmAllowed`, `validateChatBody` (1–2000, not all whitespace), and `sortByCreatedAt`
    - _Requirements: 19.1, 19.2, 19.4, 19.6, 19.9, 19.10, 20.3_

  - [ ]* 14.3 Write property test for Nearby recipients
    - **Property 21: Nearby chat recipients**
    - **Validates: Requirements 19.1, 19.2**

  - [ ]* 14.4 Write property test for Direct_Message recipients
    - **Property 22: Direct_Message recipient subset invariant**
    - **Validates: Requirements 19.9, 19.4**

  - [ ]* 14.5 Write property test for chat body validation
    - **Property 23: Chat body validation**
    - **Validates: Requirements 19.6**

  - [x] 14.6 Implement the Chat_Service
    - Room `chat` handler: validate body, route Nearby by server Presence (not stored), store Everyone and Direct_Message messages before delivery and skip delivery if storage fails, reject DMs to non-members or banned members
    - History endpoint returning the latest 50 messages per Channel or DM pair, oldest first
    - _Requirements: 19.1, 19.2, 19.3, 19.4, 19.5, 19.6, 19.8, 19.10, 19.11_

  - [ ]* 14.7 Write integration tests for the Chat_Service
    - Test store-before-deliver, store failure delivering nothing, Nearby not stored, and the 50-message history limit
    - _Requirements: 19.5, 19.8, 19.11_

  - [x] 14.8 Implement the Chat_Panel
    - Nearby, Everyone, and Direct messages tabs with one selected; each message shows Avatar icon, name, plain-text body (React text nodes only), and local HH:MM time
    - Unread badges via a pure `formatUnread(n)` (1–99, "99+"); clear on tab select; keep typed text and show rules or errors on rejection
    - Implement the shared notification queue as pure `reduceNotifications` in `shared/src/notifications.ts` (push, dm, dismiss, and tick events; at most 3 visible; FIFO queue; a dm event for a visible letter resets its shownAt to now), for reuse by 18.8
    - DM wax-sealed letters go through the shared notification queue and are grouped by sender: one letter per sender with an unread count; a new DM from the same sender while the Chat_Panel is closed increments that letter's count in place without moving it; if the letter is on screen, the increment restarts its 5-second timer; activating the letter opens the Chat_Panel on the Direct messages tab with that sender's conversation selected and dismisses the letter
    - _Requirements: 19.6, 19.7, 19.8, 19.10, 19.11, 20.1, 20.2, 20.3, 20.4, 20.5, 20.6, 20.7, 20.8, 31.9, 31.10, 31.11, 31.12_

  - [ ]* 14.9 Write property test for plain-text rendering
    - **Property 24: Chat is rendered as literal plain text**
    - **Validates: Requirements 19.7**

  - [ ]* 14.10 Write property test for unread badge formatting
    - **Property 25: Unread-count badge formatting**
    - **Validates: Requirements 20.4**

  - [ ]* 14.11 Write property test for chat ordering
    - **Property 26: Chat ordering by createdAt**
    - **Validates: Requirements 20.3, 19.8**

  - [ ]* 14.12 Write property test for DM letter grouping
    - **Property 52: One DM letter per sender with an accurate count**
    - **Validates: Requirements 20.6, 20.8**

- [x] 15. Build interactive objects
  - [x] 15.1 Implement the Interaction_System
    - Pure `nearestInteractive(avatarTile, facing, objects)` and `interactionView(avatarTile, facing, objects)` using Chebyshev distance 1, smallest center distance, then facing direction, then Map_File order
    - The strengthened highlight and the "Press X" hint mark exactly the object X will open: both come from the same `interactionView` result (built on `nearestInteractive`), and both follow the chosen object within 100 ms when the Avatar's Tile or facing changes; the facing tie-break uses a 90° (±45°) zone measured from the Avatar's center
    - Default dim cyan glow on all objects (kept in Lights_On_Mode); X opens one panel only, ignored while typing; Escape/close returns focus to the World within 200 ms
    - _Requirements: 23.1, 23.2, 23.3, 23.4, 23.5, 23.6, 23.7, 23.8_

  - [ ]* 15.2 Write property test for interactive-object selection
    - **Property 28: Interactive-object proximity and nearest selection**
    - **Validates: Requirements 23.2, 23.3**

  - [x] 15.3 Implement the Link_Panel
    - Pure `validateBookshelfUrl` (https, 1–2048 chars); sandboxed iframe with URL header and open-in-new-tab action; "cannot be shown" fallback on refusal, error, or 10 s timeout; unavailable message for invalid URLs; calls stay connected
    - _Requirements: 24.1, 24.2, 24.3, 24.4, 24.5, 24.6_

  - [ ]* 15.4 Write property test for bookshelf URL validation
    - **Property 29: Cursed_Bookshelf URL validation**
    - **Validates: Requirements 24.5, 24.1**

  - [x] 15.5 Implement the Chalkboard Whiteboard
    - Shared: add pure `whiteboardNotSyncing(pending, ackedByLatest)` to `shared/` next to `validateWhiteboardText`; it returns true iff some pending `updateId` is not covered by the latest ack
    - Server: one Yjs doc per Chalkboard id held in World_Server memory, kept after the last viewer closes; answer `wb:sync` with the current doc state on open; on `wb:update` apply the update, broadcast it to the other viewers, and send `wb:ack` with the post-merge Yjs state vector to the originator
    - Client: freehand strokes, erase, and text items validated with `validateWhiteboardText` (1–500); track pending local `updateId`s; show the not-syncing indicator within 2 s on disconnect with pending edits kept visible
    - Client reconnect: resend all pending `wb:update`s and keep the indicator shown; clear pending ids and the indicator (via `whiteboardNotSyncing`) only when a `wb:ack` state vector covers every pending update, within 500 ms of that ack; run a 5 s resend timer that resends still-unconfirmed updates when no covering ack arrives; calls stay active
    - _Requirements: 25.1, 25.2, 25.3, 25.4, 25.5, 25.6, 25.7, 25.8, 25.9, 25.10, 25.11, 25.12_

  - [ ]* 15.6 Write property test for Whiteboard confluence
    - **Property 30: Whiteboard confluence**
    - **Validates: Requirements 25.4**

  - [ ]* 15.7 Write property test for Whiteboard text validation
    - **Property 31: Whiteboard text validation**
    - **Validates: Requirements 25.7**

  - [ ]* 15.8 Write property test for the Whiteboard not-syncing indicator
    - **Property 47: Whiteboard not-syncing indicator reflects unconfirmed edits**
    - **Validates: Requirements 25.9, 25.10, 25.11, 25.12**

  - [ ]* 15.9 Write property test for highlight and hint agreement
    - **Property 53: Highlight and hint mark the X target**
    - **Validates: Requirements 23.2, 23.3, 23.8**

- [x] 16. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 17. Build the People_Panel, statuses, and Locate/Follow
  - [x] 17.1 Implement the Status selector
    - Reachable in at most 2 clicks; 4 options with generated icons and haunted labels; current Status marked; sends the room `status` message
    - _Requirements: 21.1, 21.2, 21.4, 21.5_

  - [x] 17.2 Implement the People_Panel
    - List every connected User (including local) with name, Avatar icon, Status icon and label, and Area name or a no-Area label; update within 1 s; Locate, Follow, and Message actions on others; Message opens the DM tab with history
    - _Requirements: 21.4, 22.1, 22.2, 22.3, 22.12_

  - [x] 17.3 Implement Locate and the Ghost_Path
    - Draw a cyan Ghost_Path along the `findPath` route within 500 ms, replacing any existing path; recompute within 200 ms on moves; remove at ≤2 Tiles, on cancel/Escape, on no route, or when the target leaves, with a reason message
    - _Requirements: 22.4, 22.5, 22.6, 22.7_

  - [x] 17.4 Implement Follow
    - Route to a walkable Tile within 2 Tiles of the target, re-route within 200 ms when the target moves, hold in place when close, cancel on movement key/Escape/Stop following, and cancel with a message when the target leaves, enters a Private_Area, or is unreachable
    - _Requirements: 22.8, 22.9, 22.10, 22.11_

  - [ ]* 17.5 Write unit tests for Locate and Follow
    - Test removal conditions, cancellation inputs, and the Private_Area stop reason
    - _Requirements: 22.6, 22.7, 22.10, 22.11_

- [x] 18. Build atmosphere, sound, UI polish, and Lights_On_Mode
  - [x] 18.1 Implement lighting math in `shared/src/lighting.ts`
    - Pure `litAreasFor(map)`, `isLit(map, tile, lights, litAreas)`, and `tileLuminance(map, tile, lights, litAreas, opts)`; a Tile is lit when it is within 2 Tiles of a candle, lantern, jack-o'-lantern, or Aura source, or inside a lit Area (a Ceiling_Lit_Area or a moonlit outdoor Area)
    - `litAreasFor` treats every Area of the Hollowmere Office except the Pumpkin Patch as a Ceiling_Lit_Area and the Pumpkin Patch as moonlit; add a unit test on the generated office map
    - With Lights_On_Mode disabled, the ≤40% cap applies only to Tiles outside every light radius; non-walkable lit Tiles (walls and furniture inside a light radius) are exempt from the cap; lit walkable Tiles render at ≥70%
    - With Lights_On_Mode enabled: ≥50% walkable, fog ≤30%, Private_Area outside overlay 50–60%
    - _Requirements: 27.2, 27.6, 30.1, 30.2, 30.4, 30.9_

  - [ ]* 18.2 Write property test for Lights_On bounds
    - **Property 33: Lights_On brightness and fog bounds**
    - **Validates: Requirements 27.2, 27.6**

  - [ ]* 18.3 Write property test for atmosphere brightness bounds
    - **Property 34: Atmosphere brightness bounds (Lights_On disabled)**
    - **Validates: Requirements 30.1, 30.2**

  - [x] 18.4 Implement the Atmosphere layer
    - Darkness and light masks from `lighting.ts`; drifting fog, indoor dust, embers near candles and jack-o'-lanterns, bats, rain in the Pumpkin Patch, candle flicker
    - In Lights_On_Mode: no flicker, no screen shake, no effects changing brightness more than 3 times per second, no jump-scare effects, static dim overlay in Private_Areas
    - Centralize candle orange for active/human indicators and ghostly cyan for interactive/system indicators, each shown only while its meaning applies
    - _Requirements: 17.9, 18.5, 27.3, 27.4, 27.6, 30.3, 30.4, 30.5, 30.6, 30.7_

  - [x] 18.5 Implement Lights_On_Mode settings
    - Settings panel toggle reachable in ≤2 clicks or keyboard activations; store the choice in localStorage; use the OS reduced-motion preference before the loader's first frame when nothing is stored; apply changes within 1 s without reload or leaving calls; keep the session choice if storage fails
    - _Requirements: 27.1, 27.5, 27.7, 27.10, 27.11_

  - [x] 18.6 Implement the Audio_Engine
    - Web Audio synthesis plus generated files from `assets/` only; ambient and UI sound toggles default off; ambient fade-in 2–5 s and fade-out 0.5–2 s; default volume 40% with a per-sound cap; ≥500 ms fade-in for every sound in Lights_On_Mode
    - _Requirements: 27.4, 28.1, 28.2, 28.3, 28.4, 28.5, 28.6, 28.7_

  - [ ]* 18.7 Write property test for the default volume cap
    - **Property 35: Default sound volume cap**
    - **Validates: Requirements 28.4**

  - [x] 18.8 Implement haunted UI chrome
    - `HauntedPanel` component (parchment, wood border, iron corners) used by all panels; `WaxSealButton` for the single primary action per panel, with a desaturated disabled state and `aria-disabled`
    - Bundle open-licensed gothic and body fonts with license files and a system fallback
    - Notifications reuse the `reduceNotifications` queue from 14.8 for all notifications, shown as wax-sealed letters: at most 3 on screen; none removed automatically before 5 s, and each is auto-removed at 5 s unless dismissed earlier by click or Escape; overflow waits in a FIFO queue with no eviction of on-screen notifications; the next one shows within 500 ms of a slot freeing
    - Keyboard reachability for every control and a ≥2 px focus ring at ≥3:1 contrast; pure `contrastRatio` helper used for theme colors
    - _Requirements: 27.8, 27.9, 31.1, 31.2, 31.3, 31.4, 31.5, 31.6, 31.7, 31.8, 31.9, 31.10, 31.11, 31.12_

  - [ ]* 18.9 Write property test for text contrast
    - **Property 46: Body-text contrast ratio**
    - **Validates: Requirements 31.7**

  - [ ]* 18.10 Write unit tests for UI chrome
    - Test at most one wax-seal button per panel, disabled seal behavior, the notification lifecycle, and the focus indicator
    - _Requirements: 27.9, 31.3, 31.4, 31.9_

  - [ ]* 18.11 Write property test for the visible-notification limit
    - **Property 49: At most 3 notifications visible**
    - **Validates: Requirements 31.10**

  - [ ]* 18.12 Write property test for the 5-second minimum
    - **Property 50: No automatic removal before 5 seconds**
    - **Validates: Requirements 31.9**

  - [ ]* 18.13 Write property test for FIFO queueing without eviction
    - **Property 51: Notification queue is FIFO without eviction**
    - **Validates: Requirements 31.11, 31.12**

- [x] 19. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 20. Performance, mobile basic mode, and packaging
  - [x] 20.1 Implement adaptive remote video quality
    - Implement pure `videoQualityTarget(count, currentlyReduced)`, `RESOLUTION_RETRY_DELAYS_MS`, and `RESOLUTION_RETRY_STEADY_MS` in `shared/src/videoQuality.ts`, called from the client media controller on every change in the connected-peer count
    - Reduce every remote video to ≤320×180 within 2 s at 9 or more connected Users; keep the reduction at 7–8; restore the pre-reduction resolution within 5 s at 6 or fewer
    - On a failed resolution change, keep the current resolution and retry after 1 s, 2 s, and 4 s, then every 15 s until the change succeeds (no retry cap), re-evaluating `videoQualityTarget` before each retry and stopping once the change is no longer needed
    - _Requirements: 32.5, 32.6, 32.7, 32.8_

  - [x] 20.2 Implement mobile basic mode
    - Pure `selectMode({ touch, finePointer, viewportWidth })`; evaluate once at load and keep the result for the page session
    - Basic mode shows the World plus single-tap Chat_Panel and People_Panel; tap-to-move via the click-to-move path with the invalid-target marker; Atmosphere particle budget scaled to at most 50% via a pure `particleBudget(mode, base)`
    - _Requirements: 33.1, 33.2, 33.3, 33.4, 33.5, 33.6_

  - [ ]* 20.3 Write property test for mode selection
    - **Property 38: Mobile mode selection decision**
    - **Validates: Requirements 33.1, 33.2**

  - [ ]* 20.4 Write property test for the mobile particle cap
    - **Property 39: Mobile particle cap**
    - **Validates: Requirements 33.6**

  - [ ]* 20.5 Write automated performance benchmarks
    - Pathfinding on the office map under 10 ms per query; a 25-bot load test asserting p95 position latency under 150 ms; a scripted 25-Avatar rendering benchmark reporting average fps and slow-frame share
    - _Requirements: 10.6, 11.2, 32.1, 32.2_

  - [x] 20.6 Add LICENSE and README
    - Add one OSI-approved LICENSE file at the root with the full unmodified text
    - Write README.md naming the license; a haunted UI section covering the candle flame/frame glow, darkened fog-blurred map, object glow, and Ghost_Path with their meanings and Lights_On_Mode forms; Asset_Generator and asset check commands and output directory; local setup with runtime minimum versions, install and start commands, and the local URL
    - Add root `npm run dev:server` and `npm run dev:client` scripts matching the README
    - Keep the Deployment section and public URL added to README.md in 22.3
    - _Requirements: 30.8, 34.1, 34.2, 34.3, 34.4, 34.5, 34.6, 34.10_

  - [ ]* 20.7 Write repository packaging checks
    - Test that exactly one LICENSE file exists, README sections exist, the four steering files have a heading and paragraph, and no ignore rule excludes `.kiro`
    - _Requirements: 34.1, 34.2, 34.3, 34.4, 34.5, 34.7, 34.8_

  - [ ]* 20.8 Write property test for remote video quality hysteresis
    - **Property 54: Remote video quality hysteresis**
    - **Validates: Requirements 32.5, 32.6, 32.8**

  - [x] 20.9 Add the Kiro agent hooks
    - Create `.kiro/hooks/regenerate-assets.json` (format `{ "version": "v1", "hooks": [...] }`) with PostFileSave and PostFileCreate hooks matching Asset_Generator script paths (for example `scripts/.*\.ts$`) that run `npm run assets` and then `npm run assets:check`
    - Create `.kiro/hooks/test-on-save.json` with a PostFileSave hook matching source files (`\.(ts|tsx)$`) that runs `npx vitest --run`
    - _Requirements: 34.11, 34.12_

  - [x] 20.10 Add the demo script, the Kiro write-up, and README links
    - Add a demo script section to `.kiro/steering/product.md` if missing, timed for a 2:30–3:30 video (invite link → avatar → Seance_Mirror → proximity call → private room → chat → bookshelf/chalkboard → Lights_On_Mode)
    - Write `KIRO.md` summarizing how Kiro was used to build Hollowmere, covering specs, steering files, and agent hooks
    - Link the demo video and `KIRO.md` from README.md; the video itself is recorded by hand from the demo script
    - _Requirements: 34.13, 34.14, 34.15_

- [x] 21. Final checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 26. Add Phase-1 features: screen sharing, desks, quick interactions, workplace chat, and moderation

  - Cluster order: tasks 26.1–26.14 build the foundations. Tasks 26.15–26.27 add roles, the Members panel, kick, ban, settings, and invite rotation. Tasks 26.28–26.45 add desks. Tasks 26.46–26.58 add quick interactions and World reactions. Tasks 26.59–26.71 add workplace chat. Tasks 26.72–26.78 add screen sharing. Tasks 26.79–26.83 add file uploads (26.79 and 26.80 are the required pure validator and its property test; the rest are optional). Tasks 26.84 and 26.85 close the section. Every property test in this section is required (not marked `*`), because the P0 build ended without its optional property tests.

  - [x] 26.1 Extend the Prisma schema and write the Phase-1 migration
    - In `server/prisma/schema.prisma`, add `Space.inviteCode` (`String @unique`), `DeskClaim`, `Channel`, `ChannelMember`, `MessageReaction`, `ModerationKind`, `ModerationEvent`, and `Attachment`, and add `channelId`, `parentId`, and their relations and indexes to `ChatMessage`, exactly as the design's "Data model changes" lists them. `Role` already has `ADMIN`; keep it.
    - Copy the current schema to a temporary baseline file before editing, then run `npx prisma migrate diff --from-schema <baseline> --to-schema server/prisma/schema.prisma --script` (older Prisma versions name the flags `--from-schema-datamodel` and `--to-schema-datamodel`; check `--help`). This needs no database. Save the output as `server/prisma/migrations/<timestamp>_phase1/migration.sql`, then delete the baseline file
    - Hand-edit the SQL: add `inviteCode` as nullable, run `UPDATE "Space" SET "inviteCode" = "id"`, set it `NOT NULL`, then create the unique index; add one `general` `Channel` row (`isDefault = true`) per existing Space with `INSERT ... SELECT gen_random_uuid()::text, "id", 'general', true ...`; backfill `ChatMessage."channelId"` from that row where `"channel" = 'everyone'`
    - Add `server/src/phase1-migration.test.ts` that reads the SQL file and asserts the four-step `inviteCode` backfill, the `general` insert, the `channelId` backfill, and the unique indexes on `DeskClaim` (`spaceId, deskId` and `spaceId, userId`)
    - Run `npx prisma generate` and confirm `npm run typecheck` passes with the new models
    - _Requirements: 40.9, 42.12, 48.1, 48.9, 41.1, 49.2, 54.4_

  - [x] 26.2 Extend SpaceStore for member administration, invite codes, desk claims, and moderation events
    - In `server/src/space-store.ts`, add to `SpaceTx`: `findSpaceByInviteCode`, `setMemberRole`, `setBanned`, `listMembers(spaceId)` (member rows with `displayName`), `renameSpace`, `setInviteCode` (rejects a duplicate code), `listDeskClaims`, `upsertDeskClaim`, `deleteDeskClaimByDesk`, `deleteDeskClaimByUser`, and `appendModerationEvent`; add `inviteCode` to `SpaceRecord` and `NewSpace`
    - Implement them in `memory-space-store.ts` (with transaction rollback like the existing operations) and `prisma-space-store.ts`; keep `insertMember`, `findMember`, and the Owner count behavior unchanged
    - Extend the existing store tests to cover each new operation, the unique-code rejection, the one-claim-per-desk and one-claim-per-member rules, and rollback of a failed transaction
    - _Requirements: 37.7, 39.1, 40.3, 40.9, 41.2, 42.12, 56.5_

  - [x] 26.3 Implement the shared permission module
    - Create `shared/src/permissions.ts` with `SpaceRole`, `ROLE_RANK`, `Permission`, `PERMISSION_MIN_ROLE` (the table in requirements.md), `hasPermission`, `canCreateChannel`, `canAssignDesk`, `canKick`, `canBan`, `canUnban`, `canChangeRole`, `authorizeTargeted`, `applyRoleChange`, and `FORBIDDEN_MESSAGE`, as the design's "Permission model" section specifies; export them from `shared/src/index.ts` (one appended line)
    - Make `server/src/space-store.ts` re-export `SpaceRole` from `shared` instead of declaring it again
    - Write unit tests for the literal permission table (every Role and Permission) and for the targeting examples (Owner, Admin, Member, Guest as actor and target, self-targeting)
    - _Requirements: 35.1, 35.2, 37.1, 37.2, 37.3, 37.4, 37.5, 37.6, 38.4, 38.8, 39.6_

  - [x] 26.4 Write property test for permission monotonicity
    - In `shared/src/permissions.monotonic.test.ts`, with fast-check at 100 runs or more, tagged `Feature: hollowmere, Property 55: Permission monotonicity`
    - **Property 55: Permission monotonicity**
    - **Validates: Requirements 35.2, 35.9**

  - [x] 26.5 Write property test for role-change rules and the exactly-one-Owner invariant
    - In `shared/src/permissions.roles.test.ts`, compare `canChangeRole` and `authorizeTargeted('role', ...)` with a literal oracle over all Role triples, and fold random request sequences through `applyRoleChange` on rosters with one Owner, asserting exactly one Owner after every step and an unchanged roster after a denial; tagged `Feature: hollowmere, Property 56: Role-change rules and the exactly-one-Owner invariant`
    - **Property 56: Role-change rules and the exactly-one-Owner invariant**
    - **Validates: Requirements 37.1, 37.2, 37.3, 37.4, 37.5, 37.6, 37.11, 2.3**

  - [x] 26.6 Write property test for kick, ban, and unban targeting
    - In `shared/src/permissions.targeting.test.ts`, check `canKick`, `canBan`, `canUnban`, and the matching `authorizeTargeted` kinds against the rank rule for every Role pair and self flag; tagged `Feature: hollowmere, Property 57: Kick, ban, and unban targeting`
    - **Property 57: Kick, ban, and unban targeting**
    - **Validates: Requirements 38.4, 38.8, 39.6**

  - [x] 26.7 Write property test that denials do not depend on the target
    - In `shared/src/permissions.denial.test.ts`, assert that for any actor who is denied, `authorizeTargeted` returns a deep-equal error for any two targets; tagged `Feature: hollowmere, Property 58: Denials do not depend on the target`
    - **Property 58: Denials do not depend on the target**
    - **Validates: Requirements 35.4, 35.6**

  - [x] 26.8 Implement the shared sliding-window rate limiter
    - Create `shared/src/rate-limit.ts` with `SlidingWindow`, `slidingWindowCheck(state, now, limit)` returning `{ allowed, state, retryAfterMs }`, `RATE_LIMITS` (every row of Requirement 56.1, as named buckets), and export it from the barrel; leave `chatRateCheck` in `chat.ts` untouched
    - Write unit tests for the exact window edge (a request at `now - windowMs` no longer counts), a rejection leaving the state unchanged, and `retryAfterMs`
    - _Requirements: 56.1, 56.2, 56.6_

  - [x] 26.9 Write property test for rate limiter behavior
    - In `shared/src/rate-limit.test.ts`, compare `slidingWindowCheck` with a brute-force model over random limits and non-decreasing request times; tagged `Feature: hollowmere, Property 75: Rate limiter behavior`
    - **Property 75: Rate limiter behavior**
    - **Validates: Requirements 56.1, 56.2, 56.6**

  - [x] 26.10 Add the Phase-1 protocol constants and payload types
    - In `shared/src/protocol.ts`, add every constant and payload interface from the design's "Protocol additions" table (`ROLE_MESSAGE`, `ACTION_DENIED_MESSAGE`, `SESSION_ENDED_MESSAGE`, the close codes 4001 and 4002, `MEMBERS_CHANGED_MESSAGE`, `SPACE_RENAMED_MESSAGE`, the `ADMIN_*` messages, the `DESK_*` messages, `WAVE_*`, `KNOCK_*`, `RING_*`, `REACTION_*`, `CHANNEL_*`, `CHAT_REACT_MESSAGE`, `CHAT_REACTIONS_MESSAGE`, `CHAT_THREAD_MESSAGE`, `CHAT_DELETE_MESSAGE`, `CHAT_DELETED_MESSAGE`), `ReactionIcon`, `ChannelInfo`, `MemberListItem`, `AttachmentInfo`, and the optional fields on `ChatSendRequest` and `ChatDelivery`; add `'channel'` to `ChatChannel` and `CHAT_CHANNELS`
    - This is the only task that edits `protocol.ts` in this section; later tasks import from it
    - Update `shared/src/protocol.test.ts` (or add it) with a check that every message name is unique and that a P0 `ChatSendRequest` and `ChatDelivery` still type-check
    - _Requirements: 35.4, 35.10, 38.1, 39.2, 44.1, 45.2, 46.1, 47.3, 48.2, 49.3, 50.4, 51.1, 56.4_

  - [x] 26.11 Generate the Phase-1 icons and the Name_Plate texture
    - In `scripts/src/generators/icons.ts`, add the six 16×16 Reaction icons (`icons/reactions/{heart,thumbs-up,laugh,clap,party,ghost}.png`) and the 16×16 glyphs `wave`, `ring`, `knock`, `reaction-add`, `thread`, `hash`, `paperclip`, `members`, and `desk`, drawn to the "P1 Additions" rules in `art-direction.md` (base, nature, highlight, accent, wood, and iron families only; 1-px `void-black` outline; at most 4 shades; top-left highlight)
    - In `scripts/src/generators/ui-chrome.ts`, add `ui/name-plate.png` (24×12, 6-px caps and a 12-px stretchable center)
    - Add tests in the matching `*.test.ts` files for exact sizes, palette compliance, the absence of candle-orange, ghostly-cyan, and décor-family colors, and no isolated pixels
    - _Requirements: 55.1, 55.2, 55.3, 55.7, 29.4, 29.5_

  - [x] 26.12 Generate the knock indicator and the knock and ring sounds
    - In `scripts/src/generators/effects.ts`, add `effects/knock.png` (96×32, three 32×32 frames in `gilt-gold`, `parchment`, and `void-black`)
    - In `scripts/src/generators/sounds.ts`, add `sounds/knock.wav` (three short wooden knocks) and `sounds/ring.wav` (two bell tones) with a peak amplitude of at most 40% of full scale
    - Add tests for the frame sizes, palette compliance, no reserved colors, determinism across two runs, and the peak amplitude
    - _Requirements: 55.4, 55.5, 55.6, 55.7, 29.3_

  - [x] 26.13 Add the new assets to the asset check
    - In `scripts/src/check-assets.ts`, require every asset from Requirement 55 with its exact size (16×16, 24×12, 96×32, and the two WAV files), report each missing or wrongly sized file, and keep failing on any palette violation
    - Run `npm run assets` and `npm run assets:check` and confirm `assets/manifest.json` lists the new files
    - Extend `scripts/src/check-assets.test.ts` with a missing-asset case and a wrong-size case for the new assets
    - _Requirements: 55.6, 29.11, 29.13_

  - [x] 26.14 Checkpoint - Foundations
    - Run `npm test`, `npm run typecheck`, `npm run lint`, `npm run format:check`, and `npm run assets:check`
    - Ensure all tests pass, ask the user if questions arise.

  - [x] 26.15 Add the Permission_Service, the role cache, and the shared handler plumbing
    - Create `server/src/permission-service.ts` (`authorize`, `authorizeTargeted` over `SpaceStore.findMember`, with the single `FORBIDDEN_MESSAGE` and "Access denied" results), `server/src/rate-limits.ts` (per-User bucket maps over `slidingWindowCheck` and `RATE_LIMITS`), `server/src/online-registry.ts` (per-Space set of online User ids), and `server/src/world-actions/context.ts` (`WorldContext`, `denied(...)`, and `parse*` helpers that ignore non-objects and report the first invalid field)
    - In `space-world.ts` and `space-room.ts`, add a cached `role` to each session, send `role` after join (Req 35.10), update the online registry on join and leave, and add `setRole(userId, role)` that updates every session of the User and sends `role`; load the Role in `authorizeJoin` from the member record it already reads
    - Run this task before every other task that edits `space-world.ts` or `space-room.ts` (they run sequentially)
    - Write unit tests with the memory stores: a banned or missing member is denied, the cached role updates for a second session, `action:denied` goes only to the requester, and `retryAfterMs` is set on a rate rejection
    - _Requirements: 35.1, 35.3, 35.4, 35.7, 35.10, 56.2, 56.3, 56.4_

  - [x] 26.16 Implement the ModerationService
    - Create `server/src/moderation-service.ts` with `changeRole`, `kick`, `ban`, `unban`, `renameSpace`, `rotateInvite` (new code from the existing `generateSpaceId` generator, retried on a unique collision), and `recordEvent`, each running in one `SpaceStore.transaction` that re-reads the actor and target records, re-checks the shared rule, writes the change and its `ModerationEvent`, and returns the live effects for the room to perform after commit (target sessions to close, role to push, media update, desk claim removal, members:changed)
    - `changeRole` asserts exactly one OWNER remains and clears the target's `DeskClaim` for a new Role of GUEST; `ban` sets the flag and clears the claim; `unban` clears the flag; a repeated ban or unban is a no-op with no event; a failed audit write rolls the change back, except `kick`, which logs the failure and still succeeds
    - Write unit tests with `MemorySpaceStore` for every accepted and denied case in Requirements 37 to 41, including a concurrent role change that invalidates the rule (re-read inside the transaction)
    - _Requirements: 37.1, 37.2, 37.3, 37.4, 37.5, 37.6, 37.7, 37.9, 37.10, 38.3, 38.7, 39.1, 39.5, 39.7, 40.1, 40.3, 41.1, 41.2, 41.3, 41.4_

  - [x] 26.17 Add eject support to the Media_Service
    - In `server/src/media-service.ts`, add `SpaceMedia.eject(userId)`: add the User to an `ejected` set for the life of the room, remove the participant from LiveKit at once (not after the 100 ms recompute), and remove it again whenever a listing shows it
    - This task edits `media-service.ts`; run it before task 26.74, which edits the same file
    - Write unit tests with the fake gateway: an ejected identity is removed within one pass, a banned identity that reconnects to LiveKit is removed at the next listing, a failed removal is retried by the poll, and other participants' subscriptions are unchanged
    - _Requirements: 38.2, 39.2, 39.3_

  - [x] 26.18 Add the role, kick, ban, and unban room handlers
    - Create `server/src/world-actions/admin-actions.ts` with handlers for `admin:role`, `admin:kick`, `admin:ban`, and `admin:unban`: validate the payload, check the admin rate bucket, call the ModerationService, then perform the returned effects (`setRole`, `members:changed` to `members.view` sessions, `admin:result` to the requester)
    - In `space-world.ts` add `disconnectUser(userId, reason)`: send each session `session:ended`, close it with `KICKED_CLOSE_CODE` or `BANNED_CLOSE_CODE`, and call `media.eject`; a kick of a User with no Presence answers `not_found` ("That person is not in the World."); register the handlers in `space-room.ts`
    - Run after 26.15 and 26.17 and before every later task that edits `space-world.ts` or `space-room.ts`
    - Write room-level unit tests with fakes: Owner kicks a Member (sessions closed, Presence removed, desk released, role unchanged), Admin cannot kick an Admin, ban of an offline Member sets the flag with no disconnect, unban restores join, and a Role change sends `role` to the target's open session before its next message is evaluated
    - _Requirements: 35.7, 37.8, 37.12, 38.1, 38.2, 38.3, 38.5, 38.7, 39.1, 39.2, 39.3, 39.5, 39.7_

  - [x] 26.19 Implement the shared Invite_Code resolution functions
    - Create `shared/src/invite.ts` with `resolveInviteCode(codes, code)` and `rotateInviteCodes(codes, spaceId, newCode)` (returns an error and the unchanged mapping when another Space holds the new code), plus `INVITE_CODE_PATTERN` (22 base64url characters); export from the barrel
    - Write unit tests for resolving a missing code and for rotating to a held code
    - _Requirements: 40.3, 40.4, 40.6_

  - [x] 26.20 Write property test for invite rotation
    - In `shared/src/invite.test.ts`, generate code mappings, a Space, and a new code; assert the new code resolves to the Space, the old code to none, and every other code unchanged; tagged `Feature: hollowmere, Property 73: Invite rotation invalidates exactly the old code`
    - **Property 73: Invite rotation invalidates exactly the old code**
    - **Validates: Requirements 40.3, 40.4, 40.6**

  - [x] 26.21 Move the Invite_Link to the Invite_Code
    - In `server/src/space-service.ts`, make `createSpace` generate an `inviteCode` independent of the Space id and return `inviteLinkFor(inviteCode)`; make `resolveInvite(link)` use `store.findSpaceByInviteCode`; keep `parseInviteLink` and `SPACE_ID_PATTERN`
    - In `server/src/session-service.ts` and `server/src/api-routes.ts`, treat the `:spaceId` segment of `POST /api/join/:...` as the Invite_Code, resolve it to the Space, and continue with `space.id`; an unknown or replaced code returns the existing not-found result with no session and no member
    - Update the comments in `client/src/arrival/join-api.ts` (the path segment is the Invite_Code; the response `spaceId` is the room key); no client behavior changes
    - Write unit tests: a new Space's code differs from its id, an old code stops resolving after rotation, a migrated Space whose code equals its id still resolves, existing members get not-found on an old code, and no Space_Member is created by a replaced code
    - _Requirements: 1.3, 2.2, 40.3, 40.4, 40.5, 40.9_

  - [x] 26.22 Add the rename and invite-rotation room handlers
    - In `server/src/world-actions/admin-actions.ts`, add handlers for `admin:rename` (validate with `validateSpaceName`, store through the ModerationService, broadcast `space:renamed` to every session) and `admin:rotate-invite` (store, then send `admin:result` with the new Invite_Link to the requester only, built from the configured public origin); register them in `space-room.ts`
    - Write unit tests: a Member cannot rename or rotate (`forbidden`), an invalid name is rejected with the rule message, rotation leaves connected sessions and members untouched, and the new link goes to no other session
    - _Requirements: 40.1, 40.2, 40.3, 40.5, 40.10, 35.4_

  - [x] 26.23 Add the member list and settings HTTP routes
    - In `server/src/api-routes.ts`, add `GET /api/spaces/:spaceId/members` (requires `members.view`, merges `listMembers` with the online registry and each member's Desk id) and `GET /api/spaces/:spaceId/settings` (requires `space.settings`, returns the name and the absolute Invite_Link); use the 401, 403 "Access denied", and 403 forbidden rules of Requirement 35.5
    - Write route tests: no session gives 401, a banned member gets 403 "Access denied", a Member gets the forbidden 403 on both routes, an Admin gets the list with offline and banned members, and a member of another Space gets "Access denied"
    - _Requirements: 35.5, 36.3, 36.4, 40.10, 39.9_

  - [x] 26.24 Client: role store, denial handling, and the session-ended screen
    - Add `client/src/net/role-store.ts` (external store fed by the `role` message), handle `role`, `action:denied`, `session:ended`, `space:renamed`, and `members:changed` in `client/src/net/space-connection.ts`, and add their events to `client/src/bus.ts`
    - On `session:ended`, stop all reconnection, close the World, and show `SessionEndedScreen.tsx`: for `kicked`, the message of Requirement 38.6 with a Rejoin action that restarts the arrival from the Invite_Link; for `banned`, the access-denied message of Requirement 1.4 with no Avatar_Customizer
    - Run after 26.18 (the messages exist on the server) and before the other tasks that edit `bus.ts`
    - Write unit tests: `session:ended` stops the reconnect logic for both reasons, `role` updates the store, and `action:denied` reaches a toast letter with the server's message
    - _Requirements: 35.8, 35.10, 38.6, 39.4, 1.4_

  - [x] 26.25 Client: Members panel with the member list and role, kick, ban, and unban actions
    - Create `client/src/admin/members-api.ts`, `members-store.ts`, `admin-actions.ts`, and `role-menu.ts` (pure `rowActions(localRole, row)` built on the shared `can*` functions), and `client/src/ui/MembersPanel.tsx` as a `HauntedPanel` that lists members (name, role, online dot), the Banned section with Unban, and per-row role select, Kick, and Ban with a confirm step
    - Add the Members control to the World chrome in `GameCanvas.tsx`, rendered only when the local Role holds `members.view` and hidden in basic mode; add styles to `styles.css`; refresh on `members:changed`
    - `GameCanvas.tsx` and `styles.css` are shared with other tasks in this section and these tasks run one after another
    - Write unit tests: `rowActions` for each local Role and row Role, the panel hides for a Member, rows sort by rank then name with "Unnamed visitor", and a load failure shows the retry message
    - _Requirements: 36.1, 36.2, 36.3, 36.4, 36.5, 36.6, 36.7, 36.8, 36.9, 37.1, 38.1, 39.8_

  - [x] 26.26 Client: Space settings block in the Members panel
    - In `MembersPanel.tsx`, add the settings block: a name field with the 1-to-64 rule message, the current Invite_Link (fetched from `GET /settings`), a copy button that writes the absolute URL and shows "Copied" within 500 ms (with a select-and-ask fallback when the clipboard is blocked), and "Generate fresh invite link" with a confirm step that states the old link stops working; apply `space:renamed` to the Space name shown in the chrome
    - Add styles to `styles.css` (run after 26.25)
    - Write unit tests: copy success and clipboard-blocked paths, the confirm step gates the request, and a rotation replaces the shown link with the `admin:result` link
    - _Requirements: 40.1, 40.2, 40.3, 40.7, 40.8_

  - [x] 26.27 Checkpoint - Roles, Members panel, kick, ban, and settings
    - Run `npm test`, `npm run typecheck`, `npm run lint`, and `npm run format:check`
    - Ensure all tests pass, ask the user if questions arise.

  - [ ] 26.28 Add the Desk MapObject type to the Map_File format
    - In `shared/src/map.ts`, add `'desk'` to `MAP_OBJECT_TYPES`, add `INTERACTIVE_OBJECT_TYPES`, `deskSeat(obj)`, and `doorTiles(map, area)`; extend `parseMapFile` with the desk checks of Requirement 42.3 (integer seat inside bounds, walkable, within 1 Tile of the rectangle, `area` present, unique desk ids), each error naming the file and the MapObject
    - In `shared/src/interaction.ts`, filter by `INTERACTIVE_OBJECT_TYPES` so a desk is never highlighted or opened
    - Write unit tests: a map with desks parses, a map without desks parses as before, each malformed desk case is rejected, `doorTiles` on the office map lists the expected door Tiles, and `nearestInteractive` ignores desks
    - _Requirements: 42.3, 42.4, 45.1, 23.1_

  - [ ] 26.29 Write property test for Desk objects in Map_Files
    - In `shared/src/map.test.ts`, extend the Map generator used by Property 3 to emit Desk objects (the existing Property 3 test keeps its text and must still pass), and add the Desk round-trip and malformed-desk checks; tagged `Feature: hollowmere, Property 60: Desk objects in Map_Files`
    - **Property 60: Desk objects in Map_Files**
    - **Validates: Requirements 42.3, 42.4, 42.5**

  - [ ] 26.30 Implement the shared desk logic
    - Create `shared/src/desks.ts` with the claim reducer (`claimDesk`, `releaseDesk`, `assignDesk`, `clearDesk`, `clearUserClaim`, `deskOf`), `desksOf(map)`, `deskVisitTile(map, desk, from)` (uses `findPath` for the shortest route over the candidate Tiles), and `plateLabel(name, maxChars)`; export from the barrel
    - Write unit tests for conflict, move, assign-over, clear, an unreachable desk, and label examples ("Unnamed visitor", exactly `max` characters, a long name with an ellipsis)
    - _Requirements: 42.6, 42.7, 42.8, 42.9, 42.16, 43.4, 43.7_

  - [ ] 26.31 Write property test for desk claims
    - In `shared/src/desks.claims.test.ts`, fold random operation sequences and assert at most one desk per user and one user per desk after every step; tagged `Feature: hollowmere, Property 59: One claim per member and one member per desk`
    - **Property 59: One claim per member and one member per desk**
    - **Validates: Requirements 42.6, 42.7, 42.8, 42.9, 42.13, 42.16**

  - [ ] 26.32 Write property test for the desk visit Tile
    - In `shared/src/desks.visit.test.ts`, generate maps and desks and check `deskVisitTile` against a brute-force search over adjacent Tiles using `bfsPathLength`; tagged `Feature: hollowmere, Property 62: Desk visit Tile`
    - **Property 62: Desk visit Tile**
    - **Validates: Requirements 43.7**

  - [ ] 26.33 Write property test for Name_Plate labels
    - In `shared/src/desks.plate.test.ts`, generate names (including empty, whitespace, long, and multi-code-point names) and limits; tagged `Feature: hollowmere, Property 64: Name_Plate label fits`
    - **Property 64: Name_Plate label fits**
    - **Validates: Requirements 43.4**

  - [ ] 26.34 Implement arrival Tile selection
    - In `shared/src/spawn.ts`, add `chooseArrival(map, { replacedTile, deskSeat, saved }, rng)` returning `{ tile, source }` with the precedence of Requirement 43.1; make `chooseSpawnTile` call it with no desk and no replaced Tile so its behavior and tests do not change; export from the barrel
    - Write unit tests for each precedence step, an unwalkable seat falling through, and an unwalkable saved Tile falling through to the Pumpkin Patch
    - _Requirements: 43.1, 43.2, 5.1, 5.2, 5.3_

  - [ ] 26.35 Write property test for arrival Tile precedence
    - In `shared/src/spawn.test.ts`, generate maps, seats, saved Tiles, and replaced Tiles; tagged `Feature: hollowmere, Property 61: Arrival Tile precedence`
    - **Property 61: Arrival Tile precedence**
    - **Validates: Requirements 43.1, 43.2, 5.1, 5.2, 5.3**

  - [ ] 26.36 Implement addTemplateDesks
    - Create `shared/src/template-desks.ts` with `addTemplateDesks(spaceMap, templateMap)` as the design describes (copy desks only when the Space map has none and its layers match the Template at every desk cell); export from the barrel
    - Write unit tests for an unmodified old map, a map that already has desks, and a map edited under a desk cell
    - _Requirements: 42.15_

  - [ ] 26.37 Write property test for template desks
    - In `shared/src/template-desks.test.ts`, check the added desks, equality of everything else, and idempotence; tagged `Feature: hollowmere, Property 63: Template desks are added once`
    - **Property 63: Template desks are added once**
    - **Validates: Requirements 42.15**

  - [ ] 26.38 Generate Desk MapObjects in the office map
    - In `scripts/src/generators/office-map.ts`, emit one Desk MapObject per `desk`, `desk-dual`, and `desk-laptop` placement inside the Open Office and the Focus Room (ids `desk-open-office-N` and `desk-focus-room-1`, numbered in row-major order), with `area`, `seatCol`, and `seatRow` props and the 2×1 rectangle; skip The Library's reading desk
    - This is the only task in this section that edits `office-map.ts`; `tiles.ts` is not changed
    - Update `scripts/src/generators/office-map.test.ts`: 10 desks in the Open Office, 1 in the Focus Room, unique ids, each seat Tile walkable with an `office-chair` on it, each desk's `area` matches the containing Area, and the map still round-trips through `printMapFile` and `parseMapFile`
    - Run `npm run assets` and commit the regenerated `assets/maps/hollowmere-office.json`
    - _Requirements: 42.1, 42.2, 42.5_

  - [ ] 26.39 Server: desk state, claim, and release
    - Add `DeskSchema` and `SpaceState.desks` in `server/src/presence-schema.ts`; in `space-room.ts` `onCreate`, load claims through the `SpaceStore`, drop claims for desk ids missing from the map, and fill names from the User records; create `server/src/world-actions/desk-actions.ts` with `desk:claim` and `desk:release` handlers (Member and above, desk rate bucket, conflict and invalid denials) that update the shared reducer, the store, and `SpaceState.desks`
    - Runs after 26.18 (same hot files, sequential)
    - Write unit tests with the memory stores: claim, move claim, conflict, release, a Guest denied, a late joiner sees every claim in the initial state, and a stored claim for a missing desk id is ignored
    - _Requirements: 42.6, 42.7, 42.8, 42.11, 42.12, 42.14, 35.4_

  - [ ] 26.40 Server: desk assignment, clearing, and automatic release
    - In `admin-actions.ts`, add `admin:desk-assign` and `admin:desk-clear` (the ModerationService writes the claim change with a `DESK_ASSIGN` or `DESK_CLEAR` event; assignee must be non-banned and hold `desk.claim`); send an affected online User a generic letter message within 1 second; update `SpaceState.desks`
    - In the ModerationService and room effects, remove the target's claim from `SpaceState.desks` on kick, ban, and demotion to Guest
    - Write unit tests: Admin assigns over an existing claim and the previous owner is notified, a Guest assignee is rejected, a Member cannot assign, kick, ban, and demotion each free the desk and remove its plate state within one patch
    - _Requirements: 42.9, 42.10, 42.11, 42.13, 37.9, 38.3, 39.1_

  - [ ] 26.41 Server: desk arrival, plate names, and the startup map upgrade
    - In `space-world.ts` `join`, call `chooseArrival` with the User's claimed seat (from `SpaceState.desks` and the map's desk objects); in `SpaceWorld.avatar`, copy a saved display name into the User's `SpaceState.desks` entry
    - In `server/src/index.ts`, run `upgradeSpaceMaps` at startup: for every Space made from the Hollowmere Office Template whose map has no desks, call `addTemplateDesks` with the Template map and save it through the store
    - Write unit tests: a claimed User arrives on the seat, a replaced live session keeps its Tile, an unwalkable seat falls back, a name change updates the plate entry, and `upgradeSpaceMaps` upgrades once and does nothing the second time
    - _Requirements: 43.1, 43.2, 43.5, 42.15_

  - [ ] 26.42 Client: desk store, Name_Plates, and the desk arrival effect
    - Create `client/src/desks/desk-store.ts` (external store fed by `SpaceState.desks` through `space-state.ts`) and a Phaser `NamePlateView` that draws one `ui/name-plate` three-slice per claimed desk at the desk's top edge, below Avatars, with `plateLabel` text at 8 world px; make `avatar-effects.ts` return `fade-in` for a spawn on a claimed desk's seat Tile
    - `world-scene.ts` is shared with later tasks and these tasks run one after another
    - Write unit tests for plate placement and text, a name change updating the plate within one state patch, a removed claim removing the plate, and the effect choice for seat, Lobby, and Pumpkin Patch Tiles
    - _Requirements: 43.3, 43.4, 43.5, 43.10, 42.13, 5.5_

  - [ ] 26.43 Client: desk chip, "Go to my desk", and "Visit desk"
    - Add `DeskChip.tsx` (claim, move, and release chip when within 1 Tile of a Desk, hidden for Guests), a "Go to my desk" control in the World chrome, and a "Visit desk" action on `PeoplePanel.tsx` rows for Users who hold a claim; add `desk:go` and `desk:visit` events to `bus.ts` and handle them in `world-scene.ts` with `movement.click(tile)` after cancelling Follow and Locate (`deskVisitTile` for the visit Tile); add styles to `styles.css`; edit `GameCanvas.tsx` to mount the chip
    - Write unit tests: chip labels for each case, no chip for another User's desk, no controls for a Guest, "cannot be reached" messages, and no Visit desk action for a User without a claim
    - _Requirements: 43.6, 43.7, 43.8, 43.9, 22.2_

  - [ ] 26.44 Client: desk assign and clear in the Members panel
    - In `MembersPanel.tsx`, show each member's desk and add "Assign desk" (a list of the map's desks with their current owners) and "Clear desk" actions for actors who hold `desk.assign`, using `canAssignDesk` to hide invalid assignees
    - Write unit tests for the assign list, a Guest row offering no assign action, and the clear action
    - _Requirements: 42.9, 42.11, 36.6_

  - [ ] 26.45 Checkpoint - Claimable desks
    - Run `npm run assets`, `npm run assets:check`, `npm test`, `npm run typecheck`, `npm run lint`, and `npm run format:check`
    - Ensure all tests pass, ask the user if questions arise.

  - [x] 26.46 Add Ring letters to the notification reducer
    - In `shared/src/notifications.ts`, add `kind: 'ring'`, `lifetimeMs`, `action`, `RING_LETTER_LIFETIME_MS`, and the `ring` event as the design's "Notification reducer change" describes; make `tick` and `nextNotificationDeadline` use each letter's lifetime; leave `push`, `dm`, `dismiss`, and promotion unchanged
    - Write unit tests: the 30-second lifetime, one letter per ringer, the timer restart on a repeat ring, ordinary letters unchanged, and the 3-visible FIFO behavior with a ring letter in the queue
    - _Requirements: 46.2, 46.4, 46.5, 31.9, 31.10, 31.11, 31.12_

  - [x] 26.47 Write property test for Ring letters in the notification reducer
    - In `shared/src/notifications.test.ts`, generate event sequences with and without `ring` events; assert the 3-visible limit, per-letter lifetimes, one ring letter per ringer, and equality with the P0 behavior when no `ring` event occurs; tagged `Feature: hollowmere, Property 66: Ring letters in the notification reducer`
    - **Property 66: Ring letters in the notification reducer**
    - **Validates: Requirements 46.4, 46.5, 31.9, 31.10, 31.11, 31.12**

  - [x] 26.48 Implement the shared reaction logic
    - Create `shared/src/reactions.ts` with `REACTION_ICONS`, `ReactionIcon`, `ReactionSet`, `setReaction`, `summarizeReactions`, and `reactionFloat(tMs, lightsOn)`; export from the barrel
    - Write unit tests for the icon order, set and clear, the summary, and the float curve at 0, 1000, 2000, and 3000 ms with and without Lights_On
    - _Requirements: 47.1, 47.4, 47.7, 47.10, 49.1, 49.2_

  - [x] 26.49 Write property test for the reaction float curve
    - In `shared/src/reactions.float.test.ts`, check bounds and monotonicity over times and the Lights_On flag; tagged `Feature: hollowmere, Property 67: Reaction float curve`
    - **Property 67: Reaction float curve**
    - **Validates: Requirements 47.4, 47.7, 47.10**

  - [x] 26.50 Write property test for reaction set idempotence
    - In `shared/src/reactions.set.test.ts`, generate sets and request sequences; assert idempotence, the set-then-clear inverse, per-(user, icon) uniqueness, and summary counts; tagged `Feature: hollowmere, Property 68: Reaction set idempotence and uniqueness`
    - **Property 68: Reaction set idempotence and uniqueness**
    - **Validates: Requirements 49.1, 49.2, 49.10**

  - [x] 26.51 Implement the shared knock logic
    - Create `shared/src/knock.ts` with `knockAreasAvailable(map, avatarTile)` using `doorTiles` from `map.ts`; export from the barrel
    - Write unit tests on the office map: next to the Library doorway, inside the Library (none), far away (none), and a diagonal neighbor of a Door_Tile
    - _Requirements: 45.1, 45.9_

  - [x] 26.52 Write property test for knock availability
    - In `shared/src/knock.test.ts`, compare `knockAreasAvailable` and `doorTiles` with a brute-force oracle over generated maps and Tiles; tagged `Feature: hollowmere, Property 65: Knock availability and Door_Tiles`
    - **Property 65: Knock availability and Door_Tiles**
    - **Validates: Requirements 45.1, 45.5, 45.9**

  - [x] 26.53 Server: Wave, Knock, Ring, and World reaction handlers
    - Create `server/src/world-actions/quick-actions.ts` with the four handlers as the design's "Quick interactions" section describes (target checks, DND denial, per-target and global rate buckets, `nearbyRecipients` audiences, `knock:result` count, Ring `areaName` from `areaContaining`) and register them in `space-room.ts`
    - Runs after 26.40 and 26.41 (same hot files, sequential)
    - Write unit tests with fakes: Wave to a DND target is denied to the sender only, Wave from a far Area still reaches the target, Knock reaches only non-DND Users inside and returns the count, Knock from inside the Area or on a public Area is `invalid`, Ring carries the Area name, and a World reaction reaches exactly the Nearby recipients and the sender
    - _Requirements: 44.1, 44.2, 44.3, 44.4, 44.5, 45.2, 45.4, 45.5, 45.6, 45.10, 46.1, 46.3, 46.10, 46.11, 47.3, 47.5, 47.6, 47.8, 47.11_

  - [x] 26.54 Client: network events, letters, and sounds for quick interactions
    - In `space-connection.ts` and `bus.ts`, handle `wave:received`, `wave:shown`, `knock:heard`, `knock:result`, `ring:received`, and `reaction:shown`; in `chat-center.ts`, turn Wave, Knock, and Desk letters into generic letters, Ring into the `ring` notification event, and `knock:result` and `dnd` denials into short messages; add the "Go" button and a dismiss control to `NotificationLetters.tsx` for ring letters; map the new events to the `chat-ping`, `knock`, and `ring` sounds in `audio-plan.ts`
    - Write unit tests: letter text for each event, a repeated ring updating one letter, Go emitting `ring:go` and dismissing, and sounds playing only when UI sounds are on
    - _Requirements: 44.1, 44.3, 44.8, 45.3, 45.4, 46.2, 46.5, 46.11, 28.7_

  - [x] 26.55 Client: wave icon, reaction sprites, and knock indicator in the World
    - Add `WaveIconView`, `ReactionSprites` (up to 6 per Avatar, offsets, oldest removed, `reactionFloat`), and `KnockIndicatorView` (3 frames on `doorTiles(map, area)[0]` for 3 s for recipients only) in `client/src/game/`, wired from `world-scene.ts`; in Lights_On_Mode draw the wave icon and Reactions without movement or flicker and the knock indicator as frame 1
    - `world-scene.ts` runs one task at a time in this section
    - Write unit tests for timing (wave 2 s, knock 3 s, reaction 2 s, with tolerances), the stack limit, and the Lights_On forms
    - _Requirements: 44.2, 44.6, 45.3, 45.8, 47.4, 47.5, 47.7_

  - [x] 26.56 Client: People_Panel actions, the door Knock action, and the reaction picker
    - In `PeoplePanel.tsx`, add Wave, Ring, and Knock (rows inside a Private_Area the local Avatar is not in); add the door "Knock on {Area}" action driven by `knockAreasAvailable`, `ReactionPicker.tsx` in the World chrome (order from `REACTION_ICONS`, Escape closes), and a `reaction-keys.ts` handler for keys 1–6 that does nothing while a text input has focus (use `text-focus.ts`); mount them in `GameCanvas.tsx`, add styles to `styles.css`, and keep the picker in basic mode
    - Write unit tests: key 3 sends `laugh`, keys do nothing in a text field, the Knock action appears only next to a Door_Tile of an Area the Avatar is not in, and the picker is keyboard operable
    - _Requirements: 22.2, 44.7, 45.1, 45.7, 47.1, 47.2, 47.9, 33.1_

  - [x] 26.57 Client: Ring "Go" routing
    - In `movement-controller.ts` (or a new `ring-go.ts` it calls), handle `ring:go`: read the ringer's current Tile from `PeopleDirectory`, choose the neighbor Tile with the shortest `findPath` route (inside a Private_Area when the ringer is in one), start one route without following, dismiss the letter, and show the "cannot find a way" message when the ringer is gone or no route exists; a movement key cancels the route
    - Write unit tests: route to the nearest free neighbor, a ringer inside the Library, a ringer who left, no route, and a key press cancelling the route
    - _Requirements: 46.6, 46.7, 46.8, 46.9_

  - [ ] 26.58 Checkpoint - Quick interactions and World reactions
    - Run `npm run assets:check`, `npm test`, `npm run typecheck`, `npm run lint`, and `npm run format:check`
    - Ensure all tests pass, ask the user if questions arise.

  - [ ] 26.59 Implement the shared Topic_Channel name validator
    - Create `shared/src/channels.ts` with `DEFAULT_CHANNEL_NAME`, `CHANNEL_NAME_RULE_MESSAGE`, `MAX_CHANNELS_PER_SPACE`, and `validateChannelName`; export from the barrel
    - Write unit tests for valid and invalid names (empty, 33 characters, uppercase, underscore, space, non-ASCII)
    - _Requirements: 48.2, 48.3, 48.10_

  - [ ] 26.60 Write property test for Topic_Channel names
    - In `shared/src/channels.test.ts`, compare `validateChannelName` with the regex `^[a-z0-9-]{1,32}$` over arbitrary strings and strings built from the allowed alphabet; tagged `Feature: hollowmere, Property 70: Topic_Channel name validation`
    - **Property 70: Topic_Channel name validation**
    - **Validates: Requirements 48.2, 48.3, 48.10**

  - [ ] 26.61 Implement the shared thread logic
    - Create `shared/src/threads.ts` with `mainFeed`, `replyCounts`, `threadOf`, and `threadUnread`; export from the barrel
    - Write unit tests for the unread rule: participants only, replies by the local User excluded, opening clears the count
    - _Requirements: 50.3, 50.4, 50.6, 50.8_

  - [ ] 26.62 Write property test for thread reply counts
    - In `shared/src/threads.test.ts`, generate message sets with parents and replies; assert counts, the main feed, and the effect of adding and deleting replies and parents; tagged `Feature: hollowmere, Property 71: Thread reply counts equal stored replies`
    - **Property 71: Thread reply counts equal stored replies**
    - **Validates: Requirements 50.3, 50.4, 50.7, 50.8, 19.8**

  - [ ] 26.63 Implement the shared message audience and read check
    - Create `shared/src/chat-audience.ts` with `canReadMessage(message, userId, joinedChannels)` and `messageAudience(message, connected, joinedChannels)` for Everyone, Topic_Channel, and Direct_Message messages; export from the barrel
    - Write unit tests for each message kind and a non-party reading a Direct_Message
    - _Requirements: 49.3, 49.6, 50.1, 51.1, 19.9_

  - [ ] 26.64 Write property test for delivery audiences
    - In `shared/src/chat-audience.test.ts`, generate messages, connected sets, and joined sets; tagged `Feature: hollowmere, Property 69: Delivery audiences for reactions, threads, and deletions`
    - **Property 69: Delivery audiences for reactions, threads, and deletions**
    - **Validates: Requirements 49.3, 49.6, 50.1, 51.1, 19.9**

  - [ ] 26.65 Add the channel, reaction, and chat store extensions
    - Create `ChannelStore` and `ReactionStore` interfaces with memory and Prisma implementations (`server/src/channel-store.ts`, `reaction-store.ts`, and the `prisma-*` files); extend `ChatStore` with `channelId` and `parentId` on `ChatRecord`, `recentChannel`, `recentThread`, `countReplies`, `findMessage`, and `deleteMessage` (returns the removed ids); make the history queries exclude replies; wire the memory stores in `index.ts` store-mode selection
    - Keep `recentEveryone` as a wrapper that reads the `general` channel
    - Write store tests for each operation on the memory store, the cascade of reply and reaction deletion, and unchanged behavior of the existing P0 chat tests
    - _Requirements: 48.1, 48.9, 49.1, 49.8, 50.2, 50.7, 51.1, 56.5, 19.5, 19.8_

  - [ ] 26.66 Server: general channel, Topic_Channel handlers, and channel delivery
    - Make `createSpace` create the `general` channel in its transaction; create `server/src/world-actions/chat-actions.ts` with `channel:create`, `channel:join`, `channel:leave`, and `channel:archive` (permission and rate checks, the 50-channel cap, name conflicts, `channel:changed` broadcast, a `CHANNEL_ARCHIVE` event); extend `SpaceWorld.chat` so `channel` messages are stored, then delivered to the joined members, with the "Join this channel to post." and "This channel is archived." rejections, and `everyone` maps to `general`
    - Runs after 26.53 (same hot files, sequential)
    - Write unit tests: create, duplicate, invalid name, Guest denied, cap, join and leave change delivery, post without joining is rejected, archive blocks posts, and an Everyone message is stored with the `general` id
    - _Requirements: 48.1, 48.2, 48.3, 48.4, 48.5, 48.6, 48.7, 48.11, 19.5, 19.11_

  - [ ] 26.67 Server: chat reactions, threads, and message deletion
    - In `chat-actions.ts`, add `chat:react` (read check, archived check, the reaction rate bucket, `chat:reactions` to the audience), thread replies on `chat` with `parentId` (parent checks, delivery to the parent's audience, `chat:thread` count), and `chat:delete` (own message, or `message.deleteAny` on Everyone and Topic_Channel messages, never another User's Direct_Message; cascade; `MESSAGE_DELETE` event for another's message; `chat:deleted` to the audience); register in `space-room.ts`
    - Write unit tests: a DM third party gets the same `not_found` as for a missing message, a reply to a reply or to a DM is `invalid`, the reply count after reply and delete, parent delete removes replies, an Admin deletes another's message and an event is stored, and an Admin cannot delete a DM
    - _Requirements: 49.1, 49.3, 49.6, 49.7, 49.9, 50.1, 50.2, 50.4, 50.7, 51.1, 51.2, 51.3, 51.5, 41.1_

  - [ ] 26.68 Server: channel, channel history, and thread HTTP routes
    - In `api-routes.ts`, add `GET /api/spaces/:spaceId/channels`, `GET /api/spaces/:spaceId/chat?channelId=`, and `GET /api/spaces/:spaceId/chat/thread?parentId=`; keep `?channel=everyone` and `?dm=` unchanged in shape and make them exclude replies and include `replyCount` and `reactions`
    - Write route tests: any non-banned member reads an unjoined channel, a banned member gets 403, a thread returns the parent and the latest 50 replies oldest first, a Direct_Message parent from another pair returns the same 404 as a missing parent, and the Everyone response shape matches the P0 test fixtures
    - _Requirements: 48.4, 48.9, 50.5, 49.8, 19.8, 35.5_

  - [ ] 26.69 Client: chat state for channels, reactions, threads, and deletion
    - Extend `chat-state.ts`, `chat-center.ts`, `chat-api.ts`, and `chat-wire.ts` with `channels`, `reactions`, `threads`, and `deleted` state, the new actions, send helpers (`react`, `reply`, `deleteMessage`, `createChannel`, `joinChannel`, `leaveChannel`), per-channel unread counts that exclude Thread replies, and `threadUnread`; add the new events to `bus.ts`
    - Write reducer unit tests for each event, unread counting (a reply never raises a tab's unread), a thread's participant unread, and deletion of a parent removing its thread
    - _Requirements: 20.4, 48.8, 49.4, 50.3, 50.4, 50.6, 51.4_

  - [ ] 26.70 Client: Chat_Panel UI for channels, reactions, threads, and deletion
    - In `ChatPanel.tsx`, add the Channels tab (list, Join and Leave, unread badges, Archived group, create form with the name rule message), a per-message action row (react with the six icons, reply, delete with confirmation), Reaction chips in the fixed icon order with the pressed state, the "N replies" control with its unread count, and a `ThreadView.tsx` with the reply input; add styles to `styles.css`
    - Write component tests: four tabs, chip toggle sends `on` as the opposite of the current state, the Delete action shows only for allowed messages, a Guest sees no create form, and message bodies still render as plain text
    - _Requirements: 20.1, 20.2, 48.8, 49.4, 49.5, 50.3, 50.4, 50.5, 51.6, 19.7_

  - [ ] 26.71 Checkpoint - Workplace chat
    - Run `npm test`, `npm run typecheck`, `npm run lint`, and `npm run format:check`
    - Ensure all tests pass, ask the user if questions arise.

  - [x] 26.72 Implement the shared screen-share audience function
    - Create `shared/src/screen-share.ts` with `audioAudience(userId, desired)` and `screenShareAudience(sharerId, desired)`, both over the same `peersOf` helper on the pair set; export from the barrel
    - Write unit tests for a Proximity_Call pair, a Private_Area group, a DND sharer (empty audience), and a third User who is within range of only one of two others
    - _Requirements: 52.5, 52.7, 52.15_

  - [x] 26.73 Write property test for the screen-share audience
    - In `shared/src/screen-share.test.ts`, generate Presences and previous pair sets, compute `desired` with `computeSubscriptions`, and compare the two audiences for every User; tagged `Feature: hollowmere, Property 72: Screen-share audience equals audio audience`
    - **Property 72: Screen-share audience equals audio audience**
    - **Validates: Requirements 52.5, 52.6, 52.7, 52.15, 18.6**

  - [x] 26.74 Media_Service: screen tracks and the Guest block
    - In `server/src/livekit-gateway.ts`, give `createToken` a `canShareScreen` option that sets `canPublishSources`, add `setScreenSharePermission`, and add `screenTrackSids` to `ListedParticipant` (default empty)
    - In `media-service.ts`, add `canShareScreen(userId)` to `SpaceMediaOptions` and `roleChanged(userId)` to `SpaceMedia`; drop a peer's screen tracks from a subscriber's target set when that peer cannot share; wire `space-room.ts` to pass the role-based `canShareScreen` and to call `roleChanged` from `setRole`
    - Runs after 26.17 and 26.66 (same files, sequential)
    - Write unit tests with the fake gateway: a viewer is subscribed to a sharer's screen track exactly when subscribed to that sharer's audio, the subscription is removed within the 2-second recompute after the sharer moves away, enters a Private_Area, goes DND, or leaves, a Guest identity's screen track is never subscribed, demotion calls `setScreenSharePermission(false)`, and two simultaneous sharers each reach their own audience
    - _Requirements: 52.5, 52.6, 52.7, 52.8, 52.14, 37.8, 13.1, 18.6_

  - [x] 26.75 Client: screen capture, publishing, and error handling
    - In `media-adapter.ts`, `livekit-adapter.ts`, and `media-controller.ts`, add `startScreenShare`, `stopScreenShare`, `onRemoteScreens`, `sharing`, and `screens` snapshot fields; capture with `getDisplayMedia` for video only (`setScreenShareEnabled(true, { audio: false, ... })`), end the share within 500 ms when the track ends, and add the pure `classifyShareError` in `client/src/media/screen-share.ts`; make `video-quality.ts` never reduce a screen track and exclude screens from the connected-peer count
    - Write unit tests: each error class maps to its message, cancel and deny publish nothing, the browser Stop-sharing ends the share, a second start while sharing is ignored, camera and microphone states are unchanged, and the peer count ignores screens
    - _Requirements: 52.2, 52.3, 52.4, 52.9, 52.10, 32.5_

  - [x] 26.76 Client: Screen_Share frames and enlarging in the Portrait_Bar
    - In `portrait-frames.ts`, return a frame union with `kind: 'camera' | 'screen'` and keys `userId` and `screen:userId`, with each screen frame directly after its owner's camera frame; in `PortraitBar.tsx` and `styles.css`, render screen frames labelled "{Name}'s screen", with the "Waiting for {Name}'s screen" placeholder after 3 s of no frames, no speaker glow, and an enlarged size of at least 80% of the viewport width and height with `object-fit: contain`; the one-enlarged rule covers both kinds, Escape and a click return it, a removed frame closes the enlarged view, and Lights_On_Mode removes the transition
    - Write unit tests: frame order and keys for several sharers, one enlarged at a time across kinds, removal within 1 s closes the enlarged view, no glow on a screen frame while its owner speaks, and basic mode renders no screen frames
    - _Requirements: 53.1, 53.2, 53.3, 53.4, 53.5, 53.6, 53.7, 15.3, 15.4, 33.1_

  - [x] 26.77 Client: screen share control and indicator
    - In `MediaControls.tsx`, add the share control with `icons/screen-share.png`, hidden for Guests and in basic mode, disabled with a message when `getDisplayMedia` is missing, showing a `wax-red` dot and "Sharing, visible to N" while sharing (N from the latest `media:peers`) and "No one can see your screen right now." when N is 0; show the denied and cancelled messages as letters; add styles to `styles.css`
    - Write unit tests: states idle, sharing, and DND-with-no-audience, no candle-orange or cyan class on the control, and the control absent for a Guest and in basic mode
    - _Requirements: 52.1, 52.3, 52.7, 52.11, 52.12, 52.13_

  - [x] 26.78 Checkpoint - Screen sharing
    - Run `npm test`, `npm run typecheck`, `npm run lint`, and `npm run format:check`
    - Ensure all tests pass, ask the user if questions arise.

  - [x] 26.79 Implement the shared attachment validator
    - Create `shared/src/attachments.ts` with `ATTACHMENT_LIMITS`, `sniffAttachmentType`, `sanitizeAttachmentName`, and `validateAttachment` as the design specifies, with no Node `Buffer` use; export from the barrel
    - Write unit tests for each signature, spoofed extensions (a PNG named `.svg`, an HTML file named `.txt` that contains a NUL byte), the 2 MiB edge, an empty file, and name sanitization (path separators, control characters, 100-character limit)
    - This task is required even though the upload feature is optional, because Property 74 covers it
    - _Requirements: 54.1, 54.2, 54.3, 54.12_

  - [x] 26.80 Write property test for attachment validation
    - In `shared/src/attachments.test.ts`, compare `validateAttachment` with an independent oracle over arbitrary names, sizes, and bytes (including bytes with each signature prefix); tagged `Feature: hollowmere, Property 74: Attachment validation`
    - **Property 74: Attachment validation**
    - **Validates: Requirements 54.1, 54.2, 54.3, 54.12**

  - [x]* 26.81 Add the Blob_Store and Attachment store
    - Create `server/src/blob-store.ts` (`BlobStore` with `put`, `get`, `delete`; `MemoryBlobStore`; `LocalDiskBlobStore` under a configured directory with path-traversal-safe keys; `S3BlobStore` using `@aws-sdk/client-s3` with endpoint, bucket, region, and credentials from environment variables) and `server/src/attachment-store.ts` (memory and Prisma, with `totalBytes(spaceId)`, attach, and list unattached older than a cutoff); select the blob store in `config.ts` and `index.ts`
    - Write tests for the memory and local-disk blob stores (including a key with `..`), the Attachment store, and a fake-S3 test of the S3 request shape
    - _Requirements: 54.4, 54.8, 54.9, 56.5_

  - [x]* 26.82 Server: attachment upload, download, chat integration, and the sweep
    - In `api-routes.ts`, add `POST /api/spaces/:spaceId/attachments` (raw body limit 2 MiB, `X-Attachment-Name`, `attachment.upload`, the upload rate bucket, the Space quota, `validateAttachment`, blob put then metadata) and `GET /api/spaces/:spaceId/attachments/:id` (read check, `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: sandbox`, `Cache-Control: private, no-store`, the same 404 for missing and unauthorized); extend `chat` to accept `attachmentIds` and an empty body with at least 1 Attachment; delete blobs when a message is deleted; add a `sweepOrphans` job that runs every 10 minutes
    - Write route and room tests: a spoofed Content-Type is ignored, an SVG is rejected, a Guest is denied, the quota is enforced, a DM Attachment is 404 for a third User, the download headers are present, deletion removes the blob, a failed blob delete is logged and swept, and a 1-hour-old unattached upload is swept
    - _Requirements: 54.1, 54.2, 54.5, 54.6, 54.7, 54.8, 54.9, 19.6_

  - [x]* 26.83 Client: attachment picker and chips
    - In `ChatPanel.tsx`, add a paperclip control (hidden for Guests) that uploads up to 3 files before send with progress and the validation error text, shows Attachment chips (name, size, download link) on stored messages, never renders an Attachment inline, and allows an empty body when at least 1 file is attached; add styles to `styles.css`
    - Write component tests for the 3-file limit, the Guest view, an upload error, and the chips
    - _Requirements: 54.1, 54.7, 54.10, 20.2_

  - [ ] 26.84 Document the Phase-1 features
    - In `README.md`, add sections on roles and the Members panel, desks, quick interactions, channels, screen sharing, the migration step (`npx prisma migrate deploy`), the new environment variables (the blob store settings when uploads are enabled), and the limitation that Attachments are not scanned for viruses; add the new indicators and their meanings to the haunted UI section (none uses candle orange or cyan); update `KIRO.md` with the P1 spec numbers
    - Keep the README sections that existing tests assert (license, haunted UI, Asset_Generator, local setup) and make sure those tests still pass
    - _Requirements: 54.11, 30.8, 34.3_

  - [ ] 26.85 Final checkpoint - Phase-1 end to end
    - Run `npm run assets`, `npm run assets:check`, `npm test`, `npm run typecheck`, `npm run lint`, `npm run format:check`, and the client production build (`npm run build -w @hollowmere/client`)
    - Add or run a server integration test that walks one Space through: a Guest joins, the Owner promotes the Guest to Member, the Member claims a desk and arrives there on the next join, shares a screen to a neighbor, waves, reacts, posts in a channel with a thread reply and a Reaction, is kicked, rejoins, is banned, and is denied at the next join; assert every step with the memory stores and fake gateway
    - Ensure all tests pass, ask the user if questions arise.

- [x] 27. Kiroween polish (Kiro Web)

  - Task 27 comes after task 26 and keeps every earlier number unchanged. It adds no assets: it reuses the existing icons, the haunted chrome styles, and the Hollowmere_Palette, so `npm run assets` is not needed. Its sub-tasks run one at a time because most of them edit `styles.css`, `GameCanvas.tsx`, and `SettingsPanel.tsx`: 27.1, 27.2, 27.3, then the smallest changes first (27.7, 27.6, 27.5, 27.4, 27.8, 27.9, 27.10, 27.11)

  - [x] 27.1 Mobile joystick
    - In `settings.ts`, add a `MovementSettingStore` (`'joystick' | 'tap'`, default `'joystick'`), stored under `hollowmere.movement` with the same storage-failure rules as Lights_On_Mode
    - Add `mode.ts`: `isTouchOnly(input)` (touch reported, no fine pointer) and `readTouchOnly()` for the Joystick and the Settings row
    - Add `ui/joystick-state.ts` (pure: drag vector to the held arrow key with a 25% dead zone, and a driver that emits key down and up changes) and `ui/Joystick.tsx` (bottom-left, `parchment` base, `dark-wood` border, `iron-grey` knob, pointer capture); add the `movement:key` bus event, and have `world-scene.ts` call `movement.keyDown` and `movement.keyUp` for it, as for the keyboard
    - Add a "Movement: Joystick / Tap to move" row to the Settings panel (touch-only devices) and mount the Joystick in `GameCanvas.tsx`; tap-to-move stays untouched
    - Write unit tests next to `settings.ts`, `mode.ts`, `joystick-state.ts`, `Joystick.tsx`, and `SettingsPanel.tsx`
    - _Requirements: 57.1, 57.2, 57.3, 57.4, 57.5, 57.6, 9.1, 9.6, 33.4_

  - [x] 27.2 Mobile layout
    - In `styles.css`, keep the toolbar to one row with icon-only buttons below 768 px (names stay in `aria-label`), place the reaction tray above the toolbar and centered on the viewport, and keep panels clear of the avatar strip and the Joystick in landscape
    - In `ReactionPicker.tsx` and `reaction-picker-state.ts`, close the tray on a tap outside it
    - Move the arrival "Lights On Mode" strip so it never covers the Avatar_Customizer: reserve its space in the arrival screen layout and let the customizer scroll inside the space that is left
    - Write unit tests for the outside-tap rule, the toolbar labels, and the stylesheet rules
    - _Requirements: 57.7, 57.8, 57.9, 57.10, 33.1_

  - [x] 27.3 Media-off display
    - In `MediaControls.tsx`, show the off icon and "Off" and disable the microphone and camera buttons while the media availability is `unavailable`
    - In `media-controller.ts`, report no failed peers while the availability is `unavailable`, so the Portrait_Bar shows no "Connection failed" card
    - Write unit tests for the buttons and for the snapshot
    - _Requirements: 57.11, 57.12, 57.13, 13.10, 16.1_

  - [x] 27.4 Joystick on/off, position, and look
    - In `settings.ts`, add the `JoystickPositionSetting` store (`left | middle | right`, default `right`, key `hollowmere.joystickPosition`); keep the `hollowmere.movement` store as the on/off value
    - In `SettingsPanel.tsx`, replace the Movement row with a "Joystick: On / Off" switch and a "Joystick position: Left / Middle / Right" choice (touch-only devices)
    - In `Joystick.tsx` and `styles.css`: 96 px, `data-position`, opacity 0.7 until touched, bottom `calc(64px + env(safe-area-inset-bottom))`, a round iron knob with a 1 px `iron-dark` outline and a `stone-grey` top-left highlight; landscape side panels on the Joystick's side end above it
    - Update the tests next to `settings.ts`, `SettingsPanel.tsx`, `Joystick.tsx`, and `mobile-layout.test.ts`
    - _Requirements: 58.1, 58.2, 58.3, 57.1_

  - [x] 27.5 Letters below the Portrait_Bar
    - In `GameCanvas.tsx`, render `NotificationLetters` inside `.world-top`, directly after the `PortraitBar`; in `styles.css`, make `.world-top .notice-letters` static with `pointer-events: auto`
    - In `NotificationLetters.tsx`, show at most 2 letters on touch-only devices; in `main.tsx`, mark `<html data-touch-only>`, and in `styles.css` make touch-only Portrait_Bar frames 96 px wide with an 84x63 picture
    - Write tests for the letter limit, the stack order, and the frame sizes
    - _Requirements: 58.4, 58.5, 15.1, 31.8_

  - [x] 27.6 View: Near / Far
    - In `camera.ts`, add `viewZoom(view, viewportWidth, tileSize)` (Near is `chooseZoom`, Far is 1) and `defaultView(touchOnly, viewportWidth)`; in `settings.ts`, add the `hollowmere.view` store; in `world-scene.ts`, zoom with `viewZoom`; add the View row to Settings
    - Update `camera.test.ts` and the settings tests
    - _Requirements: 58.6, 6.16_

  - [x] 27.7 Server: HOLLOWMERE_JOIN_ROLE
    - In `config.ts`, add `parseJoinRole(env)` (`GUEST` or `MEMBER`, default `GUEST`); in `space-service.ts`, take `joinRole` in `SpaceServiceDeps` and pass it to `insertMemberIfAbsent`; read it in `index.ts` and document it in `server/.env.example`
    - Write tests in `config.test.ts` and `space-service.test.ts`
    - _Requirements: 58.7, 2.4, 2.6_

  - [x] 27.8 Room banner
    - Add `ui/area-banner-state.ts` (pure: the Area at a Tile, when the banner changes, 3 s lifetime) and `ui/AreaBanner.tsx` (follows the local Tile from the bus, like `DoorKnock`); mount it last in the `WorldTop` stack in `GameCanvas.tsx`; add styles with a fade that Lights_On_Mode turns off
    - Write tests for the state and the markup
    - _Requirements: 58.8, 27.1_

  - [x] 27.9 Follow to the nearest Tile and to the door
    - In `follow.ts`, walk to the reachable Tile nearest the target when no Tile within 2 can be reached, and for a target in a Private_Area return a `door` outcome with the nearest reachable Door_Tile
    - In `shared/src/notifications.ts`, add the `knock` letter kind with a `knock` action; in `chat-center.ts`, push it on `follow:door` and send `knock:send` from its Knock button; in `NotificationLetters.tsx`, draw it like the Ring_Letter; in `world-scene.ts`, walk to the door and emit `follow:door`
    - Update `follow.test.ts` and add tests for the letter
    - _Requirements: 58.9, 58.10, 22.8, 22.11, 45.2_

  - [x] 27.10 First-visit tutorial
    - Add `ui/tutorial-state.ts` (pure: the 3 cards, their done rules, and the `hollowmere.tutorial` store) and `ui/Tutorial.tsx` (one card above the toolbar, raised above the Joystick when it is shown, with Skip); mount it in `GameCanvas.tsx` with the People_Panel state and the media snapshot
    - Write tests for the state and the markup
    - _Requirements: 58.11_

  - [x] 27.11 Grouped Settings panel
    - In `SettingsPanel.tsx`, add `SettingsGroup` (a small heading and its rows) and group the controls: Display, Movement (touch-only), Sound, Help with "Show tutorial again"
    - Keep every existing control and test; add tests for the group order and the Help button
    - _Requirements: 58.12, 27.1, 28.1_

- [x] 28. Kiroween mini-games (Kiro Web)

  - Task 28 comes after task 27 and adds no assets: it reuses the generated jack-o'-lantern tile, the camera icon, the existing sounds, and the haunted chrome styles, so `npm run assets` is not needed. Its sub-tasks run in order because they share `GameCanvas.tsx`, `world-scene.ts`, and `styles.css`

  - [x] 28.1 Candy Hunt
    - Add `candy/candy-hunt.ts` (pure: the candy Tiles of a Map, the per-Space progress, collecting on a Tile, and the bonus) with a store that `world-scene.ts` and React share
    - Add `game/candy-view.ts` (draws the candies not yet found, bobbing except in Lights_On_Mode) and mount it in `world-scene.ts`; add `ui/CandyHunt.tsx` (follows the local Tile from the bus, shows the letters, sends the Party reaction) and the chip in the Space name label
    - Write tests for the Tile choice, the progress store, the collect rules, the chip, and the view
    - _Requirements: 59.1, 59.2, 59.3, 59.4, 47.3_

  - [x] 28.2 Ghost Postcard
    - Add `ui/postcard-layout.ts` (pure: the layout and the drawing calls of the gilded frame, the caption, and the name) and `ui/Postcard.tsx` (the toolbar button and a small panel with the preview, Download, and Share)
    - In `world-scene.ts`, answer `postcard:capture` with a renderer snapshot on `postcard:captured`
    - Write tests for the layout and drawing, the share check, and the markup
    - _Requirements: 59.5_

  - [x] 28.3 Trick or Treat
    - In `shared/src/protocol.ts` and `rate-limit.ts`, add `trickortreat`, `trickortreat:received`, and the `trickTarget` and `trickAll` buckets; in `server/src/world-actions/quick-actions.ts`, add the handler next to Wave
    - On the client: the `trickortreat` letter kind with Treat and Trick buttons for `knock:heard`, the wire parse and send in `space-connection.ts`, `trick-or-treat.ts` for the knocker's letter, reaction, and mist, the sounds in `audio-runtime.ts`, the bonus candy, and the local mist in `world-scene.ts`
    - Write tests next to each change, including the server handler mirroring the Wave tests
    - _Requirements: 59.6, 59.7, 59.8, 59.9, 44.1, 45.3, 56.1_

- [x] 29. Phone comfort (Kiro Web)

  - Task 29 comes after task 28 and adds no assets: it reuses the existing icons and styles, so `npm run assets` is not needed. Its sub-tasks run in order because most of them edit `styles.css`, `GameCanvas.tsx`, and the toolbar files

  - [x] 29.1 Chrome height and safe area
    - In `styles.css`, write each `100vh` rule as a `100vh` fallback line followed by `100dvh`; in `client/index.html`, add `viewport-fit=cover`; add `env(safe-area-inset-*)` to the toolbar, `.world-top`, and Joystick offsets
    - Write stylesheet and `index.html` tests in `mobile-layout.test.ts`
    - _Requirements: 60.1_

  - [x] 29.2 Game feel on touch
    - In `styles.css`, set `user-select`, `-webkit-user-select`, `-webkit-touch-callout`, `-webkit-tap-highlight-color`, and `touch-action: manipulation` on the body and the World chrome, `touch-action: none` on the canvas, and keep inputs, text areas, and chat message text selectable
    - Write stylesheet tests in `mobile-layout.test.ts`
    - _Requirements: 60.2_

  - [x] 29.3 One menu on phones
    - Add `ui/PhoneMenu.tsx` (the Menu button and the sheet of tiles, which press the hidden toolbar controls through `data-menu-item`) and `ui/phone-menu-state.ts` (pure: the tiles to show); mark the toolbar controls with `data-menu-item`; in `styles.css`, hide those controls on touch-only devices
    - Write tests for the tile list, the markup, and the stylesheet rules
    - _Requirements: 60.3, 52.1, 36.1_

  - [x] 29.4 Proper close
    - Add `ui/PanelHeader.tsx` (the title and the 44x44 "✕" button) and `ui/use-dismiss.ts` (Escape and outside presses, with the touch-only option and the opener exemption); use them in `HauntedPanel` and in the Settings, People, Chat, Members, Devices, Postcard, and Menu panels; make the header sticky
    - Write tests for the outside-press rule, the header markup, and each panel's header
    - _Requirements: 60.4_

  - [x] 29.5 Bigger controls
    - In `settings.ts`, add the `hollowmere.joystickSize` store; add "Joystick size: Small / Medium / Large" to the Movement group; size the Joystick through `--joystick-size` and use it in every rule that clears the Joystick; make touch toolbar buttons at least 44x44
    - Update the Joystick, settings, Settings panel, and layout tests
    - _Requirements: 60.5_

  - [x] 29.6 Zoom Near / Medium / Far
    - In `camera.ts`, add Medium (1.5) to `viewZoom` and make Medium the touch-only default in `defaultView`; add Medium to the View row
    - Update `camera.test.ts` for the non-integer zoom, and the settings and Settings panel tests
    - _Requirements: 60.6, 6.16_

  - [x] 29.7 Movable video
    - Add `ui/video-position.ts` (pure: the 6 px drag threshold, clamping, and the `hollowmere.videoPosition` store) and `ui/MovablePortraitBar.tsx` (drags the Portrait_Bar, swallows the click after a drag, re-clamps on resize); add "Reset video position" to the Display group
    - Write tests for the drag rules, the clamping, the store, and the reset button
    - _Requirements: 60.7, 15.3_

  - [x] 29.8 No gap above the toolbar
    - In `styles.css`, on touch-only devices, end the open panels at `--toolbar-top` (the toolbar's top edge, including the safe area)
    - Write stylesheet tests
    - _Requirements: 60.8_

  - [x] 29.9 Candy chip placement
    - Move the Space name label to `ui/SpaceNameLabel.tsx`; on touch-only devices, show only the chip at the top-left inside the safe area and start `.world-top` below it; on other devices, publish the box edge as `--space-box-right` and start the toolbar to its right
    - Write tests for the measurement and the stylesheet rules
    - _Requirements: 60.9_

  - [x] 29.10 Postcard icon
    - In `Postcard.tsx`, use `icons/reactions/ghost.png` for the button (and its Menu tile)
    - Update `Postcard.test.tsx`
    - _Requirements: 60.10_

  - [x] 29.11 Readable postcard text
    - In `postcard-layout.ts`, size the caption and the name at least 4% of the postcard's height and grow the band to fit
    - Update `postcard-layout.test.ts` across image sizes
    - _Requirements: 60.11_

- [x] 30. Kiroween extras (Kiro Web)

  - Task 30 comes after task 29 and adds no assets: it reuses the generated cauldron object tile, the Ghost reaction icon, and the haunted chrome styles, so `npm run assets` is not needed

  - [x] 30.1 Fortune crystal ball
    - Add `fortune` to `MAP_OBJECT_TYPES`; add `game/fortune.ts` (pure: the 20 fortunes, the no-repeat deck, and the object's Tile in the Séance Conference Room) and `attachFortunes` (answers `interact:open` for it with a letter and closes it at once), started in `GameCanvas.tsx`
    - In `world-scene.ts`, add the object to the Interactive_Objects the Interaction_System uses and draw its image
    - Write tests for the deck, the placement on the office Map, and the letter
    - _Requirements: 61.1, 61.2, 23.2, 23.3_

  - [x] 30.2 Shortcuts
    - Add `ui/shortcuts.ts` (pure: which action a key press means) and `ui/ShortcutsCard.tsx` (the card, with the panel header and outside-press close); in `GameCanvas.tsx`, wire "?", C, P, and comma
    - Write tests for the key rules and the card
    - _Requirements: 61.3, 61.4, 47.2, 60.4_

  - [x] 30.3 Ghost buddy
    - In `settings.ts`, add the `hollowmere.ghostBuddy` store and a "Ghost buddy: On / Off" switch in the Display group; add `game/ghost-buddy.ts` (pure: when it shows and where) and draw it in `world-scene.ts`
    - Write tests for the rules, the store, and the switch
    - _Requirements: 61.5, 61.6, 59.3_

  - [x] 30.4 Arrival headcount
    - In `server/src/api-routes.ts`, add `GET /api/spaces/:code/count` with the online registry; on the client, add `arrival/headcount-api.ts` and the headcount line in `ArrivalLayout`
    - Write a server route test and client tests for the fetch, the text, and the markup
    - _Requirements: 61.7, 61.8, 1.1_

- [ ] 31. Onboarding and floating joystick (Kiro Web)

  - Task 31 comes after task 30 and adds no assets: the light bulb is a text glyph, and the cards reuse the haunted chrome styles. Its sub-tasks run in order

  - [x] 31.1 One movement mode on phones
    - In `settings.ts`, migrate the saved Movement value and drop the Joystick position store; in `SettingsPanel.tsx`, replace the Joystick rows with "Movement: Joystick / Tap to move" and "Joystick size"
    - Rewrite `ui/Joystick.tsx` as the floating Joystick (a touch on the World canvas shows it under the finger); add `game/tap-move.ts` (when a tap walks) and use it in `world-scene.ts`; update the tutorial text
    - Update the Joystick, settings, Settings panel, tutorial, and layout tests, and test `tap-move.ts`
    - _Requirements: 62.1, 62.2, 62.3, 57.3, 33.4_

  - [x] 31.2 Arrival cards with a fixed footer
    - In `AvatarCustomizer.tsx` and `SeanceMirror.tsx`, split each card into a scrolling body and a footer with the action button; add the step label to `HauntedPanel`; add the styles
    - Write tests for the footer, the step labels, and the styles
    - _Requirements: 62.4, 3.1, 4.1_

  - [x] 31.3 Lights On icon button
    - In `ArrivalFlow.tsx`, replace the Lights On strip with a 44x44 light-bulb button in the top-right corner, and give the arrival screen room for it
    - Update the arrival layout tests
    - _Requirements: 62.5, 27.1, 57.9_

  - [ ] 31.4 In-app browser hint
    - In `mirror-state.ts`, add the one-line hint when the camera or microphone permission is denied
    - Update `mirror-state.test.ts`
    - _Requirements: 62.6, 4.7_

- [ ] 32. Wisp, the front-desk ghost (Kiro Web)

  - Task 32 comes after task 31 and adds no assets: Wisp reuses the bedsheet body, an outfit tint, the candle flame, and the parchment and letter styles

  - [ ] 32.1 Wisp in the Lobby
    - Add `game/wisp.ts` (pure: her Tile, her look, her Interactive_Object, and the "visited" store) and draw her in `world-scene.ts` as a fixed Avatar with the gold name plate, the candle flame, and the speech bubble until the first talk
    - Write tests for the placement on the office Map, the look, and the store
    - _Requirements: 63.1, 63.2, 23.2_

  - [ ] 32.2 Wisp's dialogue
    - Add `ui/wisp-dialogue.ts` (pure: greetings, the tour pages, candy tips, the 12 jokes) and `ui/WispPanel.tsx` (the panel, opened by `interact:open` for Wisp); mount it in `GameCanvas.tsx` with the People_Panel and the tutorial
    - Write tests for the dialogue rules and the panel markup
    - _Requirements: 63.3, 63.4, 60.4, 58.11_

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP
- Each task references specific requirements for traceability
- Task 22 (deployment) is numbered out of order so tasks 14–21 keep their numbers; run it after checkpoint 13
- Task 23 (the Hollowmere Office rework) is numbered out of order so tasks 7–22 keep their numbers; run it right after checkpoint 6 and before task 7
- Completed tasks 1–6 keep their original text, which describes the first (manor) version of the art and map; task 23 replaces that output, and the requirements, design, and steering files describe the office
- Task 23 has no optional sub-tasks: its tests replace manor tests that already exist and must keep passing
- Task 24 (visual polish) runs right after checkpoint 23.10 and before task 7; it has no optional sub-tasks. It removes the window tiles that completed tasks 23.3 and 23.5 produced (their text is left unchanged), redraws floors and furniture to the refreshed `art-direction.md` rules, adds the camera zoom, and re-lays out the office map
- All 54 correctness properties from the design have their own property-test sub-task, placed next to the code they check
- Property tests use fast-check with at least 100 runs and are tagged `Feature: hollowmere, Property N: ...`
- Unit and integration tests cover UI, media plumbing, and cross-process behavior that property tests do not
- Run tests with `vitest --run`; start dev servers manually in a terminal
- Task 26 (Phase-1 features) comes after the existing tasks and keeps the existing task numbers unchanged. Its sub-tasks are grouped by feature in dependency order: foundations (26.1–26.14), roles and administration (26.15–26.27), desks (26.28–26.45), quick interactions (26.46–26.58), workplace chat (26.59–26.71), screen sharing (26.72–26.78), file uploads (26.79–26.83), and the closing docs and end-to-end checkpoint (26.84–26.85). A checkpoint follows each cluster
- Every property test in task 26 (Properties 55–75) is required, not optional, because the P0 build ended without its optional property tests. Only the file upload storage, route, and UI tasks (26.81, 26.82, 26.83) are marked `*`; the pure attachment validator (26.79) and its Property 74 test (26.80) stay required
- Task 26 sub-tasks that edit the same hot files run one after another, in the order of their wave in the dependency graph: `server/src/space-world.ts` and `space-room.ts` (26.15, 26.18, 26.22, 26.39, 26.40, 26.41, 26.53, 26.66, 26.67, 26.74), `shared/src/protocol.ts` (26.10 only; later tasks import from it), `client/src/bus.ts` (26.24, 26.43, 26.54, 26.69), `client/src/GameCanvas.tsx` (26.25, 26.43, 26.56), `client/src/styles.css` (26.25, 26.26, 26.43, 26.56, 26.70, 26.76, 26.77, 26.83), `scripts/src/generators/office-map.ts` (26.38 only), `scripts/src/generators/tiles.ts` (not changed by task 26), `client/src/game/world-scene.ts` (26.42, 26.43, 26.55, 26.57), `server/src/api-routes.ts` (26.21, 26.23, 26.68, 26.82), and `media-service.ts` (26.17, 26.74)
- Property tests that check the same source module live in separate test files (for example `permissions.monotonic.test.ts` and `permissions.roles.test.ts`), so they can run in the same wave. The one-line `export * from` additions to `shared/src/index.ts` are append-only
- Task 26.1 generates the migration with `prisma migrate diff` between two schema files, because there is no database in development, and then edits the SQL by hand for the `inviteCode` backfill and the `general` channel
- Tasks 31 (Onboarding and floating joystick) and 32 (Wisp) come after task 30 and add no assets; do not run `npm run assets` for them
- Task 30 (Kiroween extras) is numbered after task 29 and adds no assets; do not run `npm run assets` for it
- Task 29 (Phone comfort) is numbered after task 28 and adds no assets; do not run `npm run assets` for it
- Task 28 (Kiroween mini-games) is numbered after task 27 and adds no assets; do not run `npm run assets` for it
- Task 27 (Kiroween polish) is numbered after task 26 and adds no assets; do not run `npm run assets` for it
- Several decisions in task 26 are marked in the design for the user to confirm: invite-link joiners stay Guests, a replaced Invite_Code blocks existing members too, the Library reading desk is not claimable, and an Admin may rename the Space and replace the Invite_Code

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "1.3"] },
    { "id": 2, "tasks": ["2.1", "3.1", "4.7", "5.1"] },
    { "id": 3, "tasks": ["2.2", "3.2", "3.3", "3.4", "4.1", "4.8", "4.9"] },
    { "id": 4, "tasks": ["2.3", "3.5", "4.2", "4.3", "4.4", "4.5", "4.6", "4.10", "5.2"] },
    { "id": 5, "tasks": ["2.4", "2.5", "3.6", "5.3", "5.4", "5.5"] },
    { "id": 6, "tasks": ["5.6"] },
    { "id": 7, "tasks": ["6"] },
    { "id": 8, "tasks": ["23.1", "23.2"] },
    { "id": 9, "tasks": ["23.3", "23.6"] },
    { "id": 10, "tasks": ["23.4"] },
    { "id": 11, "tasks": ["23.5", "23.7"] },
    { "id": 12, "tasks": ["23.8", "23.9"] },
    { "id": 13, "tasks": ["23.10"] },
    { "id": 14, "tasks": ["24.1", "24.2"] },
    { "id": 15, "tasks": ["24.3"] },
    { "id": 16, "tasks": ["24.4"] },
    { "id": 17, "tasks": ["24.5"] },
    { "id": 18, "tasks": ["24.6"] },
    { "id": 19, "tasks": ["25.1"] },
    { "id": 20, "tasks": ["25.2"] },
    { "id": 21, "tasks": ["25.3"] },
    { "id": 22, "tasks": ["25.4"] },
    { "id": 23, "tasks": ["25.5"] },
    { "id": 24, "tasks": ["25.6"] },
    { "id": 25, "tasks": ["7.1", "7.2"] },
    { "id": 26, "tasks": ["7.3", "7.4"] },
    { "id": 27, "tasks": ["7.5", "7.6", "7.7", "7.8"] },
    { "id": 28, "tasks": ["7.9", "8.1"] },
    { "id": 29, "tasks": ["8.2", "8.7", "9.4"] },
    { "id": 30, "tasks": ["8.3", "8.4", "9.5"] },
    { "id": 31, "tasks": ["8.5", "8.6", "9.1"] },
    { "id": 32, "tasks": ["9.2", "9.3", "9.6"] },
    { "id": 33, "tasks": ["10"] },
    { "id": 34, "tasks": ["11.1", "11.2", "12.1", "12.4"] },
    { "id": 35, "tasks": ["11.3", "11.4", "11.5", "11.6", "12.2", "12.3", "12.5"] },
    { "id": 36, "tasks": ["11.7", "11.8", "11.9"] },
    { "id": 37, "tasks": ["11.10", "12.6"] },
    { "id": 38, "tasks": ["12.7", "12.8"] },
    { "id": 39, "tasks": ["12.9"] },
    { "id": 40, "tasks": ["12.10", "12.11"] },
    { "id": 41, "tasks": ["12.12"] },
    { "id": 42, "tasks": ["13"] },
    { "id": 43, "tasks": ["22.1", "22.2"] },
    { "id": 44, "tasks": ["22.3"] },
    { "id": 45, "tasks": ["14.1", "14.2"] },
    { "id": 46, "tasks": ["14.3", "14.4", "14.5", "14.6", "15.1"] },
    { "id": 47, "tasks": ["14.7", "14.8", "15.2", "15.3", "15.9"] },
    { "id": 48, "tasks": ["14.9", "14.10", "14.11", "14.12", "15.4", "15.5"] },
    { "id": 49, "tasks": ["15.6", "15.7", "15.8"] },
    { "id": 50, "tasks": ["16"] },
    { "id": 51, "tasks": ["17.1", "18.1"] },
    { "id": 52, "tasks": ["17.2", "18.2", "18.3", "18.4"] },
    { "id": 53, "tasks": ["17.3", "18.5", "18.6"] },
    { "id": 54, "tasks": ["17.4", "18.7", "18.8"] },
    { "id": 55, "tasks": ["17.5", "18.9", "18.10", "18.11", "18.12", "18.13"] },
    { "id": 56, "tasks": ["19"] },
    { "id": 57, "tasks": ["20.1", "20.2", "20.9"] },
    { "id": 58, "tasks": ["20.3", "20.4", "20.5", "20.6", "20.8"] },
    { "id": 59, "tasks": ["20.10"] },
    { "id": 60, "tasks": ["20.7"] },
    { "id": 61, "tasks": ["21"] },
    { "id": 62, "tasks": ["26.1", "26.3", "26.8", "26.10", "26.11", "26.12"] },
    { "id": 63, "tasks": ["26.2", "26.4", "26.5", "26.6", "26.7", "26.9", "26.13"] },
    { "id": 64, "tasks": ["26.14"] },
    { "id": 65, "tasks": ["26.15"] },
    { "id": 66, "tasks": ["26.16", "26.17", "26.19"] },
    { "id": 67, "tasks": ["26.18", "26.20", "26.21"] },
    { "id": 68, "tasks": ["26.22", "26.23"] },
    { "id": 69, "tasks": ["26.24"] },
    { "id": 70, "tasks": ["26.25"] },
    { "id": 71, "tasks": ["26.26"] },
    { "id": 72, "tasks": ["26.27"] },
    { "id": 73, "tasks": ["26.28", "26.34"] },
    { "id": 74, "tasks": ["26.29", "26.30", "26.35", "26.36"] },
    { "id": 75, "tasks": ["26.31", "26.32", "26.33", "26.37", "26.38"] },
    { "id": 76, "tasks": ["26.39"] },
    { "id": 77, "tasks": ["26.40"] },
    { "id": 78, "tasks": ["26.41"] },
    { "id": 79, "tasks": ["26.42"] },
    { "id": 80, "tasks": ["26.43"] },
    { "id": 81, "tasks": ["26.44"] },
    { "id": 82, "tasks": ["26.45"] },
    { "id": 83, "tasks": ["26.46", "26.48", "26.51"] },
    { "id": 84, "tasks": ["26.47", "26.49", "26.50", "26.52"] },
    { "id": 85, "tasks": ["26.53"] },
    { "id": 86, "tasks": ["26.54"] },
    { "id": 87, "tasks": ["26.55"] },
    { "id": 88, "tasks": ["26.56"] },
    { "id": 89, "tasks": ["26.57"] },
    { "id": 90, "tasks": ["26.58"] },
    { "id": 91, "tasks": ["26.59", "26.61", "26.63", "26.65"] },
    { "id": 92, "tasks": ["26.60", "26.62", "26.64", "26.66"] },
    { "id": 93, "tasks": ["26.67"] },
    { "id": 94, "tasks": ["26.68"] },
    { "id": 95, "tasks": ["26.69"] },
    { "id": 96, "tasks": ["26.70"] },
    { "id": 97, "tasks": ["26.71"] },
    { "id": 98, "tasks": ["26.72", "26.74"] },
    { "id": 99, "tasks": ["26.73", "26.75"] },
    { "id": 100, "tasks": ["26.76"] },
    { "id": 101, "tasks": ["26.77"] },
    { "id": 102, "tasks": ["26.78"] },
    { "id": 103, "tasks": ["26.79", "26.81"] },
    { "id": 104, "tasks": ["26.80", "26.82"] },
    { "id": 105, "tasks": ["26.83"] },
    { "id": 106, "tasks": ["26.84"] },
    { "id": 107, "tasks": ["26.85"] },
    { "id": 108, "tasks": ["27.1"] },
    { "id": 109, "tasks": ["27.2"] },
    { "id": 110, "tasks": ["27.3"] },
    { "id": 111, "tasks": ["27.7"] },
    { "id": 112, "tasks": ["27.6"] },
    { "id": 113, "tasks": ["27.5"] },
    { "id": 114, "tasks": ["27.4"] },
    { "id": 115, "tasks": ["27.8"] },
    { "id": 116, "tasks": ["27.9"] },
    { "id": 117, "tasks": ["27.10"] },
    { "id": 118, "tasks": ["27.11"] },
    { "id": 119, "tasks": ["28.1"] },
    { "id": 120, "tasks": ["28.2"] },
    { "id": 121, "tasks": ["28.3"] },
    { "id": 122, "tasks": ["29.1"] },
    { "id": 123, "tasks": ["29.2"] },
    { "id": 124, "tasks": ["29.3"] },
    { "id": 125, "tasks": ["29.4"] },
    { "id": 126, "tasks": ["29.5"] },
    { "id": 127, "tasks": ["29.6"] },
    { "id": 128, "tasks": ["29.7"] },
    { "id": 129, "tasks": ["29.8"] },
    { "id": 130, "tasks": ["29.9"] },
    { "id": 131, "tasks": ["29.10"] },
    { "id": 132, "tasks": ["29.11"] },
    { "id": 133, "tasks": ["30.1"] },
    { "id": 134, "tasks": ["30.2"] },
    { "id": 135, "tasks": ["30.3"] },
    { "id": 136, "tasks": ["30.4"] },
    { "id": 137, "tasks": ["31.1"] },
    { "id": 138, "tasks": ["31.2"] },
    { "id": 139, "tasks": ["31.3"] },
    { "id": 140, "tasks": ["31.4"] },
    { "id": 141, "tasks": ["32.1"] },
    { "id": 142, "tasks": ["32.2"] }
  ]
}
```
  