# Hollowmere Art Direction

Hollowmere looks like a bright, modern office that has been decorated, and lightly haunted, for Halloween. It is drawn as crisp, saturated pixel art with a lot of depth: warm wood and brick-bond floors, calm carpet zones, light walls with visible front faces that carry framed pictures, posters, clocks, and Halloween banners, furniture with shading and drop shadows, and Halloween décor layered on top. Outside, the Pumpkin Patch courtyard holds a small graveyard and autumn trees. Every image in the game is produced by the Asset_Generator scripts in `scripts/` and uses only the colors in the Hollowmere_Palette below. No third-party sprite packs, tilesets, icon libraries, or web fonts are used. Style references (such as screenshots of other gathering apps) guide the look only; no art is copied or traced from them.

## The 32×32 Top-Down Three-Quarter View Rule

Every Tile image and every character animation frame is exactly 32×32 pixels and is drawn in a top-down three-quarter view. The camera looks down at roughly 45°, so floors show their top face, walls show their top edge plus their front face, and furniture shows its top surface plus its front face. Characters show the top of the head and the front, back, or side of the body depending on facing. Light falls from the upper left. Layered character parts (outfit, headwear, accessory) share the Body_Type frame origin so they line up pixel for pixel. The asset check script (`npm run assets:check`) fails on any Tile or character frame that is not 32×32.

## Depth Rules

These rules give the world its depth. The Asset_Generator and the office map generator both follow them.

- **Walls are 2 Tiles tall.** A wall that has walkable floor directly below it is drawn as a wall-top Tile (the thin top edge, `wall-top` with a `wall-shade` lip) directly above a wall-front-face Tile (the visible face, `wall-face` shading down to `wall-shade`, with a `wall-trim` baseboard on the bottom 3 pixels). Both Tiles are Collision_Tiles. A wall seen edge-on (a 1-Tile-wide vertical wall between rooms) uses a dedicated vertical wall-side Tile (`wall-face` shaded as a narrow front strip), never a repeated wall-top Tile, so vertical walls do not band. Keep one wall material across a continuous wall run so the material never changes abruptly, and draw no stray wall stub above a side doorway.
- **No windows; walls carry décor instead.** Do not draw window Tiles. A wall front face may carry a flat Wall_Decor_Tile: a framed picture, a poster, a clock, or a Halloween banner, drawn with a 1-pixel `void-black` outline, bright palette fills, and a single highlight, reading clearly at 1× zoom.
- **Multi-tile furniture.** Objects bigger than one Tile are drawn as several 32×32 Tiles that form one object, named `{object}-{part}` (for example `desk-left`, `desk-right`, `sofa-left`, `sofa-mid`, `sofa-right`, `vending-machine-top`, `vending-machine-bottom`, `ping-pong-table-tl`). Parts placed in adjacent cells join without a seam.
- **Shading ramp.** Every material uses a ramp of 3 to 4 shades from one family: a dark shade for the side away from the light and outlines, a base shade, a light shade, and an optional highlight on the top-left edges. Do not mix families inside one material ramp, except `void-black` for outlines.
- **Front faces.** Every piece of furniture shows its top surface and its front face. The front face is one ramp step darker than the top surface.
- **Drop shadows.** Every furniture and décor object casts a soft drop shadow on the floor below and to the right of the object (light comes from the upper left). The shadow is `void-black` at alpha 64 to 96 (25% to 38%), drawn on the object's own Tiles, with a hard pixel edge. For multi-tile objects the shadow is drawn on the bottom-row and right-column parts.
- **Character shadows.** Every Body_Type frame has a small oval `void-black` shadow at alpha 64 to 96 under the feet, inside the 32×32 frame, so Avatars sit on the floor like the furniture does.
- **Layering.** Floors go on the floor layer, walls on the walls/collisions layer, furniture and décor on the objects layer, and anything an Avatar walks behind (tall plant tops, string lights on the top of a wall, tree crowns) on the above-avatar layer.

## The Hollowmere Office Look

- **Floors recede so furniture pops.** Floors are low-contrast, with large calm patterns and at most 2–3 close shades, so furniture reads on top of them: warm wood planks with subtle seams (`lightwood` family), a tan/beige brick-bond corridor floor, flat grey or navy carpet tile with very subtle texture under desk zones (`carpet` and `wall`/`slate` greys), a soft checker or tile in the Break Room (`bone-white` and `wall-shade`), and muted accent carpets in purples, oranges, and teals for rugs. No busy herringbone, diamond lattice, or high-contrast dither, and no random speckle or knots. Floors must tile seamlessly with no visible 32-px grid, and grass in the Pumpkin Patch varies so it does not look repetitive.
- **Zones are defined by rugs and floor changes.** Desk pods sit on a carpet patch, lounge sets on a rug, meeting rooms on their own floor, with wide clear walkways separating zones.
- **Walls**: light lavender-grey walls (`wall` family) with a visible front face, a baseboard, and flat wall décor (framed picture, poster, clock, Halloween banner). No windows.
- **Furniture**: desks with a clean white or light-grey top and a darker front edge; each workstation shows a dark monitor with a colorful screen (code, a dashboard, or a design) on a stand, a keyboard, a mouse, sometimes a second monitor, a PC tower or laptop, and a varied personal item (a plant, mug, or lamp), with an office chair drawn on the Tile below facing the desk. Desks come in rows or pods of 2–4, back to back or in a line, with chairs aligned. Office chairs (`slate` and `charcoal`), sofas and armchairs (`fabric` family), coffee tables (`oak-brown` top, darker front edge), kitchen counters with a fridge (`chrome` and `bone-white`) and a coffee machine (`charcoal` and `chrome`), a meeting table (`oak-brown` top), bean bags (`pumpkin` and `fabric`), potted plants and monsteras (`foliage` family in `oak-brown` or `stone-grey` pots), water coolers (`glass` and `chrome`), vending machines (`wax-red` or `water-blue` bodies with `chrome` trim), a ping-pong table (`carpet` teal top with a `bone-white` line and net, drawn with clear contrast against the floor), bookshelves against walls (`oak-brown` with colorful book spines), and a whiteboard drawn as a multi-tile object so it reads large (`bone-white` board with a `chrome` frame; the Chalkboard object is drawn this way).
- **Arrangement is symmetric and grid-aligned, never scattered.** Lounge sets have a sofa facing a coffee table with armchairs at its sides, on a rug. Meeting rooms have a long table with chairs evenly spaced on all sides. Kitchens have counters along the wall with a fridge, coffee machine, and water cooler. Bookshelves and cabinets stand against walls; plants go in corners and beside doors. Rooms feel full but organized, with no large empty half. Halloween décor is a sprinkle: jack-o'-lanterns at doors, cobwebs in corners, string lights on walls, a few candles.
- **Halloween décor**: jack-o'-lanterns (`pumpkin` ramp with a `flame-yellow` and `candle-amber` glowing face), cobwebs in room corners (`lilac-ash` and `bone-white` at partial alpha), orange and purple string lights along wall tops (`candle-amber` and `heather-purple` bulbs on a `charcoal` wire), candles, cauldron coffee pots (`charcoal` with `lichen-green` brew), ghost plush (`bone-white` with `void-black` eyes), tombstones (`stone-grey` ramp) in the courtyard graveyard, and autumn trees (`autumn` family crowns on `dark-wood` trunks).
- **Mood**: bright and cheerful first, spooky second. Indoor Areas are lit by ceiling lights; the Pumpkin Patch is lit by moonlight. Darkness, fog, and flicker are kept for the meanings in `product.md`.

## Hollowmere_Palette

The Hollowmere_Palette is the fixed list of 64 exact RGB values below. It is the single source of truth for asset colors; `shared/src/palette.ts` mirrors this table, and the asset check script rejects any non-transparent pixel whose RGB value is not listed here.

Palette rules:

- Fully transparent pixels are exempt.
- Semi-transparent pixels use an RGB value from this table; only the alpha channel varies.
- Colors produced at runtime by lighting, blending, or Lights_On_Mode are not assets and are exempt.
- Tints offered in the Avatar_Customizer are drawn from this table.

The table format is fixed so scripts can parse it: one row per color, `id` in kebab-case, `hex` as `#rrggbb` in lowercase, and `family` as one lowercase word.

| id | hex | family | typical use |
|---|---|---|---|
| void-black | #0b0a14 | base | outlines, drop shadows (with alpha), body text ink |
| midnight-deep | #161c3a | base | night sky in windows, deepest shadow |
| midnight-blue | #263463 | base | night tone, Do Not Disturb status dot |
| dusk-blue | #3a5591 | base | evening sky, window glass shadow |
| bruised-purple-deep | #33204d | base | purple carpet shadow, drapes |
| bruised-purple | #5e3a80 | base | purple carpet, Busy status dot |
| heather-purple | #8a5aa8 | base | purple carpet highlight, purple string-light bulbs |
| lilac-ash | #b89ccc | base | cobwebs, dust, fabric highlight |
| swamp-deep | #17362a | nature | deep grass shadow, pond |
| swamp-green | #2f5a3a | nature | courtyard grass |
| moss-green | #5a9a3e | nature | grass highlight, zombie skin, Available status dot |
| lichen-green | #92c255 | nature | green glow Aura, cauldron brew |
| rot-wood-dark | #3b2618 | wood | wood outlines, coffin interior |
| dark-wood | #5e3b26 | wood | panel borders, desk legs, tree trunks |
| oak-brown | #8a5a34 | wood | desk tops, bookshelves, plant pots |
| iron-dark | #34383f | iron | iron fence, corner ornament shadow |
| iron-grey | #5f6670 | iron | corner ornaments, hinges, fence highlight |
| stone-grey | #9a9c9e | iron | tombstones, stone pots, skeleton shading |
| parchment-shadow | #c9b282 | highlight | panel content edges and creases |
| parchment | #ecdcb0 | highlight | panel content areas, letters |
| bone | #f0e6cc | highlight | bones, name tags, Away status dot, DND ring |
| bone-white | #fbf7ec | highlight | bedsheet ghost, ghost plush, whiteboards, brightest highlight |
| ember-red | #a8321c | candle | ember core, deep flame |
| candle-orange | #f28a1e | candle | candle flame, Active_Speaker glow, local Avatar highlight |
| candle-amber | #f8b545 | candle | flame body, jack-o'-lantern glow, orange string-light bulbs |
| flame-yellow | #ffe08a | candle | flame tip, brightest warm light, moon |
| spirit-teal | #1f7f86 | spirit | cold mist shadow, spirit outline |
| ghostly-cyan | #4fe0d6 | spirit | Interactive_Object glow, "Press X" hint, Ghost_Path |
| ghost-glow | #a8f0ea | spirit | wisps, ghost glow highlight |
| blood-red | #6e1a1e | accent | vampire cloak lining, wax seal shadow |
| wax-red | #c0303a | accent | wax-seal button and letter seal, red vending machine |
| gilt-gold | #d0a640 | accent | gilded Portrait_Bar frames, candlesticks |
| birch-dark | #a8744a | lightwood | plank gaps, floor shadow side |
| birch | #c99760 | lightwood | wood floor base |
| birch-light | #ddb47a | lightwood | wood floor light planks, herringbone |
| birch-pale | #efd09c | lightwood | wood floor highlight |
| wall-trim | #7d7896 | wall | baseboards, window frames, wall outline |
| wall-shade | #b4aec8 | wall | lower wall face, wall-top lip, checker tile |
| wall-face | #d9d5e6 | wall | wall front face |
| wall-top | #f1eff7 | wall | wall top edge, lit highlight |
| teal-carpet-deep | #1a4a55 | carpet | teal carpet shadow and pattern |
| teal-carpet | #256f7a | carpet | teal carpet, ping-pong table top |
| teal-carpet-light | #3a8f8c | carpet | teal carpet highlight |
| pumpkin-deep | #a8400f | pumpkin | pumpkin shadow, orange carpet pattern |
| pumpkin | #e2621b | pumpkin | pumpkins, jack-o'-lanterns, orange carpet, bean bags |
| pumpkin-light | #f78c3c | pumpkin | pumpkin highlight |
| leaf-deep | #1c5230 | foliage | plant shadow, monstera underside |
| leaf | #2c8043 | foliage | plant leaves |
| leaf-light | #52b552 | foliage | leaf highlight |
| leaf-bright | #9bdc66 | foliage | leaf tips, pumpkin stems |
| autumn-rust | #873719 | autumn | autumn tree shadow, fallen leaves |
| autumn-red | #c4472a | autumn | autumn tree crown |
| autumn-gold | #e9a137 | autumn | autumn tree highlight |
| charcoal | #262a33 | metal | monitors, chair bases, cauldron, string-light wire |
| slate | #444a5a | metal | chair seats, monitor bezels, machine sides |
| steel | #7b8396 | metal | metal legs, water cooler base |
| chrome | #c6ccd8 | metal | metal highlights, whiteboard frame, vending trim |
| plum-deep | #4b1e52 | fabric | sofa shadow |
| plum | #7b2f83 | fabric | sofas, bean bags |
| magenta | #b44aab | fabric | cushions, fabric highlight |
| candy-pink | #ee8fd2 | fabric | candy, cushion highlight, sticky notes |
| water-blue | #4a8fd8 | glass | monitor screens, water cooler bottle, blue vending machine |
| sky-blue | #8ec5f2 | glass | window panes, screen highlight |
| glass-light | #d2ebfb | glass | window glare, bottle highlight |

## Color Meaning Rules

Two accent families carry UI meaning, so they are reserved in UI indicators and overlays:

- Candle orange (`candle-orange`, `candle-amber`, `flame-yellow`, `ember-red`) means a human or active state: the Active_Speaker candle flame, the Active_Speaker frame glow in the Portrait_Bar, and the local Avatar highlight. Environment light sources such as candles, lanterns, jack-o'-lanterns, and string lights may also use these colors.
- Ghostly cyan (`ghostly-cyan`, `ghost-glow`, `spirit-teal`) means a system or interactive state: the Interactive_Object glow, the Interaction_System highlight and "Press X" hint, and the Ghost_Path. Avatar art and Aura effects such as ghost bodies and cold mist may also use these colors.
- The office décor families (`pumpkin`, `carpet`, `glass`, `fabric`, and the rest of the new families) are for world art only and are never used for UI indicators or overlays, so a pumpkin or a teal carpet is never mistaken for a meaning.

Status dots use one color each: `moss-green` for Available, `bruised-purple` for Busy, `bone` for Away, and `midnight-blue` with a `bone` outline ring for Do Not Disturb.

## Haunted UI Chrome (Modern Refresh)

The UI chrome keeps its haunted materials but is cleaner and brighter, to match the office:

- Panels have a bright `parchment` content area with a flat fill (a light grain of `parchment-shadow` only at the edges), a thin `dark-wood` border on all four sides with an `oak-brown` top-left highlight line, and a small `iron-grey` corner ornament on each corner with a `stone-grey` highlight. Corners are simple shapes (a rivet or a small bracket), not heavy scrollwork.
- Each screen or panel has at most one primary button, drawn as a `wax-red` wax seal with a `blood-red` shadow and a `bone-white` highlight; a disabled seal is a desaturated version built from palette greys (`iron-grey`, `stone-grey`). Notifications appear as wax-sealed letters on `parchment`.
- Icons are bold and flat: a 1-pixel `void-black` outline, bright fills from the palette, and one highlight shade, readable at 32×32 and at half size.
- Headings use a bundled gothic display font and body text uses a bundled serif or sans-serif font at 14 px or larger. Body text is `void-black` on `parchment` (well above the 4.5:1 WCAG contrast minimum), and every text/background pair, including under Lights_On_Mode, must meet 4.5:1 for body text and 3:1 for headings 24 px or larger.

## Micro Detail

Keep micro-level pixel detail clean and readable, not noisy:

- Each object has a clean, readable silhouette and a consistent 1-pixel dark outline (`void-black` or the darkest shade of its own family).
- Put 1-pixel highlights on top-left edges only, where the upper-left light hits.
- Use at most 3–4 shades per material, all from one family.
- No single-pixel noise, random speckle, dither fields, stray knots, or muddy small shapes. Use hard edges.
- Every object must stay recognizable at 1× zoom.

## Camera Zoom

The world renders zoomed in around the local Avatar at an integer, pixel-perfect zoom with nearest-neighbor scaling: 2× on desktop, chosen so that about 20–30 Tiles are visible across a 1280-pixel viewport width (at 32-px Tiles, 2× shows 20 Tiles wide). The camera centering and clamping rules still apply in zoomed world space, so the Avatar stays centered except where the viewport would show past a Map edge, where the camera clamps to the edge.

## Style Notes

Use hard pixel edges with no anti-aliasing against transparency. Outline characters and objects in `void-black` or the darkest color of their own family. Keep a shading ramp of 3 to 4 colors per material from the same family. Effects such as fog, mist, glows, cobwebs, and drop shadows are built from palette colors with varying alpha.

## P1 Additions: New Art and Color Rules

The P1 additions (Requirements 35–56) add a few small assets. They use the same palette, the same generator, and the Micro Detail rules above.

- **Small glyph icons are 16×16.** Reaction icons (`icons/reactions/heart`, `thumbs-up`, `laugh`, `clap`, `party`, `ghost`) and the glyphs `wave`, `ring`, `knock`, `reaction-add`, `thread`, `hash`, `paperclip`, `members`, and `desk` are exactly 16×16 pixels. They float over Avatars at 1× (32 screen pixels at the 2× zoom) and show at 2× in panels, always with nearest-neighbor scaling. Each has a 1-pixel `void-black` outline, at most 4 shades per material, and a 1-pixel highlight on the top-left edges only. The existing 32×32 icons keep their size.
- **Reaction and glyph colors come from the base, nature, highlight, accent, wood, and iron families only.** Suggested fills: heart in `wax-red` with `blood-red` shade and a `bone-white` highlight; thumbs-up in `parchment` with `parchment-shadow` shade on a `dark-wood` cuff; laugh as a `gilt-gold` face with `void-black` features; clap as `bone` hands with `gilt-gold` sparks; party as `gilt-gold`, `heather-purple`, and `leaf-bright` confetti on a `bone-white` popper; ghost as `bone-white` with `stone-grey` shade and `void-black` eyes.
- **No reserved meaning colors in the new indicators.** Reaction icons, the wave icon, the knock indicator, the Name_Plate, and the screen-share indicator never use candle orange (`candle-orange`, `candle-amber`, `flame-yellow`, `ember-red`) or ghostly cyan (`ghostly-cyan`, `ghost-glow`, `spirit-teal`), and never use the office décor families (`pumpkin`, `carpet`, `glass`, `fabric`, and the like). The screen-share indicator is a `wax-red` dot on a `bone` ring. A Screen_Share frame uses the plain gilded frame and never the Active_Speaker glow.
- **Name_Plate.** `ui/name-plate.png` is a 24×12 three-slice texture (6-pixel caps, 12-pixel stretchable center): `dark-wood` border, an `oak-brown` top-left highlight line, a `parchment` face, and `iron-grey` rivets in the caps. The World_Renderer draws it above a claimed desk, at most 64 world pixels wide, with the owner's name in the bundled body font at 8 world pixels in `void-black` (contrast of at least 4.5:1 on `parchment`).
- **Knock indicator.** `effects/knock.png` holds three 32×32 frames side by side: two `gilt-gold` knuckle rings growing outward on a `parchment` flash, with `void-black` outlines. Lights_On_Mode shows frame 1 only.
- **New sounds.** `sounds/knock.wav` (three short wooden knocks) and `sounds/ring.wav` (two soft bell tones) are synthesized by the Asset_Generator with a peak of at most 40% of full scale, and Lights_On_Mode fades them in over at least 500 ms like every other sound.
