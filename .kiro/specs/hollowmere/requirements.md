# Requirements Document

## Introduction

Hollowmere is a browser-based, multiplayer, 2D top-down pixel-art gathering world built for Kiroween 2026 (Costume Contest category). Visitors appear as ghosts, ghouls, and other Halloween-costumed characters inside the Hollowmere Office, a bright modern office decorated for Halloween, with an outdoor Pumpkin Patch courtyard that holds a small graveyard. The world is drawn as colorful, saturated top-down three-quarter pixel art with depth: 2-Tile-tall walls, multi-tile furniture, shading ramps, and drop shadows. Walking near another visitor opens audio and video automatically, and the connection fades out when visitors walk apart. Every spooky element in the world has a UI job: fog shows voice reach, a candle flame shows who is speaking, a faint glow shows what is interactive, and a darkened, fog-blurred map shows that the user is inside a private room.

This document covers the **P0 demo core** (Requirements 1–34) and the **P1 additions** (Requirements 35–56): server-side roles and moderation, a Members panel, Space settings with invite rotation, claimable desks, quick interactions (Wave, Knock, Ring, World reactions), workplace chat (Topic_Channels, Chat reactions, Threads, message deletion, optional file attachments), and screen sharing. The demo target is that a judge opens an invite link, picks a ghost, and is talking to someone within 60 seconds. All visual and audio assets are created in-repo by generation scripts. No third-party sprite packs, tilesets, or icon libraries are used.

Suggested stack (context for design, not a requirement): TypeScript, React UI with Phaser 3 world rendering, Vite; Node.js with a Colyseus authoritative server at 15–20 Hz; LiveKit for WebRTC media; Yjs or tldraw for the whiteboard; PostgreSQL via Prisma; maps as Tiled-compatible JSON. Suggested repo layout: `client/`, `server/`, `shared/`, `assets/`, `scripts/`, with steering files `product.md`, `art-direction.md`, `tech.md`, `structure.md`.

**Out of scope (future specs):**
- P1 (still out of scope): voice fog ring, minimap, locked rooms, meetings, stage/spotlight areas, map editor, the Crypt as a second map via portal, guest name-only access as a distinct auth mode, magic link and Google authentication. Emotes (as Reactions) and knocking are no longer out of scope; they are specified in Requirements 44–47 and 49.
- Also out of scope for the P1 additions: transferring Space ownership, virus scanning of Attachments, end-to-end encryption, per-Space settings other than the Space name and the Invite_Code, and persistence of read positions across sessions.
- P2: all remaining P2 items from the brief.
- Non-goals: native mobile apps, billing, enterprise SSO, 3D rendering.

## Glossary

- **Hollowmere_Client**: The browser application that renders the World and the UI, captures input, and plays media.
- **World_Server**: The authoritative real-time server that owns the Presence of every User in a Space and broadcasts state updates.
- **Space_Service**: The server component that creates Spaces, issues Invite_Links, replaces Invite_Codes, renames Spaces, and stores Space_Member roles and banned flags.
- **Session_Service**: The server component that issues and validates Temporary_Sessions.
- **Media_Service**: The server component that grants and revokes audio/video subscriptions between Users based on Proximity and Private_Area membership.
- **World_Renderer**: The part of the Hollowmere_Client that draws the Map layers, Avatars, and Atmosphere effects.
- **Movement_Controller**: The part of the Hollowmere_Client that converts keyboard and click input into movement requests.
- **Pathfinder**: The component that computes a walkable route between two Tiles that avoids Collision_Tiles.
- **Avatar_Customizer**: The "Summoning" screen where a User builds an Avatar_Config from layered sprite parts.
- **Seance_Mirror**: The device check screen that previews the camera, shows microphone level, tests speakers, and sets initial camera and microphone state.
- **Portrait_Bar**: The row of gilded picture-frame video tiles shown at the top of the screen during Proximity_Calls and Private_Area calls. It holds one camera frame per connected User and one Screen_Share frame per active Screen_Share.
- **Chat_Service**: The server component that routes Chat_Messages to recipients by Channel.
- **Chat_Panel**: The UI panel that shows Chat_Messages in Nearby, Everyone, and Direct_Message tabs.
- **People_Panel**: The UI panel that lists every connected User in the Space with Status, current Area, and the Locate, Follow, Message, Wave, Ring, Knock, and Visit desk actions (Requirements 22, 43, 44, 45, 46).
- **Interaction_System**: The part of the Hollowmere_Client that detects nearby Interactive_Objects, highlights them, and opens their panels.
- **Link_Panel**: The in-app panel that displays the web page configured on a Cursed_Bookshelf.
- **Whiteboard**: The real-time collaborative drawing surface opened from a Chalkboard object.
- **Map_Loader**: The component that parses Map_Files into Map objects.
- **Map_Printer**: The component that formats Map objects back into Map_Files.
- **Asset_Generator**: The in-repo script set that produces every sprite, tile, icon, font-adjacent ornament, and synthesized sound used by Hollowmere.
- **Audio_Engine**: The Web Audio component that synthesizes and plays ambient sounds and UI sounds.
- **Lights_On_Mode**: The accessibility mode that reduces darkness, fog, flicker, screen shake, and sudden effects.
- **Repository**: The Hollowmere source code repository, including the `.kiro` directory.
- **README**: The README.md file at the root of the Repository.
- **Hollowmere_Palette**: The fixed list of at most 64 exact RGB values defined in the art-direction.md steering file, from which every asset color is taken.
- **Speech_Detection_Threshold**: The microphone audio level of -45 dBFS used to detect speech.
- **User**: A person connected to Hollowmere, identified by a User id.
- **Space**: A named virtual world instance created from a Template, with its own Map, members, and chat history.
- **Template**: A predefined Space layout. P0 provides one Template: Hollowmere Office.
- **Space_Member**: The relation of a User to a Space, holding a Role and a banned flag.
- **Role**: One of Owner, Admin, Member, or Guest, ranked Owner above Admin above Member above Guest (Requirement 35).
- **Invite_Link**: A URL of the form `/s/{Invite_Code}` that identifies a Space through its current Invite_Code and lets a visitor join the Space.
- **Invite_Code**: The 22-character URL-safe token in an Invite_Link. Each Space has exactly one current Invite_Code, which differs from every other Space's, and the Space Owner or an Admin can replace it (Requirement 40). A new Space's Invite_Code is generated independently of its Space id, and an existing Space's Invite_Code starts out equal to its Space id.
- **Temporary_Session**: A server-issued session, created without an email or password, that identifies a visitor who joined through an Invite_Link and grants the Guest Role.
- **Map**: A tile grid with layers: floor, walls/collisions, objects, above-avatar, and effects.
- **Map_File**: A Tiled-compatible JSON document describing a Map, its MapObjects, and its Areas.
- **Tile**: One 32×32 pixel cell of the Map grid.
- **Collision_Tile**: A Tile marked as not walkable on the walls/collisions layer.
- **Wall_Top_Tile**: A wall Tile that shows only the top edge of a wall, drawn directly above a Wall_Front_Face_Tile.
- **Wall_Front_Face_Tile**: A wall Tile that shows the visible front face of a wall, drawn directly above walkable floor.
- **Wall_Decor_Tile**: A wall Tile that draws a flat décor item (a framed picture, a poster, a clock, or a Halloween banner) on the front face of a wall, placed on the walls/collisions layer as a Collision_Tile.
- **Multi_Tile_Object**: A piece of furniture or décor drawn as two or more 32×32 Tiles, each named `{object}-{part}` in the tile index, that are placed in adjacent cells and together form one object.
- **Drop_Shadow**: A semi-transparent shape in one Hollowmere_Palette color, drawn on the floor below and to the right of a furniture or décor object, opposite the upper-left light source.
- **Ceiling_Lit_Area**: An indoor Area of the Hollowmere Office that the World_Renderer treats as lit by ceiling lights for the brightness rules in Requirement 30.
- **Area**: A named rectangle of Tiles on a Map with a type of private, spawn, or public. A public Area is a plain named Area, such as the Lobby or the Break Room, with no special media or spawn rules.
- **Private_Area**: An Area of type private, such as the Séance Conference Room, The Library, the Focus Room, or the Crypt Server Room.
- **Spawn_Area**: An Area of type spawn where Avatars appear on arrival.
- **Avatar**: The on-screen character that represents a User in the World.
- **Avatar_Config**: The set {body, outfit, head, accessory, tint, aura} that defines an Avatar's appearance.
- **Body_Type**: One of bedsheet ghost, skeleton, zombie, vampire, witch, plague doctor, cursed porcelain doll, headless gentleman.
- **Aura**: One of none, wisps, embers, cold mist, green glow, bats.
- **Presence**: The in-memory record {userId, mapId, x, y, direction, status, inPrivateAreaId} for a connected User.
- **Status**: One of Available, Busy (shown as "In a trance"), Away (shown as "Wandering the halls"), or Do Not Disturb (shown as "Sealed in a coffin").
- **Proximity_Radius**: The Tile distance within which two Users enter a Proximity_Call. Default 3.5 Tiles, measured between Avatar centers.
- **Disconnect_Radius**: The Tile distance beyond which a Proximity_Call closes. Default Proximity_Radius plus 1 Tile.
- **Proximity_Call**: An automatic audio/video connection between two Users who are within Proximity_Radius and outside any Private_Area.
- **Private_Area_Call**: A shared audio/video connection among all Users inside the same Private_Area.
- **Active_Speaker**: A User whose microphone audio level has stayed above the Speech_Detection_Threshold for at least 100 ms continuously.
- **Interactive_Object**: A MapObject of type bookshelf or chalkboard that a User can open by pressing X, such as a Cursed_Bookshelf or a Chalkboard. A Desk MapObject is not an Interactive_Object.
- **Cursed_Bookshelf**: An Interactive_Object configured with a URL that opens in the Link_Panel.
- **Chalkboard**: An Interactive_Object that opens a Whiteboard bound to that object.
- **Channel**: A chat destination: Nearby, Everyone, Direct_Message, or a Topic_Channel. The Everyone Channel is the default Topic_Channel named `general`.
- **Chat_Message**: A record {id, spaceId, channel, channelId, senderId, recipientId, parentId, body, createdAt, attachments}. `channelId` is set for Everyone and Topic_Channel messages, and `parentId` is set only for a Thread reply.
- **Ghost_Path**: A glowing trail drawn on the floor from the local Avatar to a located User's Avatar.
- **Atmosphere**: The effects layer: fog, dust, embers, bats, rain, candle flicker, and lighting.
- **Mid_Range_Laptop**: Reference hardware for performance targets: a 4-core CPU from 2020 or later with integrated graphics, running a current desktop Chrome, Edge, or Firefox at 1920×1080.
- **Permission**: A named action a Role may perform, such as `desk.claim` or `members.view`, defined in the permission table of Requirement 35.
- **Permission_Service**: The server-side component, built on the pure functions in `shared`, that decides whether a session's User may perform an action, using the User's current Space_Member record.
- **Members_Panel**: The UI panel, visible only to the Owner and Admins, that lists every Space_Member and offers role changes, kick, ban, unban, desk assignment, and Space settings (Requirement 36).
- **Moderation_Event**: A stored audit record {id, spaceId, actorId, targetId, kind, detail, createdAt} written for each moderation action (Requirement 41).
- **Kick**: An action that disconnects a User from the World at once while leaving the User's Space_Member record, Role, and banned flag unchanged (Requirement 38).
- **Ban**: An action that sets a Space_Member's banned flag and disconnects the User at once; Unban clears the flag (Requirement 39).
- **Desk**: A MapObject of type `desk` in the Open Office or the Focus Room with an id, a rectangle, and a Seat_Tile (Requirement 42).
- **Seat_Tile**: The walkable Tile where the office chair of a Desk stands; the Avatar of the Desk's owner arrives on it.
- **Desk_Claim**: The record that a Space_Member owns one Desk, stored per Space. A Space_Member has at most one Desk_Claim and a Desk has at most one Desk_Claim.
- **Name_Plate**: The small plate drawn above a claimed Desk that shows the owner's display name (Requirement 43).
- **Door_Tile**: A walkable Tile outside a Private_Area's rectangle that is 4-directionally adjacent to a walkable Tile inside that rectangle.
- **Wave**: A quick interaction that greets one connected User from anywhere in the Space (Requirement 44).
- **Knock**: A quick interaction that tells the Users inside a Private_Area that the knocker would like to join (Requirement 45).
- **Ring**: A quick interaction that invites one connected User to come to the ringer's location (Requirement 46).
- **Ring_Letter**: The wax-sealed letter a Ring recipient receives, with a "Go" button, shown for 30 seconds.
- **Reaction**: One of six pixel icons (heart, thumbs-up, laugh, clap, party, ghost), either floating above an Avatar in the World (Requirement 47) or attached to a stored Chat_Message (Requirement 49).
- **Topic_Channel**: A named public chat Channel inside a Space, such as `design`, that any Space_Member can join and read (Requirement 48).
- **Thread**: A chain of replies attached to one Everyone or Topic_Channel Chat_Message, the parent (Requirement 50).
- **Attachment**: A small file attached to a Chat_Message (Requirement 54, optional).
- **Blob_Store**: The server interface that stores and returns the bytes of Attachments.
- **Screen_Share**: One User's shared screen, published as a LiveKit screen-share video track separate from the camera track, and its Portrait_Bar frame (Requirements 52, 53).

## Requirements

### Requirement 1: Arrival through an Invite Link

**User Story:** As a judge, I want to open an invite link and land in the experience with a haunted loader, so that I can join a Space without creating an account.

#### Acceptance Criteria

1. WHEN a visitor opens a valid Invite_Link, THE Hollowmere_Client SHALL display the lantern-swinging-through-fog loader within 1 second and keep the loader displayed until the Space assets finish loading or the load fails.
2. WHEN a visitor without a session opens a valid Invite_Link, THE Session_Service SHALL issue a Temporary_Session with the Guest Role for that Space without asking the visitor for an email address, a password, or account creation.
3. IF a visitor opens an Invite_Link that is malformed or whose Invite_Code is not the current Invite_Code of an existing Space (including a replaced Invite_Code, Requirement 40.4), THEN THE Hollowmere_Client SHALL display a message stating that the Space was not found, SHALL NOT show the Avatar_Customizer, and THE Session_Service SHALL NOT issue a Temporary_Session.
4. IF a visitor whose Space_Member record has the banned flag set opens an Invite_Link for that Space, THEN THE Session_Service SHALL reject the join without creating a Presence for that visitor, and THE Hollowmere_Client SHALL display a message stating that access is denied and SHALL NOT show the Avatar_Customizer.
5. WHEN the Space assets finish loading and the visitor holds a valid session for the Space, THE Hollowmere_Client SHALL hide the loader and show the Avatar_Customizer.
6. THE Hollowmere_Client SHALL take a visitor from opening an Invite_Link to entering the World through exactly these screens in this order: loader, Avatar_Customizer, Seance_Mirror, World, with no additional screen in between.
7. WHEN a visitor who already holds a valid session for the Space opens a valid Invite_Link for that Space, THE Session_Service SHALL reuse the existing session and keep the visitor's existing Role, without issuing a new Temporary_Session.
8. IF the Space assets fail to load or have not finished loading within 30 seconds of the Invite_Link being opened, THEN THE Hollowmere_Client SHALL replace the loader with a message stating that the Space could not be loaded and a retry action that restarts the load.
9. IF the Session_Service does not respond or returns an error while issuing or validating a session, THEN THE Hollowmere_Client SHALL display a message stating that joining failed, provide a retry action, and SHALL NOT show the Avatar_Customizer.

### Requirement 2: Space Creation and Roles

**User Story:** As a host, I want to create a Space from the Hollowmere Office template and share an invite link, so that others can gather with me.

#### Acceptance Criteria

1. WHEN a User submits a request for a new Space with the Hollowmere Office Template and a name that is 1 to 64 characters long after trimming leading and trailing whitespace, THE Space_Service SHALL create the Space with the trimmed name, copy the Template Map into the Space, and create a Space_Member record that gives the requesting User the Owner Role. Changes to the Space's Map after creation SHALL leave the Template Map unchanged.
2. WHEN the Space_Service creates a Space, THE Space_Service SHALL return an Invite_Link whose Invite_Code identifies only that Space and differs from the Invite_Code of every other Space.
3. THE Space_Service SHALL store exactly one Role per Space_Member, chosen from Owner, Admin, Member, or Guest. Each Space SHALL have exactly one Space_Member with the Owner Role at all times, including after every Role change, kick, ban, and unban (Requirements 37 to 39).
4. WHEN a visitor with a Temporary_Session joins a Space through an Invite_Link and has no Space_Member record for that Space, THE Space_Service SHALL create one Space_Member record for that visitor with the Guest Role and the banned flag set to false.
5. IF a request to create a Space has a name that is empty, contains only whitespace, or is longer than 64 characters after trimming leading and trailing whitespace, THEN THE Space_Service SHALL reject the request with a validation error stating the 1-to-64-character name rule, and SHALL create no Space, no Space_Member record, and no Invite_Link.
6. IF a visitor who already has a Space_Member record for a Space joins that Space through an Invite_Link, THEN THE Space_Service SHALL keep the existing Space_Member record and its Role unchanged and SHALL create no second Space_Member record.
7. IF a request to create a Space names a Template other than Hollowmere Office, THEN THE Space_Service SHALL reject the request with an error stating that the Template does not exist, and SHALL create no Space, no Space_Member record, and no Invite_Link.
8. IF any step of Space creation fails after the request passes validation, THEN THE Space_Service SHALL return an error stating that the Space could not be created and SHALL leave no partial Space, Space_Member record, or Invite_Link stored.

### Requirement 3: Summoning (Avatar Customization)

**User Story:** As a visitor, I want to build my haunted character from layered parts, so that I appear in the World with a look I chose.

#### Acceptance Criteria

1. THE Avatar_Customizer SHALL offer a name field and one selector each for body, outfit, head, accessory, tint, and aura, with exactly one option selected in each selector at all times.
2. THE Avatar_Customizer SHALL offer exactly 8 Body_Types, at least 6 outfits, at least 6 headwear options, at least 6 accessories, at least 6 tints drawn from the Hollowmere_Palette, and exactly 6 Auras (none, wisps, embers, cold mist, green glow, bats).
3. WHEN the User changes any Avatar_Config part, THE Avatar_Customizer SHALL update the preview within 100 ms. The preview shows the selected body, outfit, head, accessory, tint, and aura layered together and playing the idle animation.
4. WHEN the User saves a valid Avatar_Config, THE Hollowmere_Client SHALL store the Avatar_Config and the name on the User record so that a reload of the Avatar_Customizer by the same User in the same browser session shows the saved values.
5. WHEN a User saves a changed Avatar_Config while in the World, THE World_Server SHALL broadcast the new Avatar_Config so that every Hollowmere_Client connected to the same Space renders the new look on that User's Avatar within 1 second of the save.
6. IF the name field is empty, contains only whitespace, or contains more than 32 characters after leading and trailing whitespace is trimmed, THEN THE Avatar_Customizer SHALL disable the save action and display the rule that the name must be 1 to 32 characters.
7. WHEN the Avatar_Customizer opens for a User with no saved Avatar_Config, THE Avatar_Customizer SHALL preselect a randomly chosen valid option in every selector so that the save action is enabled once a valid name is present, without the User changing any part.
8. THE Hollowmere_Client SHALL serialize an Avatar_Config into a JSON representation that contains all six parts (body, outfit, head, accessory, tint, aura) for storage and network transfer.
9. FOR ALL valid Avatar_Config values, serializing then deserializing SHALL produce an Avatar_Config equal in all six parts to the original (round-trip property).
10. IF the World_Server receives an Avatar_Config that contains a part identifier that does not exist, is missing any of the six parts, or cannot be deserialized, THEN THE World_Server SHALL reject the Avatar_Config, keep the previous Avatar_Config for every User in the Space, and THE Hollowmere_Client SHALL display an error message stating that the look could not be saved.
11. WHEN the Avatar_Customizer opens for a User who has a saved Avatar_Config, THE Avatar_Customizer SHALL preselect the saved Avatar_Config and name.
12. WHEN the User saves a valid Avatar_Config before entering the World, THE Hollowmere_Client SHALL show the Seance_Mirror as the next screen.
13. IF storing the Avatar_Config on the User record fails, THEN THE Avatar_Customizer SHALL stay open with every current selection and the name kept, display an error message stating that saving failed, and keep the save action enabled so the User can retry.

### Requirement 4: Séance Mirror Device Check

**User Story:** As a visitor, I want to check my camera, microphone, and speakers before entering, so that others can see and hear me when I arrive.

#### Acceptance Criteria

1. WHEN the Seance_Mirror opens and camera permission is granted, THE Seance_Mirror SHALL show a live preview from the selected camera inside a mirror frame within 2 seconds.
2. WHILE the Seance_Mirror is open and microphone permission is granted, THE Seance_Mirror SHALL show a level meter for the selected microphone. The meter SHALL update at least 10 times per second and SHALL show a higher level for louder input than for quieter input.
3. WHEN the User activates the speaker test, THE Seance_Mirror SHALL play a test tone lasting 1 to 3 seconds at a volume no greater than 50% of maximum. The tone SHALL play through the selected output device, or through the browser's default output device if the browser does not support choosing an output device.
4. WHEN the Seance_Mirror opens, THE Seance_Mirror SHALL list the cameras, microphones, and speaker devices the browser reports, and SHALL preselect the browser's default device for each type.
5. WHEN the User selects a different camera or microphone, THE Seance_Mirror SHALL switch the camera preview or the microphone level meter to the newly selected device within 2 seconds.
6. WHEN the Seance_Mirror opens, THE Seance_Mirror SHALL set the camera and the microphone each to on if its permission is granted, and to off if its permission is denied, pending, or unknown. WHEN a pending camera or microphone permission becomes granted while the Seance_Mirror is open, THE Seance_Mirror SHALL set that device to on. THE Seance_Mirror SHALL let the User switch each granted device between on and off before joining.
7. IF the browser denies camera or microphone permission, THEN THE Seance_Mirror SHALL show a message naming the denied device as unavailable, SHALL set that device to off, and SHALL keep the join action enabled.
8. WHEN the User selects join, THE Hollowmere_Client SHALL enter the World using the selected camera, microphone, and speaker devices and the camera and microphone on/off states shown on the Seance_Mirror at the moment of selection.
9. IF the browser reports no device of a given type (camera, microphone, or speaker), THEN THE Seance_Mirror SHALL show a message stating that no device of that type was found. For a missing camera or microphone, THE Seance_Mirror SHALL also set that device to off and keep the join action enabled.
10. IF the selected camera or microphone is disconnected while the Seance_Mirror is open, THEN THE Seance_Mirror SHALL show a message naming the disconnected device within 2 seconds, and SHALL then select another reported device of the same type with that device type's current on/off state kept unchanged, or set that device to off if no other device of that type remains. This criterion applies only while the Seance_Mirror is open; Requirement 16.6 and 16.8 apply in the World.

### Requirement 5: Spawn

**User Story:** As a visitor, I want my character to rise from a grave in the office's Pumpkin Patch courtyard, so that my arrival feels part of the haunted world.

#### Acceptance Criteria

1. WHEN a User who holds no Desk_Claim enters the World in a Space for which the World_Server holds no saved last position for that User, THE World_Server SHALL place the Avatar on a Tile that lies inside the Pumpkin Patch Spawn_Area rectangle and is not a Collision_Tile.
2. WHEN a User who holds no Desk_Claim enters the World in a Space for which the World_Server holds a saved last position for that User, THE World_Server SHALL place the Avatar on the Tile of the saved last position.
3. IF the saved last position is a Collision_Tile or lies outside the Map bounds, THEN THE World_Server SHALL place the Avatar on a Tile that lies inside the Pumpkin Patch Spawn_Area rectangle and is not a Collision_Tile, and SHALL keep the saved last position unused for that arrival.
4. WHEN an Avatar spawns on a Tile inside the Pumpkin Patch Area, THE World_Renderer SHALL play the rise-from-grave effect, lasting between 500 ms and 2000 ms, for the arriving User and for every User in the same Map whose camera viewport contains the spawn Tile at the moment of spawn.
5. WHEN an Avatar spawns on a Tile inside the Lobby Area or on the Seat_Tile of the User's Desk (Requirement 43.1), THE World_Renderer SHALL play the fade-in effect, lasting between 500 ms and 2000 ms, for the arriving User and for every User in the same Map whose camera viewport contains the spawn Tile at the moment of spawn.
6. WHEN a spawn effect finishes, THE World_Renderer SHALL show the Avatar fully drawn and idle on its spawn Tile, facing down.
7. IF a User's camera viewport does not contain the spawn Tile at the moment of spawn, or the User joins the Map after the spawn effect has started, THEN THE World_Renderer SHALL show that Avatar fully drawn at its current position without playing the spawn effect.

### Requirement 6: World Map and Layers

**User Story:** As a visitor, I want to explore a complete, colorful haunted office, so that the Space has distinct places to gather and is fun to look at.

#### Acceptance Criteria

1. THE World_Renderer SHALL draw each Map in this order from back to front: floor layer, walls/collisions layer, objects layer, Avatars, above-avatar layer, effects layer, so that any above-avatar or effects pixel that overlaps an Avatar covers that Avatar.
2. THE World_Renderer SHALL draw Avatars that overlap each other in order of the Avatar's vertical Map position, so that an Avatar with a greater y coordinate appears in front of an Avatar with a smaller y coordinate. For Avatars with equal y, THE World_Renderer SHALL draw the Avatar with the greater x coordinate in front, and for equal y and x, the Avatar with the greater User id in front, so that the draw order stays the same between frames.
3. THE Hollowmere Office Template SHALL contain exactly these 10 named Areas, each with a unique name: Pumpkin Patch (Spawn_Area), Lobby, Open Office, Break Room, Lounge, Game Room, Séance Conference Room, The Library, Focus Room, and Crypt Server Room.
4. THE Hollowmere Office Template SHALL define the Séance Conference Room, The Library, the Focus Room, and the Crypt Server Room as Private_Areas, and SHALL define no other Area as a Private_Area.
5. THE Hollowmere Office Template SHALL define Area rectangles that do not overlap, so that every Tile belongs to at most one Area, and SHALL include at least 1 walkable Tile inside each Area.
6. THE Hollowmere Office Template SHALL contain at least one Cursed_Bookshelf configured with an https URL and at least one Chalkboard.
7. THE Hollowmere Office Template SHALL place every Interactive_Object so that at least 1 walkable Tile lies within 1 Tile of that object.
8. THE Hollowmere Office Template SHALL connect every non-Collision Tile inside the Map bounds to at least one Tile of the Spawn_Area by a route of 4-directionally adjacent walkable Tiles.
9. THE World_Renderer SHALL use a 32×32 pixel Tile size for every Map layer.
10. WHILE the local Avatar is in the World and the Map is wider and taller than the viewport, THE World_Renderer SHALL keep the local Avatar's center at the viewport center on every rendered frame, except where that would show area outside the Map bounds. In that case, THE World_Renderer SHALL clamp the camera so that the viewport edge aligns with the Map edge.
11. IF the Map is narrower or shorter than the viewport along an axis, THEN THE World_Renderer SHALL center the Map in the viewport along that axis.
12. THE Hollowmere Office Template SHALL draw every office-building wall Tile that has a walkable Tile directly below it as a Wall_Front_Face_Tile, SHALL place a Wall_Top_Tile directly above every Wall_Front_Face_Tile, and SHALL mark both Tiles as Collision_Tiles, so that every wall facing the camera is 2 Tiles tall.
13. THE Hollowmere Office Template SHALL place on its Map layers at least one of each of these furniture objects: desk with monitor, office chair, sofa, armchair, coffee table, rug, meeting table, bean bag, potted plant, monstera, water cooler, kitchen counter, fridge, coffee machine, vending machine, ping-pong table, bookshelf, and whiteboard.
14. THE Hollowmere Office Template SHALL place on its Map layers at least one of each of these Halloween décor objects: jack-o'-lantern, cobweb, string lights, candle, cauldron coffee pot, ghost plush, tombstone, and autumn tree, with every tombstone and every autumn tree inside the Pumpkin Patch Area.
15. THE Hollowmere Office Template SHALL draw every desk with monitor, sofa, vending machine, ping-pong table, meeting table, rug, and autumn tree as a Multi_Tile_Object whose parts occupy adjacent Tiles in the part arrangement that the tile index defines for that object.
16. WHILE the local Avatar is in the World, THE World_Renderer SHALL draw the Map and Avatars at an integer pixel scale factor of 2 or greater, chosen so that between 20 and 30 Tiles are visible across the viewport width when the viewport width is 1280 pixels, using nearest-neighbor scaling, and SHALL apply the Avatar-centering of criterion 10 and the Map-centering of criterion 11 in this scaled Map space.
17. THE Hollowmere Office Template SHALL place every office chair that belongs to a desk on the Tile directly below that desk, SHALL place every office chair that belongs to a meeting table (including a lunch table) on a Tile that shares an edge with that table's top, bottom, left, or right side, SHALL place each lounge seating group (a sofa with an armchair and a coffee table) and each desk pod on a rug or carpet floor patch, and SHALL place a meeting table with at least one chair on each of its four sides in the Séance Conference Room.
18. THE Hollowmere Office Template SHALL place at least one Wall_Decor_Tile on an office-building Wall_Front_Face_Tile.

### Requirement 7: Map File Parsing and Printing

**User Story:** As a developer, I want maps stored as Tiled-compatible JSON that load and save without loss, so that maps can be authored and regenerated reliably.

#### Acceptance Criteria

1. WHEN a valid Map_File is provided, THE Map_Loader SHALL parse the Map_File into a Map containing its width and height in Tiles, its five tile layers (floor, walls/collisions, objects, above-avatar, effects), its MapObjects, and its Areas.
2. THE Map_Loader SHALL treat a Map_File as valid only if it is valid JSON, declares a width and height that are each an integer from 1 to 512 Tiles, declares a Tile size of 32×32 pixels, contains all five required tile layers, and has a tile count equal to width × height in every tile layer.
3. IF a Map_File is not valid JSON, is missing a required layer, declares a width or height outside 1 to 512, declares a Tile size other than 32×32 pixels, or contains a layer whose tile count does not equal width × height, THEN THE Map_Loader SHALL return an error naming the file and the first failing field, and SHALL return no Map.
4. IF a Map_File contains an Area whose type is not private, spawn, or public, or whose rectangle extends outside the Map bounds, THEN THE Map_Loader SHALL return an error naming the file and the failing Area, and SHALL return no Map.
5. IF a Map_File contains a MapObject positioned outside the Map bounds, THEN THE Map_Loader SHALL return an error naming the file and the failing MapObject, and SHALL return no Map.
6. WHEN the Map_Printer is given a Map, THE Map_Printer SHALL format the Map into a Tiled-compatible Map_File containing the width, height, Tile size, all five tile layers, all MapObjects with their properties, and all Areas with their names and types.
7. FOR ALL valid Map objects, printing then parsing then printing SHALL produce a Map_File byte-identical to the first printed Map_File, and parsing the printed Map_File SHALL produce a Map equal to the original Map in dimensions, every layer's tile values, every MapObject, and every Area (round-trip property).
8. WHEN the Hollowmere_Client and the World_Server load the same Map_File, THE Map_Loader SHALL produce the same set of Collision_Tiles in both, so that a Tile is a Collision_Tile on the Hollowmere_Client exactly when it is a Collision_Tile on the World_Server.

### Requirement 8: Collision

**User Story:** As a visitor, I want walls and furniture to block me, so that the office feels solid.

#### Acceptance Criteria

1. IF a movement request targets a Collision_Tile, THEN THE World_Server SHALL reject the request, keep the Avatar's Presence x and y on its current Tile, and send the requesting Hollowmere_Client the Avatar's authoritative position within 150 ms of receiving the request.
2. IF a movement request targets a Tile whose column is less than 0 or greater than or equal to the Map width in Tiles, or whose row is less than 0 or greater than or equal to the Map height in Tiles, THEN THE World_Server SHALL reject the request, keep the Avatar's Presence x and y on its current Tile, and send the requesting Hollowmere_Client the Avatar's authoritative position within 150 ms of receiving the request.
3. IF a movement request targets a Tile that is not 4-directionally adjacent to the Avatar's current Tile (adjacent means the column differs by exactly 1 and the row is equal, or the row differs by exactly 1 and the column is equal), THEN THE World_Server SHALL reject the request, keep the Avatar's Presence x and y on its current Tile, and send the requesting Hollowmere_Client the Avatar's authoritative position within 150 ms of receiving the request.
4. FOR ALL sequences of movement requests, including sequences that mix valid and rejected requests, THE World_Server SHALL keep every Avatar's Presence position on a Tile that is not a Collision_Tile and lies inside the Map bounds (invariant).
5. WHEN a movement request targets a Tile that is inside the Map bounds, is not a Collision_Tile, and is 4-directionally adjacent to the Avatar's current Tile, THE World_Server SHALL update the Avatar's Presence x, y, and direction to the target Tile and include the new position in the next Presence broadcast to all Users in the same Map.
6. WHEN the User's keyboard or click input would move the local Avatar onto a Collision_Tile or outside the Map bounds, THE Movement_Controller SHALL keep the local Avatar on its current Tile, turn it to face the input direction, and send no movement request for that step.
7. IF a rejected movement request leaves the Avatar's Presence unchanged, THEN THE World_Server SHALL leave that Avatar's broadcast position unchanged for all other Users in the Map.
8. IF the World_Server receives movement requests from a User faster than one accepted step per 200 ms, THEN THE World_Server SHALL reject the excess requests and keep the Avatar on its current Tile.
9. WHEN the World_Server rejects one or more movement requests from a User under criterion 8, THE World_Server SHALL send the requesting Hollowmere_Client at most one combined authoritative-position correction per 150 ms window, covering every movement request rejected in that window, instead of one correction per rejected request. For requests rejected under criterion 8, this criterion replaces the per-request corrections in criteria 1 to 3.

### Requirement 9: Keyboard Movement

**User Story:** As a visitor, I want to walk with arrow keys or WASD, so that I can move around naturally.

#### Acceptance Criteria

1. WHEN the User presses an arrow key or W, A, S, or D while the World has keyboard focus, THE Movement_Controller SHALL move the Avatar one Tile in the 4-directional direction mapped to that key (Up/W = north, Down/S = south, Left/A = west, Right/D = east) and play the walk animation facing that direction.
2. WHILE the User holds a movement key, THE Movement_Controller SHALL keep moving the Avatar one Tile at a time in that direction at a fixed rate of 4 Tiles per second (250 ms per Tile step).
3. WHEN the User releases all movement keys partway through a Tile step, THE Movement_Controller SHALL finish the current Tile step and then stop the Avatar on that Tile.
4. WHEN the Avatar finishes its last Tile step and no movement key is held, THE World_Renderer SHALL play the idle animation facing the last movement direction within 100 ms.
5. WHILE a text input field has focus, THE Movement_Controller SHALL ignore arrow keys and W, A, S, and D, and the Avatar SHALL stay on its current Tile.
6. WHEN the User presses a movement key while a click-to-move path is active, THE Movement_Controller SHALL cancel the remaining path after the current Tile step and apply the keyboard movement.
7. WHEN the User presses a movement key, THE Hollowmere_Client SHALL start moving the local Avatar on screen within 50 ms, without waiting for the World_Server response.
8. IF the World_Server's authoritative Tile for the local Avatar differs from the Tile shown by the Hollowmere_Client, THEN THE Hollowmere_Client SHALL move the local Avatar to the authoritative Tile within 200 ms of receiving the authoritative position.
9. IF the Tile in the pressed direction is a Collision_Tile or lies outside the Map bounds, THEN THE Movement_Controller SHALL turn the Avatar to face that direction, keep the Avatar on its current Tile, and play the idle animation instead of the walk animation.
10. WHILE the User holds more than one movement key at once, THE Movement_Controller SHALL move the Avatar only in the direction of the most recently pressed key that is still held, and SHALL never move the Avatar diagonally.

### Requirement 10: Click-to-Move

**User Story:** As a visitor, I want to click a spot and have my character walk there, so that I can travel without holding keys.

#### Acceptance Criteria

1. WHEN the User clicks a walkable Tile, other than the Tile the local Avatar occupies, that is reachable from that Tile through a chain of 4-directionally adjacent walkable Tiles, THE Pathfinder SHALL compute a shortest 4-directional route from the local Avatar's current Tile to the clicked Tile that contains no Collision_Tiles and no Tiles outside the Map bounds.
2. WHEN the Pathfinder returns a route, THE Movement_Controller SHALL move the local Avatar along the route one Tile at a time at the same per-Tile step rate as held-key keyboard movement, play the walk animation facing each step's direction, and stop on the clicked Tile.
3. IF the User clicks a Collision_Tile or a walkable Tile that is not reachable from the local Avatar's current Tile, THEN THE Movement_Controller SHALL keep the local Avatar on its current Tile, leave any active route unchanged, and show an invalid-target marker on the clicked Tile for 1 second.
4. FOR ALL routes returned by the Pathfinder, the first Tile SHALL be adjacent to the start Tile, every consecutive pair of Tiles SHALL be 4-directionally adjacent, every Tile SHALL be walkable and inside the Map bounds, and the last Tile SHALL be the target Tile (invariant).
5. FOR ALL pairs of reachable Tiles, the route length returned by the Pathfinder SHALL equal the shortest route length computed by a breadth-first search over the same Map (model-based property).
6. WHEN the Pathfinder runs on the Hollowmere Office Map for any start and target Tile pair, THE Pathfinder SHALL return a route or a no-route result within 10 ms on a Mid_Range_Laptop.
7. WHEN the User clicks a different reachable walkable Tile while a click-to-move route is active, THE Movement_Controller SHALL discard the remaining route. If the local Avatar is between Tiles at that moment, THE Movement_Controller SHALL first finish the current Tile step, then move the local Avatar along a new Pathfinder route from the Tile where that step ends to the newly clicked Tile. If more than one click arrives before the step finishes, THE Movement_Controller SHALL route only to the most recently clicked Tile.
8. IF the World_Server rejects a movement request for a step of an active click-to-move route, THEN THE Movement_Controller SHALL cancel the remaining route and keep the local Avatar on the World_Server's authoritative Tile.
9. WHEN the User clicks the Tile the local Avatar occupies, THE Movement_Controller SHALL keep the local Avatar on its current Tile, cancel any active click-to-move route, and show no invalid-target marker.

### Requirement 11: Multiplayer Sync and Interpolation

**User Story:** As a visitor, I want to see other people move smoothly, so that the World feels alive and shared.

#### Acceptance Criteria

1. WHILE at least 2 Users are connected to the same Map, THE World_Server SHALL send Presence updates to every User in that Map at a rate of at least 15 and at most 20 updates per second, measured over any 10-second window.
2. WHEN a User's movement request is accepted by the World_Server, THE World_Server SHALL deliver the new position to every other User in the same Map with a latency under 150 ms at the 95th percentile, measured from when the moving User's Hollowmere_Client sends the request to when each receiving Hollowmere_Client receives the update, on a network round trip of 50 ms or less.
3. WHEN the Hollowmere_Client receives a remote position update that is 1 Tile or less from the remote Avatar's last received position, THE World_Renderer SHALL interpolate the remote Avatar from its drawn position to the received position so that the remote Avatar's drawn position never moves more than 1 Tile between two consecutive rendered frames.
4. WHEN a remote Avatar moves to a new Tile, THE World_Renderer SHALL play that Avatar's walk animation facing the direction of movement. WHEN no position change is received for that Avatar for 200 ms, THE World_Renderer SHALL play the idle animation facing the last movement direction.
5. WHEN a User joins a Map, THE World_Server SHALL send the joining User the current Presence of every other User in that Map within 1 second, and THE World_Renderer SHALL draw each of those Avatars at its received position without interpolating from any earlier position.
6. IF a User's connection drops and the User does not reconnect within 10 seconds, THEN THE World_Server SHALL remove the User's Presence and notify every other User in the Map, and THE World_Renderer SHALL remove that Avatar from every other User's view within 1 second of the removal.
7. IF a User whose connection dropped reconnects within 10 seconds, THEN THE World_Server SHALL keep the User's existing Presence, including position, direction, and Status, and SHALL NOT play a spawn effect for that Avatar.
8. IF the Hollowmere_Client receives a remote position update more than 1 Tile from the remote Avatar's last received position, THEN THE World_Renderer SHALL place the remote Avatar directly at the received position without interpolating through the Tiles in between.
9. IF the Hollowmere_Client receives a remote Presence update older than the latest update it has already applied for that User, THEN THE Hollowmere_Client SHALL discard the older update and keep the most recent applied position.

### Requirement 12: Name Tags and Status Dots

**User Story:** As a visitor, I want to see names and statuses on avatars, so that I know who I am approaching.

#### Acceptance Criteria

1. THE World_Renderer SHALL draw each Avatar's User name, including the local Avatar's, centered horizontally above that Avatar, showing all characters of names up to 32 characters.
2. WHILE an Avatar is on the Map, THE World_Renderer SHALL draw that Avatar's name tag and status dot above the above-avatar layer, so that walls and roof tiles do not hide them.
3. WHILE an Avatar moves, THE World_Renderer SHALL keep that Avatar's name tag and status dot at the same position relative to the Avatar in every rendered frame.
4. THE World_Renderer SHALL draw a status dot centered under each Avatar, including the local Avatar, using one color per Status from the Hollowmere_Palette: moss green for Available, bruised purple for Busy, bone for Away, and midnight blue with a bone outline ring for Do Not Disturb.
5. WHEN a User changes Status, THE World_Renderer SHALL show the new Status color on that User's status dot for every User in the same Map within 1 second of the World_Server accepting the change.
6. WHEN a User enters the World, THE World_Renderer SHALL show that User's name tag and an Available status dot to every User in the same Map at the moment that User's Avatar first appears.
7. WHEN a User saves a changed name in the Avatar_Customizer while in the World, THE World_Renderer SHALL show the new name on that User's name tag for every User in the same Map within 1 second of the World_Server accepting the change.

### Requirement 13: Proximity Calls

**User Story:** As a visitor, I want audio and video to start when I walk up to someone, so that conversation happens as naturally as in a room.

#### Acceptance Criteria

1. WHEN two Users on the same Map, both outside any Private_Area and neither with Do Not Disturb Status, reach a straight-line distance between Avatar centers of less than or equal to Proximity_Radius (default 3.5 Tiles), THE Media_Service SHALL connect a Proximity_Call between the two Users within 2 seconds, granting each User a subscription to the other User's published audio and video, regardless of whether either User has Available, Busy, or Away Status or has the camera or microphone on or off.
2. WHEN the straight-line distance between Avatar centers of two Users in a Proximity_Call becomes greater than Disconnect_Radius (default Proximity_Radius plus 1 Tile, 4.5 Tiles), THE Hollowmere_Client SHALL fade the remote audio linearly to silence over 500 ms, and THE Media_Service SHALL close the Proximity_Call within 2 seconds of the distance exceeding Disconnect_Radius.
3. WHILE the straight-line distance between Avatar centers of two Users is greater than Proximity_Radius and less than or equal to Disconnect_Radius, THE Media_Service SHALL keep an existing Proximity_Call between those Users open and SHALL NOT open a new Proximity_Call between them.
4. IF either User of a pair has Do Not Disturb Status, THEN THE Media_Service SHALL keep the two Users out of a Proximity_Call for as long as that Status remains Do Not Disturb, at any distance.
5. WHEN a User in one or more Proximity_Calls changes Status to Do Not Disturb, THE Media_Service SHALL close all of that User's Proximity_Calls within 2 seconds.
6. THE Media_Service SHALL decide which media subscriptions each User receives using only the Presence (mapId, x, y, status, inPrivateAreaId) held by the World_Server, and SHALL ignore position or Status values reported directly by the Hollowmere_Client.
7. WHILE a User is inside a Private_Area, THE Media_Service SHALL exclude that User from all Proximity_Calls with Users outside that Private_Area, and SHALL close any such existing Proximity_Call within 2 seconds of the User entering the Private_Area.
8. WHEN a User changes Status from Do Not Disturb to Available, Busy, or Away while within Proximity_Radius of another User who meets the conditions in criterion 1, THE Media_Service SHALL connect a Proximity_Call between the two Users within 2 seconds.
9. WHILE three or more Users outside any Private_Area are near each other, THE Media_Service SHALL keep a Proximity_Call only between each pair of Users that meets the conditions in criteria 1 and 3, so that User A and User C have no Proximity_Call when they are farther apart than Disconnect_Radius, even if both are in a Proximity_Call with User B.
10. IF the Media_Service cannot connect a Proximity_Call within 2 seconds, or an open Proximity_Call drops, while both Users still meet the conditions in criteria 1 and 3, THEN THE Hollowmere_Client SHALL retry the connection up to 3 times within 10 seconds, only for as long as both Users still meet the conditions in criteria 1 and 3, show an indicator on the affected User's Portrait_Bar frame that the connection failed if all retries fail, and keep the local User's movement and other calls unaffected.
11. IF the two Users of a Proximity_Call being retried under criterion 10 stop meeting the conditions in criteria 1 and 3, THEN THE Hollowmere_Client SHALL stop retrying that Proximity_Call and SHALL show no connection-failed indicator for that User.

### Requirement 14: Distance-Based Volume

**User Story:** As a visitor, I want voices to get quieter as people move away, so that space feels physical.

#### Acceptance Criteria

1. WHILE a Proximity_Call is open, THE Hollowmere_Client SHALL compute the distance between the local User and the remote User as the straight-line (Euclidean) distance in Tiles between the centers of the local Avatar and the remote Avatar, using the positions currently drawn by the World_Renderer.
2. WHILE a Proximity_Call is open and the distance to the remote User is 1 Tile or less, THE Hollowmere_Client SHALL set the remote User's playback volume to 100%, where 100% means the remote audio is played without distance attenuation.
3. WHILE a Proximity_Call is open and the distance d to the remote User is greater than 1 Tile and less than Disconnect_Radius, THE Hollowmere_Client SHALL set the remote User's playback volume to 100% × (Disconnect_Radius − d) / (Disconnect_Radius − 1), within ±1 percentage point (for example, 50% at d = 2.75 Tiles with the default Disconnect_Radius of 4.5 Tiles).
4. WHILE a Proximity_Call is open and the distance to the remote User is equal to or greater than Disconnect_Radius, THE Hollowmere_Client SHALL set the remote User's playback volume to 0%.
5. FOR ALL pairs of distances d1 ≤ d2, THE Hollowmere_Client SHALL compute a volume for d1 greater than or equal to the volume for d2, and every computed volume SHALL lie between 0% and 100% inclusive (metamorphic and range property).
6. WHEN the distance between the local User and a remote User in a Proximity_Call changes, THE Hollowmere_Client SHALL apply the recomputed playback volume within 100 ms of the World_Renderer drawing the new Avatar positions.
7. WHILE a Private_Area_Call is open, THE Hollowmere_Client SHALL play every participant at 100% volume regardless of distance.
8. WHEN a User enters a Private_Area_Call from a Proximity_Call, THE Hollowmere_Client SHALL set the playback volume of every Private_Area_Call participant to 100% within 100 ms of the Private_Area_Call connecting.

### Requirement 15: Portrait Bar

**User Story:** As a visitor, I want to see the people I'm talking to in ornate frames, so that video fits the haunted theme.

#### Acceptance Criteria

1. WHILE the local User is in at least one Proximity_Call or a Private_Area_Call, THE Portrait_Bar SHALL show, at the top edge of the screen, exactly one gilded picture-frame camera tile for each remote User connected to the local User by a Proximity_Call or Private_Area_Call, plus the Screen_Share frames defined in Requirement 53. A remote User connected by more than one call SHALL still get only one camera frame.
2. WHILE a connected User has the camera off, THE Portrait_Bar SHALL show that User's Avatar portrait, rendered from the User's current Avatar_Config, inside the frame instead of video. WHEN that User turns the camera on or off, THE Portrait_Bar SHALL switch between video and Avatar portrait within 1 second.
3. WHEN the local User clicks a camera frame at normal size, THE Portrait_Bar SHALL enlarge that frame to at least 2 times its normal width and height (a Screen_Share frame enlarges as Requirement 53.4 states). Only one frame SHALL be enlarged at a time, so enlarging a new frame SHALL return any previously enlarged frame to normal size.
4. WHEN the local User clicks the enlarged frame or presses Escape while a frame is enlarged, THE Portrait_Bar SHALL return that frame to normal size.
5. WHEN a remote User becomes connected to or disconnected from the local User by a Proximity_Call or Private_Area_Call, THE Portrait_Bar SHALL add or remove that User's frame within 1 second. If the removed frame was enlarged, the enlarged view SHALL close along with it.
6. THE Portrait_Bar SHALL label each camera frame with the connected User's name. Names up to 32 characters SHALL be shown in full, or shortened with an ellipsis when the name is wider than the frame, with the full name available on hover and on keyboard focus.
7. WHEN the local User leaves the last Proximity_Call or Private_Area_Call, THE Portrait_Bar SHALL hide within 1 second.
8. IF a connected User's camera is on but no video frames arrive from that User for 3 seconds, THEN THE Portrait_Bar SHALL show that User's Avatar portrait in the frame, keep the name label, and switch back to video within 1 second after video frames arrive again.
9. IF the frames do not fit within the viewport width, THEN THE Portrait_Bar SHALL let the local User scroll horizontally through the frames by mouse, touch, or keyboard. Every connected User's frame SHALL stay in the Portrait_Bar.

### Requirement 16: Media Controls

**User Story:** As a visitor, I want to mute, turn off my camera, and switch devices, so that I control what others receive.

#### Acceptance Criteria

1. WHEN the User activates the mic toggle while the microphone is on, THE Hollowmere_Client SHALL stop sending microphone audio to every connected User within 200 ms and show the mic-off icon. WHEN the User activates the mic toggle while the microphone is off and microphone permission is granted, THE Hollowmere_Client SHALL resume sending microphone audio to every connected User within 200 ms and show the mic-on icon.
2. WHEN the User activates the camera toggle while the camera is on, THE Hollowmere_Client SHALL stop sending camera video to every connected User within 200 ms and show the camera-off icon. WHEN the User activates the camera toggle while the camera is off and camera permission is granted, THE Hollowmere_Client SHALL resume sending camera video to every connected User within 200 ms and show the camera-on icon.
3. WHEN the User selects a different camera, microphone, or speaker device from the list of devices the browser reports, THE Hollowmere_Client SHALL switch to the selected device within 2 seconds. During the switch, THE Hollowmere_Client SHALL keep the User in the World, keep every open Proximity_Call and Private_Area_Call open, and keep the current mic and camera on/off states.
4. WHEN a User mutes the microphone, THE Portrait_Bar SHALL show a muted indicator on that User's frame for every connected User within 1 second. WHEN that User unmutes the microphone, THE Portrait_Bar SHALL remove the muted indicator within 1 second.
5. IF the User activates the mic toggle or camera toggle to turn on a device whose browser permission is denied, THEN THE Hollowmere_Client SHALL keep that device off, keep the off icon, and display a message stating that the device is unavailable because permission was denied.
6. IF a selected camera or microphone fails or is disconnected while the User is in the World, THEN THE Hollowmere_Client SHALL immediately stop sending that device's audio or video (microphone muted or camera off), show the matching off icon, keep the User in the World with all calls open, and retry starting that device, or another reported device of the same type, for up to 5 seconds.
7. WHEN the User moves between Proximity_Calls and a Private_Area_Call, or opens a new call, THE Hollowmere_Client SHALL apply the User's current mic and camera on/off states and selected devices to the new call without the User toggling them again.
8. IF the device still fails to start when the 5-second retry period in criterion 6 ends, THEN THE Hollowmere_Client SHALL stop retrying, set that device to off, and display a message naming the device that failed. WHEN a retry in criterion 6 starts the device successfully within the 5-second retry period, THE Hollowmere_Client SHALL restore the on/off state the device had before it failed and show no failure message. WHEN a device that was set to off under this criterion becomes available again, THE Hollowmere_Client SHALL keep the device off and show the matching off icon until the User turns it on with the mic toggle or camera toggle. This criterion applies only in the World; Requirement 4.10 applies while the Seance_Mirror is open.

### Requirement 17: Active Speaker Indication

**User Story:** As a visitor, I want to see who is speaking, so that I can follow a group conversation.

#### Acceptance Criteria

1. THE Hollowmere_Client SHALL use a Speech_Detection_Threshold of -45 dBFS microphone audio level for speech detection.
2. WHEN a User's microphone audio level stays above the Speech_Detection_Threshold for at least 100 ms continuously, THE Hollowmere_Client SHALL classify that User as an Active_Speaker.
3. WHEN a User connected to the local User through a Proximity_Call or Private_Area_Call becomes an Active_Speaker, THE Portrait_Bar SHALL show a candle orange glow around that User's frame within 300 ms of the audio level first exceeding the Speech_Detection_Threshold.
4. WHEN a User connected to the local User through a Proximity_Call or Private_Area_Call becomes an Active_Speaker, THE World_Renderer SHALL show a flickering candle flame above that User's Avatar on the local User's screen within 300 ms of the audio level first exceeding the Speech_Detection_Threshold.
5. WHEN an Active_Speaker's audio level stays below the Speech_Detection_Threshold for 500 ms continuously, THE Hollowmere_Client SHALL remove that User's frame glow and candle flame within 100 ms after the 500 ms period ends.
6. WHILE the local User's microphone is on and the local microphone audio level meets the Active_Speaker condition in criterion 2, THE World_Renderer SHALL show the candle flame above the local Avatar on the local User's screen, starting within 300 ms of the audio level first exceeding the Speech_Detection_Threshold.
7. IF an Active_Speaker turns the microphone off or leaves the local User's Proximity_Call or Private_Area_Call, THEN THE Hollowmere_Client SHALL remove that User's frame glow and candle flame within 300 ms, without waiting for the 500 ms silence period.
8. WHILE 2 or more connected Users are Active_Speakers at the same time, THE Hollowmere_Client SHALL show the frame glow and candle flame for each Active_Speaker on its own, so that one User's indicator does not change because of another User's.
9. WHILE Lights_On_Mode is enabled, THE World_Renderer SHALL show the candle flame with constant shape, size, and brightness from frame to frame, with no flicker animation.

### Requirement 18: Private Areas

**User Story:** As a visitor, I want to step into a room and talk only with the people inside, so that groups can have private conversations.

#### Acceptance Criteria

1. WHEN a User's Avatar moves from a Tile outside a Private_Area to a Tile inside that Private_Area's rectangle, THE World_Server SHALL set the User's Presence inPrivateAreaId to that Private_Area's id in the next Presence update it broadcasts.
2. WHEN a User without Do Not Disturb Status enters a Private_Area, THE Media_Service SHALL connect the User to the Private_Area_Call with every other User in that Private_Area who does not have Do Not Disturb Status. THE Media_Service SHALL do this within 2 seconds, regardless of Tile distance between Avatars, and SHALL keep the User's camera and microphone on/off states unchanged.
3. WHEN a User enters a Private_Area, THE Media_Service SHALL close every Proximity_Call between that User and Users outside that Private_Area within 2 seconds.
4. WHEN a User's Avatar moves from a Tile inside a Private_Area to a Tile outside that Private_Area, THE Media_Service SHALL disconnect the User from that Private_Area_Call within 2 seconds and then apply the Proximity_Call rules in Requirement 13 using the User's new position.
5. WHILE the local User is inside a Private_Area and Lights_On_Mode is disabled, THE World_Renderer SHALL draw every Tile outside that Private_Area at no more than 50% of its normal brightness with a fog-blur overlay. THE World_Renderer SHALL draw every Tile inside that Private_Area at normal brightness without blur.
6. FOR ALL Users A and B and every Private_Area P where exactly one of A and B is inside P, THE Media_Service SHALL grant neither User a media subscription to the other (invariant).
7. WHILE a User with Do Not Disturb Status is inside a Private_Area, THE Media_Service SHALL grant that User no media subscription to any other User in the Private_Area and SHALL grant no other User in the Private_Area a media subscription to that User.
8. WHEN a User's Avatar moves from a Tile inside a Private_Area to a Tile outside every Private_Area, THE World_Server SHALL clear the User's Presence inPrivateAreaId in the next Presence update it broadcasts.
9. WHEN a User inside a Private_Area changes Status from Do Not Disturb to any other Status, THE Media_Service SHALL connect the User to the Private_Area_Call with every other User in that Private_Area who does not have Do Not Disturb Status within 2 seconds.
10. IF the Media_Service fails to connect a User to the Private_Area_Call within 2 seconds of the User entering the Private_Area, THEN THE Hollowmere_Client SHALL keep the User's Avatar and Presence inside the Private_Area and retry the connection up to 3 times at 2-second intervals. IF all 3 retries fail, THEN THE Hollowmere_Client SHALL stop retrying automatically and show an error message stating that the room call could not connect, with a "Try again" button that starts the connection again. WHEN the User leaves and re-enters the Private_Area, THE Hollowmere_Client SHALL restart the up-to-3 retries. WHEN the Private_Area_Call connects, THE Hollowmere_Client SHALL clear the error message.

### Requirement 19: Chat Channels

**User Story:** As a visitor, I want nearby, everyone, and direct chat, so that I can message at the right scope.

#### Acceptance Criteria

1. WHEN a User sends a Chat_Message on the Nearby Channel from outside any Private_Area, THE Chat_Service SHALL deliver the Chat_Message within 1 second, and only to the sender and to Users who are outside any Private_Area and within Proximity_Radius of the sender. Proximity_Radius is measured between Avatar centers using the Presence the World_Server holds at the moment the Chat_Service receives the Chat_Message.
2. WHEN a User sends a Chat_Message on the Nearby Channel from inside a Private_Area, THE Chat_Service SHALL deliver the Chat_Message within 1 second, and only to the Users whose Presence inPrivateAreaId equals the sender's inPrivateAreaId, including the sender, regardless of distance.
3. WHEN a User sends a Chat_Message on the Everyone Channel, THE Chat_Service SHALL deliver the Chat_Message within 1 second to every User connected to the Space, including the sender and Users inside Private_Areas.
4. WHEN a User sends a Chat_Message on the Direct_Message Channel to a recipient who is a Space_Member of the same Space, THE Chat_Service SHALL deliver the Chat_Message within 1 second to the sender and, if the recipient is connected, to the recipient, and to no other User.
5. WHEN the Chat_Service accepts an Everyone, Topic_Channel, or Direct_Message Chat_Message or a Thread reply, THE Chat_Service SHALL store the Chat_Message with id, spaceId, channel, channelId (the Topic_Channel id, with the `general` Topic_Channel for Everyone, and empty for Direct_Message), senderId, recipientId (empty except for Direct_Message), parentId (empty except for a Thread reply), body, createdAt, and Attachment ids before delivering it, and SHALL not store Nearby Chat_Messages.
6. IF a Chat_Message body has 0 characters, contains only whitespace, or is longer than 2000 characters (except that WHERE file attachments are enabled, a body of 0 characters or only whitespace is accepted when the Chat_Message carries at least 1 Attachment, Requirement 54.7), THEN THE Chat_Service SHALL reject the Chat_Message without delivering or storing it, and THE Chat_Panel SHALL show the 1 to 2000 character length rule and keep the typed text in the input field.
7. THE Chat_Panel SHALL render Chat_Message bodies as plain text, so that HTML tags, script content, and markup characters appear literally as typed and are never interpreted or executed.
8. WHEN a User opens the Everyone tab or a Direct_Message conversation, THE Chat_Panel SHALL show the most recent stored Chat_Messages for that Channel (for a Direct_Message conversation, only messages between the two Users), up to 50, ordered from oldest to newest by createdAt, or every stored Chat_Message if fewer than 50 exist. The count and the list exclude Thread replies (Requirement 50.3), and the Everyone history is the history of the `general` Topic_Channel.
9. FOR ALL Chat_Messages on the Direct_Message Channel, the set of Users that receive the Chat_Message SHALL be a subset of {sender, recipient} (invariant).
10. IF a User sends a Direct_Message Chat_Message to a recipient who is not a Space_Member of the same Space or whose Space_Member record is banned, THEN THE Chat_Service SHALL reject the Chat_Message without delivering or storing it, and THE Chat_Panel SHALL show an error message stating that the recipient cannot receive messages.
11. IF the Chat_Service fails to store an Everyone or Direct_Message Chat_Message, THEN THE Chat_Service SHALL not deliver the Chat_Message to any recipient, and THE Chat_Panel SHALL show an error message stating that the message was not sent and keep the typed text in the input field.

### Requirement 20: Chat Panel Display

**User Story:** As a visitor, I want messages to show who sent them and when, so that conversations are easy to follow.

#### Acceptance Criteria

1. THE Chat_Panel SHALL show four tabs labeled Nearby, Everyone, Channels, and Direct messages, with exactly one tab selected at any time. The Channels tab lists the Topic_Channels other than `general` (Requirement 48).
2. THE Chat_Panel SHALL show each Chat_Message with the sender's Avatar icon, the sender's User name, the Chat_Message body, and the createdAt timestamp converted to the User's local time zone and displayed in hours and minutes. For a stored Chat_Message it SHALL also show the Reaction chips (Requirement 49), the "N replies" control of a Thread parent (Requirement 50), and the Attachments (Requirement 54).
3. THE Chat_Panel SHALL order the Chat_Messages in each tab by createdAt, with the oldest at the top and the newest at the bottom.
4. WHEN a Chat_Message that is not a Thread reply arrives from another User on a tab that is not selected, or in a Topic_Channel that is not the one shown, THE Chat_Panel SHALL show an unread indicator on that tab (and, on the Channels tab, on that Topic_Channel's list entry) within 1 second, displaying the count of unread Chat_Messages on that tab from 1 to 99 and "99+" for counts above 99.
5. WHEN the User selects a tab that shows an unread indicator, THE Chat_Panel SHALL mark every Chat_Message in that tab as read and remove the tab's unread indicator.
6. WHEN a Direct_Message Chat_Message from another User arrives while the Chat_Panel is closed and no wax-sealed letter notification for that sender is shown or queued, THE Hollowmere_Client SHALL create, within 1 second, one wax-sealed letter notification for that sender that shows the sender's User name and an unread Direct_Message count of 1, and SHALL show or queue that letter and remove it from the screen under the notification rules in Requirement 31.9 to 31.12.
7. WHEN the User activates a wax-sealed letter Direct_Message notification, THE Hollowmere_Client SHALL open the Chat_Panel on the Direct messages tab with the conversation with that letter's sender selected, and SHALL hide the notification.
8. WHEN a Direct_Message Chat_Message from another User arrives while the Chat_Panel is closed and a wax-sealed letter notification for that sender is shown or queued, THE Hollowmere_Client SHALL increase that letter's unread Direct_Message count by 1 within 1 second, keep the letter in its current place on screen or in the queue, create no second letter for that sender, and, if the letter is on screen, restart that letter's 5-second visibility timer from Requirement 31.9.

### Requirement 21: Presence Statuses

**User Story:** As a visitor, I want to set my status, so that others know if I'm free to talk.

#### Acceptance Criteria

1. THE Hollowmere_Client SHALL provide a Status selector reachable from the World in at most 2 clicks, offering exactly 4 Status options: Available, Busy ("In a trance"), Away ("Wandering the halls"), and Do Not Disturb ("Sealed in a coffin").
2. WHEN a User selects a Status in the Status selector, THE World_Server SHALL update that User's Presence status and broadcast the new Status to every User connected to the Space within 1 second of the selection.
3. WHEN a User enters the World from the Seance_Mirror, THE World_Server SHALL set that User's Presence status to Available.
4. THE Hollowmere_Client SHALL show each Status with its Asset_Generator-produced status icon and its haunted label ("In a trance", "Wandering the halls", "Sealed in a coffin"; Available shown as "Available") in the Status selector and in each People_Panel entry.
5. WHILE the Status selector is open, THE Hollowmere_Client SHALL mark the local User's current Status as the selected option.
6. IF the World_Server receives a Status value that is not Available, Busy, Away, or Do Not Disturb, THEN THE World_Server SHALL reject the change, keep the User's previous Status in Presence, and broadcast nothing.
7. IF a User's connection drops and the User reconnects within 10 seconds, THEN THE World_Server SHALL restore the Status the User held before the drop instead of resetting it to Available.

### Requirement 22: People Panel, Locate, Follow, and Message

**User Story:** As a visitor, I want to see everyone in the Space and find or follow them, so that I can reach the person I need.

#### Acceptance Criteria

1. THE People_Panel SHALL list every User connected to the Space, including the local User, with name, Avatar icon, Status icon and haunted Status label, and the name of the Area that contains the User's Avatar, or a label indicating no named Area when the Avatar is outside every Area.
2. THE People_Panel SHALL offer the Locate, Follow, Message, Wave, and Ring actions on every listed User except the local User, the Visit desk action on every listed User who holds a Desk_Claim (Requirement 43.7), and the Knock action on every listed User whose Avatar is inside a Private_Area that does not contain the local Avatar (Requirement 45.7).
3. WHEN a User joins the Space, leaves the Space, changes Status, or moves into a different Area, THE People_Panel SHALL add, remove, or update that User's entry for every connected User within 1 second.
4. WHEN the User activates Locate on a listed User in the same Map, THE World_Renderer SHALL draw a Ghost_Path along the Pathfinder route from the local Avatar to the located User's Avatar within 500 ms, replacing any Ghost_Path that is already shown.
5. WHILE a Ghost_Path is shown, THE World_Renderer SHALL recompute and redraw the Ghost_Path within 200 ms after either the local Avatar or the located User's Avatar moves to a new Tile.
6. WHEN the distance between the local Avatar center and the located User's Avatar center becomes 2 Tiles or less, or the User activates the cancel Locate control or presses Escape, THE World_Renderer SHALL remove the Ghost_Path.
7. IF the Pathfinder finds no route to the located User's Avatar, or the located User leaves the Space, THEN THE World_Renderer SHALL remove the Ghost_Path and THE Hollowmere_Client SHALL show a message stating why Locate stopped.
8. WHEN the User activates Follow on a listed User, THE Movement_Controller SHALL move the local Avatar along a Pathfinder route to a walkable Tile whose center lies within 2 Tiles of the followed User's Avatar center. Each time the followed User's Avatar moves to a new Tile and the local Avatar is more than 2 Tiles away, THE Movement_Controller SHALL compute a new route within 200 ms.
9. WHILE Follow is active and the local Avatar is within 2 Tiles of the followed User's Avatar, THE Movement_Controller SHALL hold the local Avatar in place and keep Follow active.
10. WHEN the User presses a movement key, presses Escape, or activates Stop following while Follow is active, THE Movement_Controller SHALL cancel Follow and stop the local Avatar on its current Tile.
11. IF the followed User leaves the Space, enters a Private_Area, or has no walkable Tile within 2 Tiles that the Pathfinder can reach, THEN THE Movement_Controller SHALL cancel Follow, stop the local Avatar on its current Tile, and THE Hollowmere_Client SHALL show a message stating why Follow stopped.
12. WHEN the User activates Message on a listed User, THE Chat_Panel SHALL open, select the Direct messages tab, and show the Direct_Message conversation with that User, including the most recent 50 stored Chat_Messages between the two Users.

### Requirement 23: Interactive Objects

**User Story:** As a visitor, I want to see which objects I can use and open them with a key, so that the office's furniture does something.

#### Acceptance Criteria

1. THE World_Renderer SHALL draw a ghostly cyan glow on every Interactive_Object in view. The glow SHALL be dimmer and smaller than the strengthened highlight in criterion 2, and it SHALL stay visible while Lights_On_Mode is enabled.
2. WHEN the local Avatar moves onto a Tile within 1 Tile of any Tile an Interactive_Object occupies, THE Interaction_System SHALL do two things within 100 ms: show a "Press X" hint next to the Interactive_Object chosen by the nearest-object rule in criterion 3, and strengthen the highlight on that object only, so that the hint and the strengthened highlight mark exactly the object that pressing X would open. Distance is measured horizontally, vertically, or diagonally, so the 8 surrounding Tiles count.
3. WHEN the User presses X while the "Press X" hint is shown and no object panel is open, THE Interaction_System SHALL open the panel for the nearest Interactive_Object. The nearest object is the one with the smallest distance between the local Avatar's center and the object's center. If two objects are equally near, the object in the Avatar's facing direction wins, and after that the object listed first in the Map_File. An object is in the Avatar's facing direction when the object's center lies within a 90° zone (±45°) centered on the Avatar's facing direction, measured from the Avatar's center.
4. WHEN the local Avatar moves to a Tile more than 1 Tile from every Tile occupied by an Interactive_Object, THE Interaction_System SHALL hide the "Press X" hint and return that object's highlight to the default glow within 100 ms.
5. WHEN the User presses Escape or activates the close control while an object panel is open, THE Interaction_System SHALL close the panel within 200 ms and return keyboard focus to the World so that movement keys move the Avatar again.
6. WHILE a text input field has focus, THE Interaction_System SHALL ignore the X key and leave every object panel unopened.
7. IF the User presses X while an object panel is already open, THEN THE Interaction_System SHALL keep the open panel unchanged and open no second panel.
8. WHILE the "Press X" hint is shown, THE Interaction_System SHALL keep the hint and the strengthened highlight on the Interactive_Object chosen by the nearest-object rule in criterion 3, and SHALL move both to the newly chosen object within 100 ms when a change of the local Avatar's Tile or facing direction changes the chosen object.

### Requirement 24: Cursed Bookshelf Link Object

**User Story:** As a host, I want a bookshelf that opens a website inside the app, so that visitors can view shared links without leaving.

#### Acceptance Criteria

1. WHEN the User opens a Cursed_Bookshelf whose configured URL uses the https scheme, THE Link_Panel SHALL load the web page at the configured URL inside an in-app panel and show the configured URL as text in the panel header.
2. WHILE the Link_Panel is open for a Cursed_Bookshelf with an https URL, THE Link_Panel SHALL show an open-in-new-tab action that, when activated, opens the configured URL in a new browser tab and leaves the Link_Panel open.
3. IF the configured https URL refuses to be embedded, returns a load error, or does not finish loading within 10 seconds of the Link_Panel opening, THEN THE Link_Panel SHALL replace the frame with a message stating that the page cannot be shown inside Hollowmere and SHALL keep the open-in-new-tab action visible.
4. THE Link_Panel SHALL load every embedded page in a sandboxed frame.
5. IF the configured URL is empty, does not use the https scheme, or is longer than 2048 characters, THEN THE Link_Panel SHALL load no page, SHALL show no open-in-new-tab action, and SHALL display a message stating that the bookshelf link is unavailable.
6. WHILE the Link_Panel is open, THE Hollowmere_Client SHALL keep every Proximity_Call and Private_Area_Call the User had when the panel opened connected, with the User's microphone and camera on/off states unchanged.

### Requirement 25: Chalkboard Whiteboard

**User Story:** As a visitor, I want a chalkboard that opens a shared whiteboard, so that a group can sketch ideas together.

#### Acceptance Criteria

1. WHEN the User opens a Chalkboard, THE Whiteboard SHALL display the current shared drawing state bound to that Chalkboard within 2 seconds, and SHALL display no drawing content from any other Chalkboard.
2. WHEN a User of any Role adds a freehand stroke, erases a stroke, or adds a text item of 1 to 500 characters on the Whiteboard, THE Whiteboard SHALL show the change to every other User viewing the same Chalkboard within 500 ms at the 95th percentile on a network round trip of 50 ms or less.
3. WHEN up to 10 Users edit the same Whiteboard concurrently, THE Whiteboard SHALL bring every viewer to the same drawing state within 2 seconds after the last edit is made.
4. FOR ALL sets of concurrent edits applied in any order, every Whiteboard replica SHALL reach the same final state (confluence property).
5. WHEN the last viewer closes a Chalkboard, THE Whiteboard SHALL keep the drawing state so that the next viewer who opens that Chalkboard sees a drawing state identical to the state at close, for the lifetime of the World_Server process.
6. WHILE the Whiteboard is open, THE Hollowmere_Client SHALL keep the User's Proximity_Calls and Private_Area_Call active.
7. IF a User submits a Whiteboard text item that is empty or longer than 500 characters, THEN THE Whiteboard SHALL reject the text item, leave the shared drawing state unchanged, and show the length rule to that User.
8. IF the Hollowmere_Client loses its connection to the World_Server while the Whiteboard is open, THEN THE Whiteboard SHALL show an indicator within 2 seconds stating that changes are not syncing, and SHALL keep the User's unsent edits visible on that User's screen.
9. WHEN the Hollowmere_Client reconnects to the World_Server while the Whiteboard is open, THE Whiteboard SHALL send the User's unsent edits to the World_Server and keep the not-syncing indicator shown.
10. WHEN the World_Server confirms that it has received and merged every unsent edit into the shared drawing state, THE Whiteboard SHALL remove the not-syncing indicator within 500 ms of receiving the confirmation.
11. WHILE the World_Server has not confirmed the merge of every unsent edit, THE Whiteboard SHALL keep the not-syncing indicator shown and keep the unsent edits visible on that User's screen.
12. IF no merge confirmation arrives from the World_Server within 5 seconds of the Whiteboard sending the unsent edits, THEN THE Whiteboard SHALL resend the unconfirmed edits to the World_Server and keep the not-syncing indicator shown.

### Requirement 26: Leaving the World

**User Story:** As a visitor, I want my character to dissolve when I leave and to return where I left off, so that leaving and returning feel seamless.

#### Acceptance Criteria

1. WHEN the World_Server removes a User's Presence because the User left the World, THE World_Renderer SHALL play the dissolve-into-mist effect on that User's Avatar for every remaining User whose camera view contains any part of that Avatar, complete the effect within 1.5 seconds, and then remove the Avatar from the World.
2. WHEN a User leaves the World, THE World_Server SHALL save the Tile position and facing direction the Avatar held at the moment of leaving as the User's last position for that Space, replacing any previously saved last position for that Space, so that Requirement 5.2 places the Avatar there on the User's next entry.
3. WHEN a User leaves the World, THE Media_Service SHALL close every Proximity_Call and Private_Area_Call for that User within 2 seconds, and THE Portrait_Bar of each formerly connected User SHALL remove that User's frame within 1 second after the call closes.
4. WHEN a User activates the leave action or closes the browser tab or window showing the World, THE World_Server SHALL treat the User as having left the World, remove the User's Presence, and broadcast the removal to all Users in the Map within 1 second.
5. IF a User's connection drops and the User does not reconnect within 10 seconds, THEN THE World_Server SHALL treat the User as having left the World, using the Avatar's last authoritative Tile position as the saved last position.
6. IF a User's connection drops and the User reconnects within 10 seconds, THEN THE World_Server SHALL keep the User's Presence and position unchanged and THE World_Renderer SHALL not play the dissolve-into-mist effect.
7. IF the World_Server fails to save the User's last position, THEN THE World_Server SHALL still complete the leave by removing the Presence and closing media per criterion 3, and SHALL keep the previously saved last position, or no saved position if none existed, so that the next entry follows Requirement 5.1 or 5.2.

### Requirement 27: Lights On Mode and Reduced Motion

**User Story:** As a visitor sensitive to darkness or motion, I want a calm mode, so that I can use Hollowmere comfortably.

#### Acceptance Criteria

1. THE Hollowmere_Client SHALL provide an on/off Lights_On_Mode toggle in the settings panel that the User can reach from the World with at most 2 clicks or at most 2 keyboard activations.
2. WHILE Lights_On_Mode is enabled, THE World_Renderer SHALL draw every walkable Tile at no less than 50% of the brightness of the same Tile drawn without darkness or lighting effects, and SHALL draw fog at no more than 30% of the default fog opacity.
3. WHILE Lights_On_Mode is enabled, THE World_Renderer SHALL turn off candle flicker, screen shake, and any effect that changes screen brightness more than 3 times in any 1-second period.
4. WHILE Lights_On_Mode is enabled, THE Hollowmere_Client SHALL turn off jump-scare effects, meaning visual effects that cover more than 25% of the viewport within 200 ms without a User action. THE Audio_Engine SHALL start every sound with a volume fade-in of at least 500 ms from silence.
5. WHEN the Hollowmere_Client starts with no stored Lights_On_Mode choice on the browser and the operating system reports a reduced-motion preference, THE Hollowmere_Client SHALL enable Lights_On_Mode before the loader displays its first frame.
6. WHILE Lights_On_Mode is enabled and the local User is inside a Private_Area, THE World_Renderer SHALL cover every Tile outside that Private_Area with a static dim overlay that has no blur and no animation and that draws each covered Tile at between 50% and 60% of the brightness of the same Tile drawn without darkness or lighting effects.
7. WHEN the User changes the Lights_On_Mode toggle, THE Hollowmere_Client SHALL store the choice on the browser. WHEN the Hollowmere_Client next starts on the same browser, it SHALL apply the stored choice instead of the operating system reduced-motion preference.
8. THE Hollowmere_Client SHALL let the User reach and activate every UI control (buttons, toggles, tabs, panel close controls, list actions, and form fields) with the keyboard alone, using Tab and Shift+Tab to move focus and Enter or Space to activate.
9. WHEN a UI control receives keyboard focus, THE Hollowmere_Client SHALL show a focus indicator at least 2 px thick with a contrast ratio of at least 3:1 against the surrounding background.
10. WHEN the User changes the Lights_On_Mode toggle while in the World, THE World_Renderer and Audio_Engine SHALL apply or remove every Lights_On_Mode effect in criteria 2, 3, 4, and 6 within 1 second, without reloading the page or leaving any Proximity_Call or Private_Area_Call.
11. IF the browser cannot store the Lights_On_Mode choice, THEN THE Hollowmere_Client SHALL keep the current choice for the rest of the session and use the operating system reduced-motion preference on the next start.

### Requirement 28: Sound Defaults

**User Story:** As a visitor, I want no surprise sounds, so that the experience is never jarring.

#### Acceptance Criteria

1. WHEN the Hollowmere_Client starts, THE Audio_Engine SHALL play no ambient audio and no UI sounds until the User turns on the matching sound toggle.
2. THE Audio_Engine SHALL play only sounds synthesized with Web Audio at runtime or audio files produced by the Asset_Generator in the repository's assets directory, and SHALL load no audio from any other source.
3. WHEN the User turns on ambient audio, THE Audio_Engine SHALL raise the ambient audio volume from 0% to its target volume over a duration of 2 to 5 seconds, with no decrease in volume during the fade.
4. THE Audio_Engine SHALL set the default playback volume of ambient audio and of UI sounds to 40% of maximum output volume, and SHALL play no individual ambient or UI sound above 40% of maximum output volume while the default is in effect.
5. THE Hollowmere_Client SHALL provide a separate ambient audio toggle and UI sound toggle in settings, each reachable from the World in at most 2 clicks and each operable by keyboard.
6. WHEN the User turns off ambient audio, THE Audio_Engine SHALL lower the ambient audio volume from its current level to 0% over a duration of 0.5 to 2 seconds and then stop ambient playback.
7. WHEN the User turns off UI sounds, THE Audio_Engine SHALL play no further UI sounds until the User turns UI sounds on again.

### Requirement 29: Art Direction and Asset Generation

**User Story:** As a contest entrant, I want every asset generated by Kiro in the repo with one cohesive style, so that the entry is original and reproducible.

#### Acceptance Criteria

1. THE Asset_Generator SHALL produce every sprite, tile, icon, UI ornament, effect texture, and pre-generated sound file used by Hollowmere from scripts stored in the repository, so that every image and audio file the Hollowmere_Client loads at runtime traces back to one Asset_Generator script.
2. WHEN a developer runs the Asset_Generator command, THE Asset_Generator SHALL write all generated assets into the repository's assets directory and exit with a success code.
3. WHEN a developer runs the Asset_Generator command twice in a row with the same script version, THE Asset_Generator SHALL produce the same set of file names with byte-identical contents both times.
4. THE Asset_Generator SHALL produce every Tile image and every character animation frame at exactly 32×32 pixels, drawn in a top-down three-quarter view.
5. THE Asset_Generator SHALL take every pixel color from the Hollowmere_Palette, defined in the art-direction.md steering file as a fixed list of at most 64 exact RGB values that includes at least one color in each of these families: midnight blue or bruised purple (base), moss or swamp green (nature), bone or parchment (highlights), candle orange (warm/human/active accents), and ghostly cyan (spirit/system/interactive accents), plus office and Halloween décor families (such as light wood, wall, carpet, pumpkin, foliage, autumn, metal, fabric, and glass) of 3 to 4 shades each. Fully transparent pixels are exempt from the palette rule. Semi-transparent pixels SHALL use an RGB value from the Hollowmere_Palette, with only the alpha value varying. Colors produced at runtime by lighting, blending, or Lights_On_Mode are not assets and are exempt.
6. THE Asset_Generator SHALL produce, for each of the 8 Body_Types and for each of the 4 directions (up, down, left, right), an idle animation of 2 to 4 frames and a walk animation of exactly 4 frames.
7. THE Asset_Generator SHALL produce at least 6 outfits, at least 6 headwear options, and at least 6 accessories as layered parts, with each part supplying one 32×32 frame for every Body_Type, direction, and animation frame defined in criterion 6, aligned to the same frame origin as the Body_Type frame.
8. THE Asset_Generator SHALL produce the effects for each of the 6 Auras, the rise-from-grave spawn, the fade-in spawn, and the dissolve-into-mist despawn.
9. THE Asset_Generator SHALL produce custom icons for mic on, mic off, camera on, camera off, screen share, chat, people, map, settings, lock, and each of the 4 Statuses (Available, Busy, Away, Do Not Disturb).
10. THE Hollowmere_Client SHALL load images, audio files, and fonts only from the repository's assets directory and from fonts bundled with the repository, and SHALL make no runtime requests to third-party origins for sprite packs, tilesets, icon libraries, or fonts.
11. WHEN the asset check script runs, THE Asset_Generator SHALL report the file name and color value of every non-transparent pixel color that is not in the Hollowmere_Palette, exit with a failure code if at least one such color exists, and exit with a success code if none exist.
12. IF any Asset_Generator script fails during a run, THEN THE Asset_Generator SHALL report the name of the failing script, exit with a failure code, and leave the previously generated contents of the assets directory unchanged.
13. WHEN the asset check script runs, THE Asset_Generator SHALL report every required asset from criteria 6 through 9 that is missing from the assets directory or whose pixel size is not as specified in criterion 4, and exit with a failure code if at least one exists.
14. THE Asset_Generator SHALL produce, for each wall material of the Hollowmere Office, one Wall_Top_Tile and one Wall_Front_Face_Tile, plus at least one Wall_Decor_Tile, each 32×32 pixels.
15. THE Asset_Generator SHALL produce every Multi_Tile_Object listed in Requirement 6.15 as a set of 32×32 part Tiles named `{object}-{part}`, and SHALL record in the tile index, for each such object, the column and row offset of every part, so that placing the parts at those offsets draws one continuous object.
16. THE Asset_Generator SHALL draw a Drop_Shadow for every furniture object listed in Requirement 6.13 except objects placed on the floor layer (the rug), which lie flat under other furniture and cast no Drop_Shadow, and for every jack-o'-lantern, candle, cauldron coffee pot, ghost plush, tombstone, and autumn tree, using the `void-black` Hollowmere_Palette color at an alpha value from 64 to 96 out of 255, on the Tiles of that object that lie on its bottom row or right column.

### Requirement 30: Atmosphere with a Function

**User Story:** As a judge, I want every spooky effect to tell me something, so that the theme makes the UI clearer.

#### Acceptance Criteria

1. WHILE Lights_On_Mode is disabled, THE World_Renderer SHALL render every Tile that lies outside the light radius of every light source at no more than 40% of the Tile's full-brightness luminance. A Tile lies inside a light radius when it is within 2 Tiles of a candle, lantern, jack-o'-lantern, or Avatar Aura light source, inside a Ceiling_Lit_Area, or inside an outdoor Area lit by moonlight. Tiles inside a light radius, including non-walkable Tiles such as walls and furniture, are lit and are not subject to this 40% cap.
2. WHILE Lights_On_Mode is disabled, THE World_Renderer SHALL render every walkable Tile within 2 Tiles of a candle, lantern, jack-o'-lantern, or Avatar Aura light source, every walkable Tile in a Ceiling_Lit_Area, and every walkable Tile in an outdoor Area lit by moonlight, at no less than 70% of the Tile's full-brightness luminance.
3. WHILE Lights_On_Mode is disabled, THE World_Renderer SHALL render these effects in the Atmosphere layer: fog that drifts continuously, dust particles in indoor Areas, embers near candles and jack-o'-lanterns, bats, rain in the Pumpkin Patch Area, and flickering candles. All of these effects SHALL stay within the frame rate target in Requirement 32.1.
4. WHILE Lights_On_Mode is enabled, THE World_Renderer SHALL apply the brightness, fog, and flicker reductions defined in Requirement 27.2 and Requirement 27.3 in place of the darkness and effects in criteria 1 to 3 of this requirement.
5. THE Hollowmere_Client SHALL use candle orange, as defined in the Hollowmere_Palette in Requirement 29.5, in UI indicators and overlays only for human or active state: the Active_Speaker candle flame, the Active_Speaker frame glow in the Portrait_Bar, and the local Avatar highlight. This rule covers UI indicators and overlays only; environment light-source art such as candles, lanterns, jack-o'-lanterns, and string lights is exempt.
6. THE Hollowmere_Client SHALL use ghostly cyan, as defined in the Hollowmere_Palette in Requirement 29.5, in UI indicators and overlays only for system or interactive state: the Interactive_Object glow, the Interaction_System highlight and "Press X" hint, and the Ghost_Path. This rule covers UI indicators and overlays only; Avatar art and Aura effects, such as ghost bodies and cold mist, are exempt.
7. THE Hollowmere_Client SHALL map each P0 spooky element to exactly one UI meaning, and SHALL show each element only while that meaning applies: the candle flame over an Avatar and the glowing Portrait_Bar frame only for an Active_Speaker; the darkened, fog-blurred map only while the local User is inside a Private_Area; the faint object glow only on Interactive_Objects; and the Ghost_Path only while the local User has an active Locate on another User.
8. THE README SHALL contain one entry for each of the 4 spooky elements listed in criterion 7 of this requirement. Each entry SHALL name the element, the UI meaning it carries, and the Lights_On_Mode form of that element.
9. THE World_Renderer SHALL treat every Area of the Hollowmere Office Template except the Pumpkin Patch as a Ceiling_Lit_Area, and SHALL treat the Pumpkin Patch as an outdoor Area lit by moonlight.

### Requirement 31: Haunted UI Chrome

**User Story:** As a visitor, I want the panels and buttons to match the bright haunted office, so that the UI feels like part of the world.

#### Acceptance Criteria

1. THE Hollowmere_Client SHALL render every panel (Chat_Panel, People_Panel, Members_Panel, Link_Panel, Whiteboard panel, settings panel, Avatar_Customizer, and Seance_Mirror) with a parchment-textured content area, a dark wood border on all 4 sides, and an iron ornament on each of the 4 corners, using only textures produced by the Asset_Generator.
2. THE Hollowmere_Client SHALL render the primary button of each screen and panel (the single action that advances or confirms, such as save on the Avatar_Customizer, join on the Seance_Mirror, and send on the Chat_Panel) as a wax-seal graphic produced by the Asset_Generator, with the button label or icon drawn on the seal.
3. THE Hollowmere_Client SHALL render every non-primary button without the wax-seal graphic, so that each screen and panel shows at most 1 wax-seal button.
4. IF a primary button is disabled, THEN THE Hollowmere_Client SHALL render the wax seal in a desaturated state that differs from the enabled state, ignore pointer and keyboard activation of that button, and expose the disabled state to assistive technology.
5. THE Hollowmere_Client SHALL render headings (panel titles and screen titles) in a gothic display font and body text in a serif or sans-serif body font of at least 14 px, with both fonts loaded from font files bundled with the repository under an open font license whose license file is included in the repository.
6. IF a bundled font fails to load, THEN THE Hollowmere_Client SHALL render the affected text in a generic serif or sans-serif system fallback font at the same size, without blocking entry to the World.
7. THE Hollowmere_Client SHALL render body text with a contrast ratio of at least 4.5:1 against its background and heading text of 24 px or larger with a contrast ratio of at least 3:1 against its background, measured by the WCAG 2.1 relative luminance formula, including while Lights_On_Mode is enabled.
8. WHEN the Hollowmere_Client shows a notification, THE Hollowmere_Client SHALL display it as a wax-sealed letter graphic produced by the Asset_Generator that contains the notification text.
9. WHEN a wax-sealed letter notification appears on screen, THE Hollowmere_Client SHALL keep the notification visible for at least 5 seconds (30 seconds for a Ring_Letter, Requirement 46.4) and remove it automatically 5 seconds (30 seconds for a Ring_Letter) after it appeared, or 5 seconds after its timer was last restarted under Requirement 20.8, unless the User dismisses it earlier by clicking it or by pressing Escape while it has focus.
10. THE Hollowmere_Client SHALL show at most 3 wax-sealed letter notifications on screen at once.
11. IF a wax-sealed letter notification arrives while 3 notifications are on screen, THEN THE Hollowmere_Client SHALL place the new notification at the end of a first-in, first-out queue and SHALL remove no on-screen notification to make room for it.
12. WHEN an on-screen wax-sealed letter notification is removed or dismissed and the queue from criterion 11 is not empty, THE Hollowmere_Client SHALL show the notification at the front of the queue within 500 ms and remove it from the queue.

### Requirement 32: Performance

**User Story:** As a judge, I want the World to stay smooth with a crowd, so that the demo holds up with many people.

#### Acceptance Criteria

1. WHILE 25 Users are present on the same Map, with Lights_On_Mode disabled, all Atmosphere effects enabled, and the camera following the local Avatar, THE World_Renderer SHALL maintain an average frame rate of at least 60 fps on a Mid_Range_Laptop, with fewer than 5% of frames taking longer than 33 ms, measured over a continuous 60-second run.
2. WHILE 25 Users are each sending at least one movement request per second on the same Map and every client has a network round trip of 50 ms or less, THE World_Server SHALL deliver each position update to the other Users with a latency under 150 ms at the 95th percentile, measured over a continuous 60-second run.
3. WHEN a visitor with an empty browser cache opens a valid Invite_Link on a Mid_Range_Laptop over a 25 Mbps connection with a network round trip of 50 ms or less, THE Hollowmere_Client SHALL show the Avatar_Customizer within 5 seconds of the navigation start.
4. WHEN a visitor opens a valid Invite_Link, enters a name, accepts the preselected Avatar_Config, accepts the default Seance_Mirror device settings, and walks toward another User who is Available and standing within 10 Tiles of the Spawn_Area outside any Private_Area, THE Hollowmere_Client SHALL reach an open Proximity_Call with that User within 60 seconds of opening the Invite_Link, on a Mid_Range_Laptop over a 25 Mbps connection.
5. WHEN the number of Users connected to the local User through Proximity_Calls or a Private_Area_Call rises above 8, THE Hollowmere_Client SHALL request remote camera video at no more than 320×180 pixels for every connected User within 2 seconds (Screen_Share video is exempt and is never reduced, Requirement 52.9, and Screen_Shares do not add to the count of connected Users), so that the frame rate target in Requirement 32.1 holds.
6. WHEN the number of Users connected to the local User through Proximity_Calls or a Private_Area_Call drops to 6 or fewer after a reduction under Requirement 32.5, THE Hollowmere_Client SHALL restore the remote video resolution in use before the reduction within 5 seconds.
7. IF a request to change remote video resolution under Requirement 32.5 or 32.6 fails, THEN THE Hollowmere_Client SHALL keep the current resolution and retry the request after 1 second, 2 seconds, and 4 seconds, and then every 15 seconds until the change succeeds. Before each retry it SHALL re-check whether the number of connected Users still calls for that change, and SHALL stop retrying as soon as it no longer does.
8. WHILE remote video is reduced under Requirement 32.5 and the number of Users connected to the local User through Proximity_Calls or a Private_Area_Call is 7 or 8, THE Hollowmere_Client SHALL keep the reduced resolution.

### Requirement 33: Mobile Basic Mode

**User Story:** As a visitor on a phone, I want to view the World in a basic mode, so that I can still drop in.

#### Acceptance Criteria

1. WHERE the Hollowmere_Client starts on a device whose browser reports touch input and no mouse or trackpad pointer, and whose viewport width at load is less than 768 CSS pixels, THE Hollowmere_Client SHALL load basic mode, which shows the World, the Chat_Panel, the People_Panel, and the reaction picker, with the Chat_Panel and the People_Panel each opened by a single tap from the World, and which shows no screen share control, no Screen_Share frame (Requirement 52.12), and no Members_Panel.
2. WHERE the Hollowmere_Client starts on a device that has a mouse or trackpad pointer, or whose viewport width at load is 768 CSS pixels or more, THE Hollowmere_Client SHALL load the standard mode instead of basic mode.
3. WHERE basic mode is active, THE Hollowmere_Client SHALL keep basic mode for the rest of the page session, including after viewport resizes or orientation changes, and SHALL re-evaluate the mode only when the page is reloaded.
4. WHERE basic mode is active, WHEN the User taps a reachable walkable Tile, THE Movement_Controller SHALL move the Avatar along the Pathfinder route to that Tile one Tile at a time with the walk animation, following the same route rules as Requirement 10.1 and 10.2.
5. WHERE basic mode is active, IF the User taps a Collision_Tile or an unreachable Tile, THEN THE Movement_Controller SHALL keep the Avatar in place and show the invalid-target marker on the tapped Tile, as in Requirement 10.3.
6. WHERE basic mode is active, THE World_Renderer SHALL render no more than 50% of the Atmosphere particles (fog, dust, embers, bats, and rain particles) that the standard mode renders for the same Map view and the same Atmosphere settings.

### Requirement 34: Submission Packaging

**User Story:** As a contest entrant, I want the repo to meet submission rules, so that the entry is eligible.

#### Acceptance Criteria

1. THE Repository SHALL include at its root exactly one license file named LICENSE, LICENSE.md, or LICENSE.txt that contains the unmodified full text of one license on the OSI-approved license list.
2. THE Repository SHALL include at its root a README file named README.md that names the license used in the license file from Requirement 34.1.
3. THE README SHALL include a section explaining the haunted UI choices that lists each spooky element in Requirement 30.7 together with the UI meaning it carries, in the form required by Requirement 30.8.
4. THE README SHALL include a section on running the Asset_Generator that gives the exact command to run, the directory the generated assets are written to, and the command for the asset check script from Requirement 29.11.
5. THE README SHALL include a section on local setup that lists the required runtimes with minimum versions, the exact install command, the exact commands to start the World_Server and the Hollowmere_Client locally, and the local URL at which the Hollowmere_Client opens.
6. WHEN a developer runs the README's install and start commands in order on a fresh clone of the Repository, THE World_Server and THE Hollowmere_Client SHALL start without errors and the Hollowmere_Client SHALL load the loader screen at the stated local URL within 120 seconds of the start command.
7. THE Repository SHALL include the files product.md, art-direction.md, tech.md, and structure.md in the .kiro/steering directory at the Repository root, and each file SHALL contain at least one non-empty heading and at least one paragraph of text.
8. THE Repository SHALL track the .kiro directory, including .kiro/steering and .kiro/specs, in version control, and no ignore rule SHALL exclude any file under .kiro.
9. THE Hollowmere_Client and THE World_Server SHALL be deployed at a public https URL that a judge can open in a current desktop Chrome, Edge, or Firefox browser without installing any software.
10. THE README SHALL state the public https URL of the deployment from criterion 9.
11. THE Repository SHALL include under .kiro/hooks a Kiro agent hook that runs the Asset_Generator command when an Asset_Generator script file is changed.
12. THE Repository SHALL include under .kiro/hooks a Kiro agent hook that runs the test suite when a source file is saved.
13. THE submission SHALL include a demo video lasting between 2 minutes 30 seconds and 3 minutes 30 seconds that follows the demo script in the product.md steering file.
14. THE submission SHALL include a written summary of how Kiro was used to build Hollowmere, covering specs, steering files, and agent hooks.
15. THE README SHALL link to the demo video from criterion 13 and to the written summary from criterion 14.

## P1 Additions (Requirements 35–56)

Requirements 35 to 41 define the Role hierarchy, the server-side Permission model, and the Space administration that depends on it. Requirements 42 and 43 add claimable Desks. Requirements 44 to 47 add quick interactions. Requirements 48 to 51 add workplace chat, and Requirement 54 adds optional file attachments. Requirements 52 and 53 add screen sharing. Requirements 55 and 56 cover generated assets and rate limits.

The permission table below is the single source of truth for what each Role may do. A Role holds a Permission when the Role's rank is at or above the Permission's minimum Role (Owner 3, Admin 2, Member 1, Guest 0).

| Permission | Covers | Minimum Role |
|---|---|---|
| `chat.send` | Nearby, Everyone, Topic_Channel, and Direct_Message messages and Thread replies | Guest |
| `chat.react` | Reactions on stored Chat_Messages | Guest |
| `chat.deleteOwn` | Deleting the User's own stored Chat_Messages | Guest |
| `world.interact` | Wave, Knock, Ring, and World reactions | Guest |
| `media.publish` | Publishing microphone and camera | Guest |
| `channel.join` | Joining, leaving, and reading Topic_Channels | Guest |
| `channel.create` | Creating a Topic_Channel | Member |
| `attachment.upload` | Uploading an Attachment (optional feature) | Member |
| `desk.claim` | Claiming, moving, and releasing the User's own Desk_Claim | Member |
| `screen.share` | Publishing a Screen_Share | Member |
| `channel.archive` | Archiving a Topic_Channel | Admin |
| `message.deleteAny` | Deleting another User's Everyone or Topic_Channel Chat_Message | Admin |
| `desk.assign` | Assigning or clearing any Desk | Admin |
| `members.view` | Opening the Members_Panel and reading the member list | Admin |
| `members.moderate` | Role changes, kick, ban, and unban, each subject to the targeting rules of Requirements 37 to 39 | Admin |
| `space.settings` | Renaming the Space and replacing the Invite_Code | Admin |

Existing P0 capabilities that Requirement 35 does not list (Whiteboard editing, opening the Link_Panel, Status changes, movement, Locate, Follow, and Avatar changes) stay available to every Role.

### Requirement 35: Server-Side Permission Model

**User Story:** As a Space owner, I want every privileged action checked on the server from the stored Role, so that no client can grant itself powers by editing its own requests.

#### Acceptance Criteria

1. THE Permission_Service SHALL decide every authorization using the Space_Member record that the server loads for the session's User, and SHALL ignore any Role, User id, or permission claim sent by the Hollowmere_Client.
2. THE Permission_Service SHALL grant a Permission to a Role exactly when the Role's rank is at or above the Permission's minimum Role in the permission table, so that a lower Role never holds a Permission that a higher Role lacks (monotonicity).
3. WHEN a User whose Space_Member record is missing or has the banned flag set sends any request for that Space, THE Permission_Service SHALL deny the request with the "Access denied" response of Requirement 1.4 and SHALL change no state.
4. IF a World_Server message is denied for lack of a Permission, THEN THE World_Server SHALL change no state, broadcast nothing, and send the requesting session one `action:denied` message with reason `forbidden` and the message "You do not have permission to do that."
5. IF an HTTP request for a Space resource comes from a session whose User holds the Space_Member record but lacks the Permission, THEN THE server SHALL answer 403 with the same message as criterion 4, and IF the request has no valid session, THEN THE server SHALL answer 401 with the existing no-session message.
6. IF a request is denied for lack of a Permission, THEN THE Permission_Service SHALL return a response that is identical for every target of the request, so that the response does not reveal whether the target User, Desk, Topic_Channel, message, or Attachment exists or what Role the target holds.
7. WHEN a Space_Member's Role or banned flag changes, THE World_Server SHALL apply the new Role to that User's next message before it evaluates that message, in every session the User has open.
8. THE Hollowmere_Client SHALL hide or disable controls for Permissions that the local User's Role lacks, and THE server SHALL deny the matching requests regardless of what the Hollowmere_Client shows.
9. FOR ALL Roles r1 and r2 where r1 ranks at or below r2 and FOR ALL Permissions p, IF r1 holds p THEN r2 SHALL hold p (monotonicity property).
10. THE World_Server SHALL send each session its Role in a `role` message within 1 second of the session's join and after every Role change that concerns its User.

### Requirement 36: Members Panel

**User Story:** As an Owner or Admin, I want a panel that lists everyone in the Space with their role and online state, so that I can run the Space.

#### Acceptance Criteria

1. WHERE the local User's Role holds `members.view`, THE Hollowmere_Client SHALL offer a Members_Panel control reachable from the World with at most 2 clicks or 2 keyboard activations.
2. WHILE the local User's Role lacks `members.view`, THE Hollowmere_Client SHALL show no Members_Panel control, and THE server SHALL answer a member-list request from that User under Requirement 35.5.
3. WHEN the Members_Panel opens, THE Space_Service SHALL return every Space_Member of the Space from the database, including Users who are offline and Users who are banned, each with User id, display name, Role, banned flag, online state (true while the User has a Presence), and Desk id (or none), and THE Members_Panel SHALL list them within 2 seconds on a network round trip of 50 ms or less.
4. THE Members_Panel SHALL list members who are not banned first, ordered by Role rank from Owner to Guest and then by display name, and SHALL list banned members in a separate Banned section. A member with no display name SHALL be shown as "Unnamed visitor".
5. WHEN a User joins or leaves the World, or when any Role, banned flag, or Desk_Claim of any member changes, while the Members_Panel is open, THE World_Server SHALL send `members:changed` to the sessions of Users who hold `members.view` only, and THE Members_Panel SHALL refresh within 2 seconds.
6. THE Members_Panel SHALL offer, on each row, only the actions that the local User's Role permits for that row's Role under Requirements 37 to 39 and 42, and SHALL offer no action on the local User's own row.
7. IF the member list cannot be loaded, THEN THE Members_Panel SHALL show a message stating that the member list could not be loaded and a retry action.
8. THE Members_Panel SHALL be operable with the keyboard alone and SHALL follow the contrast and focus rules of Requirements 27.8, 27.9, and 31.7.
9. WHILE the Members_Panel is open, THE Hollowmere_Client SHALL keep every Proximity_Call and Private_Area_Call that was open when the panel opened connected.

### Requirement 37: Role Changes

**User Story:** As an Owner or Admin, I want to promote and demote people, so that trusted members can help run the Space.

#### Acceptance Criteria

1. WHEN the Owner requests that another Space_Member's Role become Admin, Member, or Guest, THE Permission_Service SHALL accept the request.
2. WHEN an Admin requests that a Member or Guest become a Member or Guest, THE Permission_Service SHALL accept the request.
3. IF an Admin requests a Role change for an Admin or the Owner, or requests the Admin Role for anyone, THEN THE Permission_Service SHALL deny the request under Requirement 35.4.
4. IF a User requests a Role change for the User's own Space_Member record, THEN THE Permission_Service SHALL deny the request under Requirement 35.4.
5. IF a request names the Owner Role as the new Role or names the Owner as the target, THEN THE Permission_Service SHALL deny the request under Requirement 35.4, so that ownership never transfers and the Space keeps exactly one Owner.
6. IF a Member or Guest requests a Role change, THEN THE Permission_Service SHALL deny the request under Requirement 35.4.
7. WHEN the Space_Service accepts a Role change, THE Space_Service SHALL re-read the actor's and the target's Space_Member records inside the same transaction that stores the new Role and its Moderation_Event, SHALL re-check the rules of criteria 1 to 6 against the re-read records, and SHALL store nothing if the check or any write fails.
8. WHEN a Role change is accepted and the target has a session, THE World_Server SHALL send the target a `role` message within 1 second, and THE Media_Service SHALL update the target's screen-share permission within 2 seconds under Requirement 52.8.
9. WHEN a Role change makes a Space_Member a Guest, THE Space_Service SHALL clear that member's Desk_Claim in the same transaction.
10. WHEN a Role change is accepted for a target with no session, THE Space_Service SHALL store the new Role, which applies when the target next joins.
11. FOR ALL rosters that hold exactly one Owner and FOR ALL sequences of Role-change requests, THE Permission_Service SHALL leave the roster with exactly one Owner after every request, accepted or denied (invariant).
12. WHEN a Role change is accepted, THE World_Server SHALL send `members:changed` under Requirement 36.5 and no other session SHALL learn the change except through its own Role-dependent behavior.

### Requirement 38: Kick

**User Story:** As an Owner or Admin, I want to remove someone from the World right now, so that I can stop disruptive behavior at once.

#### Acceptance Criteria

1. WHEN the Owner kicks an Admin, Member, or Guest, or an Admin kicks a Member or Guest, and the target has a Presence, THE World_Server SHALL send every session of the target a `session:ended` message with reason `kicked`, close those sessions within 1 second, and remove the target's Presence through the leave flow of Requirement 26, including saving the last position.
2. WHEN a kick is accepted, THE Media_Service SHALL remove the target from the LiveKit room and close every call of the target within 2 seconds.
3. WHEN a kick is accepted, THE Space_Service SHALL leave the target's Role and banned flag unchanged and SHALL clear the target's Desk_Claim, so that the target can rejoin through the current Invite_Link at once.
4. IF the target is the actor, the Owner, or a User whose Role ranks at or above the actor's Role, THEN THE Permission_Service SHALL deny the request under Requirement 35.4.
5. IF the target has no Presence, THEN THE World_Server SHALL send the actor `action:denied` with reason `not_found` and the message "That person is not in the World.", and SHALL change no state.
6. WHEN the Hollowmere_Client receives `session:ended` with reason `kicked`, THE Hollowmere_Client SHALL stop all automatic reconnection, close the World, and show a message stating that a Space admin removed the User and that the Invite_Link can be opened again, with an action that restarts the arrival from the Invite_Link.
7. WHEN a kick is accepted, THE Space_Service SHALL write a Moderation_Event of kind `KICK` under Requirement 41.
8. FOR ALL pairs of Roles (actor, target), THE Permission_Service SHALL accept a kick exactly when the actor's Role holds `members.moderate`, the target's Role ranks strictly below the actor's Role, and the target is not the actor (targeting property).

### Requirement 39: Ban and Unban

**User Story:** As an Owner or Admin, I want to ban someone and keep them out until I lift the ban, so that removed people cannot return through the link.

#### Acceptance Criteria

1. WHEN a permitted actor bans a Space_Member, whether the target is online or offline, THE Space_Service SHALL set the target's banned flag, clear the target's Desk_Claim, and write a Moderation_Event of kind `BAN` in one transaction.
2. WHEN a ban is accepted and the target has a Presence, THE World_Server SHALL send every session of the target a `session:ended` message with reason `banned`, close those sessions within 1 second, and THE Media_Service SHALL remove the target from the LiveKit room within 2 seconds.
3. WHILE a Space_Member's banned flag is set, THE Media_Service SHALL remove that User's identity from the Space's LiveKit room each time the room's participant list shows it, and THE World_Server SHALL reject every join for that User with the "Access denied" response of Requirement 1.4.
4. WHEN the Hollowmere_Client receives `session:ended` with reason `banned`, THE Hollowmere_Client SHALL stop all automatic reconnection and show the access-denied message of Requirement 1.4 without showing the Avatar_Customizer.
5. WHEN a permitted actor unbans a banned Space_Member, THE Space_Service SHALL clear the banned flag, keep the member's Role unchanged, leave the Desk_Claim cleared, and write a Moderation_Event of kind `UNBAN`, after which the member can join through the current Invite_Link.
6. THE Permission_Service SHALL apply the targeting rule of Requirement 38.8 to ban and to unban, using the Role stored in the target's Space_Member record, so that only the Owner can ban or unban an Admin and nobody can ban or unban the Owner or themselves.
7. IF a ban request names a Space_Member who is already banned, or an unban request names a Space_Member who is not banned, THEN THE Space_Service SHALL change no state, write no Moderation_Event, and report success to the actor.
8. THE Members_Panel SHALL show each banned member in the Banned section with an Unban action for actors who may unban that member.
9. IF a banned User sends an HTTP request for the Space, THEN THE server SHALL answer 403 with the access-denied message and SHALL return no Space data.

### Requirement 40: Space Settings and Invite Rotation

**User Story:** As an Owner or Admin, I want to rename the Space and replace the invite link, so that I can keep the Space tidy and cut off an old link that leaked.

#### Acceptance Criteria

1. WHEN an actor whose Role holds `space.settings` submits a new Space name, THE Space_Service SHALL validate it with the Space name rule of Requirement 2.5, store the trimmed name and a Moderation_Event of kind `SPACE_RENAME` in one transaction, and THE World_Server SHALL broadcast `space:renamed` with the new name to every connected session within 1 second.
2. IF the new Space name is empty, contains only whitespace, or is longer than 64 characters after trimming, THEN THE Space_Service SHALL reject the request with the 1-to-64-character rule message and SHALL keep the stored name unchanged.
3. WHEN an actor whose Role holds `space.settings` requests a fresh invite link, THE Space_Service SHALL generate a new Invite_Code of 16 cryptographically random bytes encoded as 22 base64url characters, SHALL ensure that it differs from the current Invite_Code of every Space, SHALL store it with a Moderation_Event of kind `INVITE_ROTATE` in one transaction, and SHALL return the new Invite_Link to the requesting session only.
4. WHEN a visitor opens or posts a join request for an Invite_Link whose Invite_Code is not the current Invite_Code of any Space, THE Session_Service SHALL return the same Space-not-found response as for an unknown Space (Requirement 1.3), SHALL issue no session, and SHALL create no Space_Member record. This applies to the replaced Invite_Code for every visitor, including existing Space_Members.
5. WHEN an Invite_Code is replaced, THE World_Server SHALL leave every connected session, every session inside the 10-second reconnection window, and every Space_Member record unchanged.
6. FOR ALL sets of Spaces and every rotation of one Space's Invite_Code, THE Space_Service SHALL resolve the new Invite_Code to that Space and the replaced Invite_Code to no Space, and SHALL leave the resolution of every other Space's Invite_Code unchanged (invite rotation property).
7. THE Members_Panel SHALL show the Space name field, the current Invite_Link as an absolute URL, a copy button that places that URL on the clipboard and shows a "Copied" confirmation within 500 ms, and a "Generate fresh invite link" action that asks the actor to confirm that the old link stops working before it sends the request.
8. IF the browser blocks clipboard access, THEN THE Members_Panel SHALL select the invite link text and show a message asking the actor to copy it manually.
9. WHEN the database migration for Invite_Codes runs, THE Space_Service SHALL give every existing Space an Invite_Code equal to its Space id, so that every Invite_Link issued before the migration keeps working until it is replaced.
10. THE Space_Service SHALL return the current Invite_Link and name only to a session whose Role holds `space.settings`.

### Requirement 41: Moderation Events

**User Story:** As an Owner, I want a record of moderation actions, so that I can see who changed what.

#### Acceptance Criteria

1. WHEN a Role change, kick, ban, unban, Space rename, Invite_Code replacement, Desk assignment or clearing by an actor other than the Desk's owner, deletion of another User's Chat_Message, or Topic_Channel archive is accepted, THE Space_Service SHALL store a Moderation_Event with id, spaceId, actorId, targetId (empty when none), kind, detail, and createdAt.
2. THE Space_Service SHALL write the Moderation_Event in the same transaction as the state change it describes, so that a failed audit write rolls back the state change.
3. IF the Moderation_Event write fails for a kick, which changes only the Desk_Claim and the connection, THEN THE World_Server SHALL still complete the kick and SHALL log the failure.
4. THE Space_Service SHALL keep the `detail` of a Moderation_Event free of Chat_Message bodies and Invite_Codes, and SHALL keep only the old and new Role for a Role change and the old and new name for a rename.
5. WHEN a Space is deleted, THE Space_Service SHALL delete its Moderation_Events.

### Requirement 42: Claimable Desks

**User Story:** As a member, I want to claim a desk in the office, so that my teammates know where to find me.

#### Acceptance Criteria

1. THE Hollowmere Office Template SHALL contain one Desk MapObject for every desk placed in the Open Office and the Focus Room (10 in the Open Office and 1 in the Focus Room), and SHALL contain no Desk MapObject anywhere else, including the reading desk in The Library.
2. THE Template SHALL give each Desk a unique id, a rectangle that covers exactly the Tiles the desk occupies, the property `area` naming the Area that contains it, and the properties `seatCol` and `seatRow` naming its Seat_Tile, which is the walkable Tile directly below one of the Desk's Tiles that holds that desk's office chair.
3. WHEN a Map_File contains a Desk MapObject, THE Map_Loader SHALL accept it only if its rectangle lies inside the Map bounds (Requirement 7.5), its `seatCol` and `seatRow` are integers inside the Map bounds that name a walkable Tile within 1 Tile of the rectangle, and its id differs from the id of every other Desk, and otherwise SHALL return an error naming the file and the failing MapObject and no Map.
4. THE Map_Loader SHALL accept a Map_File that contains no Desk MapObject, so that every earlier Map_File stays valid.
5. FOR ALL valid Maps that contain Desk MapObjects, printing then parsing then printing SHALL produce a Map_File byte-identical to the first printed Map_File, and parsing the printed file SHALL produce a Map equal to the original in every Desk's id, rectangle, and Seat_Tile (round-trip property).
6. WHEN a User whose Role holds `desk.claim` claims a Desk that has no Desk_Claim, THE World_Server SHALL create a Desk_Claim for that User and Desk. IF the User already holds a Desk_Claim, THEN THE World_Server SHALL release it in the same step, so that a User never holds two claims.
7. IF a User claims a Desk that another User holds, THEN THE World_Server SHALL change no claim and send `action:denied` with reason `conflict` and the message "That desk is already claimed.". IF a request names a Desk id that the Map does not contain, THEN THE World_Server SHALL send reason `invalid`.
8. WHEN a User releases the User's Desk_Claim, THE World_Server SHALL remove it. IF the User holds no claim, THEN THE World_Server SHALL change nothing and report success.
9. WHEN an actor whose Role holds `desk.assign` assigns a Desk to a Space_Member who is not banned and whose Role holds `desk.claim`, THE Space_Service SHALL replace any Desk_Claim on that Desk and any Desk_Claim of the assignee with the new claim, in one transaction with a Moderation_Event of kind `DESK_ASSIGN`. WHEN the actor clears a claimed Desk, THE Space_Service SHALL remove the claim with a Moderation_Event of kind `DESK_CLEAR`.
10. WHEN an assignment or clearing removes the claim of a User who is online, THE Hollowmere_Client of that User SHALL show a wax-sealed letter that names the Desk's Area and states that the desk was assigned elsewhere or cleared, within 1 second.
11. IF an assignment names a Guest, a banned member, or a User who is not a Space_Member, THEN THE World_Server SHALL send reason `invalid` and change no claim.
12. THE Space_Service SHALL store Desk_Claims per Space with at most one claim per Desk and at most one claim per Space_Member, and THE World_Server SHALL load them when a room starts and keep one `desks` entry per claimed Desk in the synchronized room state, so that a User who joins later receives every claim with the initial state (Requirement 11.5).
13. WHEN a Desk_Claim is removed by release, assignment elsewhere, clearing, kick, ban, or demotion to Guest, THE World_Server SHALL remove that Desk's entry from the room state, so that every Hollowmere_Client stops drawing the Name_Plate within 1 second.
14. IF a stored Desk_Claim names a Desk id that the Space's Map does not contain, THEN THE World_Server SHALL ignore the claim and show no Name_Plate for it.
15. WHEN the server starts, THE Space_Service SHALL add the Template's Desk MapObjects to the stored Map of every Space created from the Hollowmere Office Template whose Map has no Desk MapObject, SHALL change no Tile or other MapObject, and SHALL leave a Map that already has Desk MapObjects unchanged (idempotent).
16. FOR ALL sequences of claim, release, assign, and clear operations, THE World_Server SHALL keep at most one Desk_Claim per Space_Member and at most one Desk_Claim per Desk (invariant).

### Requirement 43: Desk Arrival, Name Plates, and Desk Navigation

**User Story:** As a member, I want to arrive at my desk, see names on desks, and find colleagues by their desks, so that the office feels like a real workplace.

#### Acceptance Criteria

1. WHEN a User who holds a Desk_Claim enters the World with a new Presence, THE World_Server SHALL choose the arrival Tile in this order: the current Tile of a live session of the same User that this entry replaces (the existing rule for a User who enters twice), otherwise the Seat_Tile of the User's Desk, otherwise the saved last position (Requirement 5.2), otherwise a Pumpkin Patch Tile (Requirement 5.1).
2. IF the Seat_Tile is a Collision_Tile or lies outside the Map bounds, THEN THE World_Server SHALL skip it and use the next Tile in the order of criterion 1.
3. WHEN an Avatar spawns on a Seat_Tile, THE World_Renderer SHALL play the fade-in effect (Requirement 5.5) and SHALL NOT play the rise-from-grave effect.
4. THE World_Renderer SHALL draw one Name_Plate above each claimed Desk, centered on the Desk's rectangle, showing the owner's display name in the bundled body font at 8 world pixels (16 screen pixels at the 2× zoom) in `void-black` on the `parchment` plate face, with a contrast ratio of at least 4.5:1. The plate SHALL be at most 64 world pixels wide, SHALL shorten a longer name with an ellipsis, and SHALL show "Unnamed visitor" for an owner without a display name.
5. WHEN a Desk's owner saves a changed display name, THE World_Server SHALL update that Desk's entry in the room state, and THE World_Renderer SHALL show the new name on the Name_Plate for every User in the Space within 1 second.
6. WHILE the local User holds a Desk_Claim, THE Hollowmere_Client SHALL show a "Go to my desk" control in the World chrome. WHEN the User activates it, THE Movement_Controller SHALL route the local Avatar to the Seat_Tile with the click-to-move behavior of Requirements 10.1 and 10.2, cancel any active Follow or Locate route, and show a message stating that the desk cannot be reached IF the Pathfinder returns no route. IF the Avatar already stands on the Seat_Tile, THEN THE Movement_Controller SHALL do nothing.
7. WHEN the User activates Visit desk on a listed User who holds a Desk_Claim and is on the same Map, THE Movement_Controller SHALL route the local Avatar to the walkable Tile, other than the Seat_Tile, that is 4-directionally adjacent to a Tile of that Desk or to its Seat_Tile and has the shortest Pathfinder route from the local Avatar, and THE Hollowmere_Client SHALL show a message stating that the desk cannot be reached IF no such Tile has a route. THE People_Panel SHALL show no Visit desk action for a User who holds no Desk_Claim.
8. WHILE the local Avatar is within 1 Tile of a Desk and the local User's Role holds `desk.claim`, THE Hollowmere_Client SHALL show one desk action chip in the World chrome, operable by keyboard: "Claim this desk" for an unclaimed Desk when the local User holds no claim, "Move my desk here" for an unclaimed Desk when the local User holds a claim, "Release my desk" for the local User's own Desk, and no chip for a Desk that another User holds.
9. WHERE the local User's Role is Guest, THE Hollowmere_Client SHALL show no desk action chip and no "Go to my desk" control.
10. THE World_Renderer SHALL draw Name_Plates in the objects layer depth, below Avatars, and SHALL keep them visible and unchanged while Lights_On_Mode is enabled.

### Requirement 44: Wave

**User Story:** As a visitor, I want to wave at someone from anywhere, so that I can say hello without walking over or opening a call.

#### Acceptance Criteria

1. WHEN a User activates Wave on a connected User other than the sender who is on the same Map, THE World_Server SHALL send the target a `wave:received` message within 1 second, and THE Hollowmere_Client of the target SHALL show a wax-sealed letter stating that the sender waved, under the notification rules of Requirement 31.
2. WHEN the World_Server accepts a Wave, THE World_Server SHALL send `wave:shown` to the sender, the target, and every User that `nearbyRecipients` returns for the sender, and THE World_Renderer SHALL draw the wave icon above the sender's Avatar for 2 seconds (with a tolerance of 200 ms) and then remove it.
3. IF the target has Do Not Disturb Status, THEN THE World_Server SHALL deliver nothing to the target and SHALL send the sender `action:denied` with reason `dnd`, and THE Hollowmere_Client SHALL show a message stating that the target cannot be disturbed.
4. IF the target is the sender, has no Presence, or is on a different Map, THEN THE World_Server SHALL send reason `invalid` and deliver nothing.
5. THE World_Server SHALL accept at most 1 Wave per sender per target in any 10-second window, as Requirement 56.1 states.
6. WHILE Lights_On_Mode is enabled, THE World_Renderer SHALL draw the wave icon without movement or flicker.
7. THE Hollowmere_Client SHALL offer Wave on every People_Panel row except the local User's, and every Role SHALL be able to send a Wave.
8. WHEN a Wave letter arrives and UI sounds are on, THE Audio_Engine SHALL play the `chat-ping` sound under Requirement 28.

### Requirement 45: Knock

**User Story:** As a visitor outside a private room, I want to knock, so that the people inside know I would like to join.

#### Acceptance Criteria

1. WHILE the local Avatar stands within 1 Tile (including diagonals) of a Door_Tile of a Private_Area that does not contain the local Avatar, THE Hollowmere_Client SHALL show a "Knock on {Area name}" action in the World chrome, operable by keyboard.
2. WHEN a User activates Knock for a Private_Area that does not contain that User's Avatar, THE World_Server SHALL send `knock:heard` within 1 second to every User whose Presence `inPrivateAreaId` equals that Private_Area and whose Status is not Do Not Disturb, and to no other User.
3. WHEN a User receives `knock:heard`, THE Hollowmere_Client SHALL show a wax-sealed letter stating who is knocking, SHALL play the `knock` sound when UI sounds are on, and THE World_Renderer SHALL draw the knock indicator on the Private_Area's first Door_Tile in row-major order for 3 seconds (with a tolerance of 300 ms), for the Users who received `knock:heard` only.
4. WHEN a Knock is accepted, THE World_Server SHALL send the knocker `knock:result` with the Private_Area and the number of Users who received the knock. IF that number is 0 because the room is empty or every User inside has Do Not Disturb Status, THEN THE Hollowmere_Client SHALL show the message "Nobody inside can hear the knock.", and otherwise SHALL show "You knocked on {Area name}.".
5. IF the named Area is not a Private_Area, does not exist, or contains the knocker's Avatar, THEN THE World_Server SHALL send reason `invalid`, deliver nothing, and reveal nothing about who is inside.
6. THE World_Server SHALL accept at most 1 Knock per knocker per Private_Area in any 10-second window, as Requirement 56.1 states.
7. THE People_Panel SHALL offer Knock, labelled "Knock on {Area name}", on every listed User whose Avatar is inside a Private_Area that does not contain the local Avatar.
8. WHILE Lights_On_Mode is enabled, THE World_Renderer SHALL draw the knock indicator as one static frame with no animation, and THE Audio_Engine SHALL fade the knock sound in over at least 500 ms (Requirement 27.4).
9. FOR ALL Maps and Private_Areas, THE Hollowmere_Client SHALL offer the door Knock action only for Avatar Tiles within 1 Tile of a Door_Tile of a Private_Area that does not contain the Avatar's Tile (availability property).
10. Every Role SHALL be able to Knock.

### Requirement 46: Ring and Long-Lived Letters

**User Story:** As a visitor, I want to invite someone to come to where I am, so that they can join me with one click.

#### Acceptance Criteria

1. WHEN a User activates Ring on a connected User other than the sender who is on the same Map and whose Status is not Do Not Disturb, THE World_Server SHALL send the target a `ring:received` message within 1 second that carries the ringer's User id, name, and the name of the Area that contains the ringer's Tile (empty when none).
2. WHEN the Hollowmere_Client receives `ring:received`, THE Hollowmere_Client SHALL show a Ring_Letter, a wax-sealed letter that states who invites the User to which Area (or "to their spot" when the Area name is empty) and offers a "Go" button and a dismiss control.
3. IF the target has Do Not Disturb Status, THEN THE World_Server SHALL deliver nothing and send the sender reason `dnd`. IF the target is the sender, has no Presence, or is on a different Map, THEN THE World_Server SHALL send reason `invalid`.
4. THE notification queue SHALL support a per-letter lifetime: a Ring_Letter SHALL stay visible for 30 seconds after it becomes visible, and every other letter SHALL keep the 5-second lifetime, the limit of 3 visible letters, and the first-in, first-out queue without eviction of Requirements 31.9 to 31.12.
5. WHEN a Ring arrives from a User whose Ring_Letter is visible or queued, THE Hollowmere_Client SHALL update that letter's text in place, restart its 30-second timer if it is visible, keep its place in the queue, and create no second Ring_Letter for that ringer.
6. WHEN the User activates Go on a Ring_Letter, THE Movement_Controller SHALL compute one route with the Pathfinder at that moment to the walkable Tile that is 4-directionally adjacent to the ringer's current Tile and has the shortest route, SHALL walk the route once without following the ringer afterward, and THE Hollowmere_Client SHALL dismiss the letter.
7. IF the ringer is inside a Private_Area when Go is activated, THEN THE Movement_Controller SHALL route to a Tile adjacent to the ringer inside that Private_Area, because a Ring is the ringer's invitation into the room.
8. IF the ringer has left the Space or no route exists when Go is activated, THEN THE Hollowmere_Client SHALL dismiss the letter and show a message stating that the way to the ringer cannot be found.
9. WHEN the User presses a movement key while the Go route is active, THE Movement_Controller SHALL cancel the route as it does for click-to-move (Requirement 9.6).
10. THE World_Server SHALL accept at most 1 Ring per sender per target in any 30-second window, as Requirement 56.1 states.
11. WHEN a Ring_Letter arrives and UI sounds are on, THE Audio_Engine SHALL play the `ring` sound under Requirement 28. Every Role SHALL be able to Ring.

### Requirement 47: World Reactions

**User Story:** As a visitor, I want to send a small icon above my head, so that people nearby see how I feel without a message.

#### Acceptance Criteria

1. THE Hollowmere_Client SHALL offer a reaction picker in the World chrome, reachable with at most 2 clicks or 2 keyboard activations, that shows the six Reactions in this order: heart, thumbs-up, laugh, clap, party, ghost.
2. WHEN the User presses a number key from 1 to 6 while no text input field has focus, THE Hollowmere_Client SHALL send the Reaction at that position in the order of criterion 1, and WHEN a text input field has focus, THE Hollowmere_Client SHALL treat the keys as text.
3. WHEN the World_Server accepts a World reaction, THE World_Server SHALL send `reaction:shown` within 1 second to the sender and to every User that `nearbyRecipients` returns for the sender (the delivery rule of Requirements 19.1 and 19.2), and to no other User.
4. THE World_Renderer SHALL draw the Reaction above the sender's Avatar, move it up by 24 world pixels at a constant speed over 2 seconds while its opacity falls linearly from 100% to 0%, and remove it at 2 seconds (with a tolerance of 200 ms).
5. WHEN a User sends more Reactions while earlier ones are still showing, THE World_Renderer SHALL show each one with its own animation at its own horizontal offset, up to 6 at once per Avatar, and SHALL remove the oldest when a seventh would show.
6. THE World_Server SHALL accept at most 6 World reactions per User in any 3-second window, as Requirement 56.1 states.
7. WHILE Lights_On_Mode is enabled, THE World_Renderer SHALL draw each Reaction at its starting position without upward movement and fade its opacity linearly to 0% over 2 seconds.
8. THE World_Server SHALL deliver World reactions to Users with Do Not Disturb Status like any other nearby User, because a Reaction opens no call and plays no sound.
9. THE reaction picker SHALL close when the User presses Escape or sends a Reaction, and SHALL be operable by keyboard (Requirement 27.8).
10. FOR ALL elapsed times t from 0 to 2 seconds, THE World_Renderer SHALL compute a vertical offset between 0 and 24 world pixels that does not decrease with t, and an opacity between 0% and 100% that does not increase with t (animation property).
11. Every Role SHALL be able to send World reactions.

### Requirement 48: Topic Channels

**User Story:** As a member, I want topic channels anyone can join, so that discussions stay organized.

#### Acceptance Criteria

1. THE Space_Service SHALL give every Space one Topic_Channel named `general`, which is the Everyone Channel, and SHALL create it when the Space is created and for every existing Space when the database migration runs. Every Space_Member SHALL be joined to `general`, and `general` SHALL NOT be leavable, archivable, or renamable.
2. WHEN a User whose Role holds `channel.create` submits a name that consists of 1 to 32 characters, each a lowercase letter `a` to `z`, a digit, or a hyphen, and no non-archived or archived Topic_Channel of the Space has that name, THE Chat_Service SHALL store the Topic_Channel, join its creator to it, and send `channel:changed` to every connected session within 1 second.
3. IF a Topic_Channel name breaks the rule of criterion 2, THEN THE Chat_Service SHALL create nothing and send `action:denied` with reason `invalid` and the message "Channel names use 1 to 32 lowercase letters, digits, or hyphens.". IF the name is already taken in the Space, THEN THE Chat_Service SHALL send reason `conflict`. IF the Space already has 50 Topic_Channels, THEN THE Chat_Service SHALL send reason `invalid` with a message stating the limit.
4. WHEN a Space_Member joins a Topic_Channel, THE Chat_Service SHALL deliver that Topic_Channel's later Chat_Messages to the member's sessions, and WHEN the member leaves, THE Chat_Service SHALL stop delivering them. Any Space_Member who is not banned SHALL be able to read the latest 50 Chat_Messages of any Topic_Channel through the history request without joining it.
5. WHEN a User sends a Chat_Message on a Topic_Channel that the User has joined and that is not archived, THE Chat_Service SHALL store it and then deliver it within 1 second to every connected User who has joined that Topic_Channel, including the sender, and SHALL follow Requirements 19.5, 19.6, and 19.11.
6. IF a User sends a Chat_Message on a Topic_Channel that the User has not joined, THEN THE Chat_Service SHALL reject it with the message "Join this channel to post.", and IF the Topic_Channel is archived, THEN THE Chat_Service SHALL reject it with the message "This channel is archived.".
7. WHEN a User whose Role holds `channel.archive` archives a Topic_Channel other than `general`, THE Chat_Service SHALL mark it archived, write a Moderation_Event of kind `CHANNEL_ARCHIVE`, send `channel:changed` to every connected session, and keep its history readable. Archived Topic_Channels SHALL accept no new Chat_Message, Thread reply, or Reaction.
8. THE Chat_Panel SHALL show the Channels tab with each Topic_Channel's name, whether the local User has joined it, Join and Leave controls, and the unread indicator of Requirement 20.4, and SHALL list archived Topic_Channels in a collapsed Archived group.
9. THE Chat_Service SHALL keep every Chat_Message stored before the migration, including every Everyone message, readable in the `general` Topic_Channel, and THE history request `GET /api/spaces/:spaceId/chat?channel=everyone` SHALL keep returning the same response shape as before.
10. THE shared validator `validateChannelName` SHALL return a Result that accepts a name if and only if it meets the rule of criterion 2 (validation property).
11. Every Role SHALL be able to join, leave, and read Topic_Channels.

### Requirement 49: Chat Reactions

**User Story:** As a member, I want to react to a message with a small icon, so that I can acknowledge it without writing a reply.

#### Acceptance Criteria

1. WHEN a User whose Role holds `chat.react` sets or clears one of the six Reactions on a stored Chat_Message that the User can read, THE Chat_Service SHALL store or remove the record (messageId, userId, icon) and SHALL leave the stored set unchanged IF the request repeats the current state (idempotence).
2. THE Chat_Service SHALL keep at most 1 record per (message, User, icon), so that a User holds each of the six Reactions on a message at most once and any combination of them at the same time.
3. WHEN a Reaction changes, THE Chat_Service SHALL send `chat:reactions` with the message's reaction summary within 1 second to the message's audience: every connected User for an Everyone message, every connected User who has joined the Topic_Channel for a Topic_Channel message, and only the sender and recipient for a Direct_Message.
4. THE Chat_Panel SHALL show, below each stored Chat_Message, one chip per Reaction that at least 1 User holds, with the icon and the count, in the fixed order of Requirement 47.1, SHALL mark the chip pressed when the local User holds that Reaction, and SHALL set or clear the local User's Reaction when the chip is activated.
5. THE Chat_Panel SHALL offer the six Reactions on every stored Chat_Message (Everyone, Topic_Channel, Direct_Message, and Thread replies) and on no Nearby Chat_Message.
6. IF the message does not exist, or the requester cannot read it (for example a User who is neither sender nor recipient of a Direct_Message), THEN THE Chat_Service SHALL send the same `action:denied` response for both cases, with reason `not_found`, and SHALL change nothing.
7. IF the message belongs to an archived Topic_Channel, THEN THE Chat_Service SHALL reject the request with reason `invalid`.
8. THE Chat_Service SHALL include the reaction summary in every history response, so that the Reactions persist across reloads.
9. THE World_Server SHALL accept at most 10 Reaction changes per User in any 5-second window, as Requirement 56.1 states.
10. FOR ALL reaction states and FOR ALL (User, icon, on) requests, applying the request twice SHALL give the same state as applying it once, and setting then clearing the same Reaction SHALL restore the original state (idempotence and inverse property).

### Requirement 50: Threads

**User Story:** As a member, I want to reply in a thread, so that a side discussion does not flood the main feed.

#### Acceptance Criteria

1. WHEN a User whose Role holds `chat.send` replies to a stored Everyone or Topic_Channel Chat_Message that is not itself a reply, THE Chat_Service SHALL store the reply with `parentId` set to that message's id and SHALL deliver it within 1 second to the parent's audience (Requirement 49.3).
2. IF the parent is a Direct_Message, is a reply, does not exist, or lies in a different Space, THEN THE Chat_Service SHALL reject the reply with reason `invalid` and store nothing. IF the parent lies in an archived Topic_Channel, THEN THE Chat_Service SHALL reject the reply under Requirement 48.7.
3. THE Chat_Panel SHALL show Thread replies only in the Thread view and SHALL exclude them from the main feed, from the 50-message history of Requirement 19.8, and from the tab unread indicators of Requirement 20.4.
4. THE Chat_Panel SHALL show on each Thread parent the control "N replies" where N is the number of stored replies to that parent (or "Reply" when N is 0), and WHEN a reply is stored or deleted, THE Chat_Service SHALL send `chat:thread` with the new count within 1 second to the parent's audience.
5. WHEN the User opens the Thread view, THE Hollowmere_Client SHALL request `GET /api/spaces/:spaceId/chat/thread?parentId={id}`, THE server SHALL return the parent and the latest 50 replies ordered from oldest to newest by createdAt, and THE Thread view SHALL show them with a reply input that follows Requirement 19.6.
6. THE Hollowmere_Client SHALL show an unread count on the "N replies" control for a Thread participant, meaning the author of the parent or any User who has sent a reply in that Thread, equal to the number of replies from other Users that arrived since that participant last opened that Thread view in the session. Opening the Thread view SHALL clear the count, replies sent by the local User SHALL NOT count, and a User who is not a participant SHALL see no unread count.
7. WHEN a Thread parent is deleted, THE Chat_Service SHALL delete its replies with it, and WHEN a reply is deleted, THE Chat_Service SHALL reduce the parent's reply count by 1.
8. FOR ALL sets of stored Chat_Messages, THE reply count of a parent SHALL equal the number of stored messages whose `parentId` is that parent's id, and the main feed SHALL contain exactly the stored messages whose `parentId` is empty (count and feed property).

### Requirement 51: Message Deletion

**User Story:** As a member, I want to delete my own messages, and as an Admin I want to delete any message, so that mistakes and abuse can be removed.

#### Acceptance Criteria

1. WHEN a User deletes a stored Chat_Message that the User sent, THE Chat_Service SHALL delete the message, its Reactions, its Thread replies, and its Attachments, and SHALL send `chat:deleted` to the message's audience within 1 second.
2. WHEN a User whose Role holds `message.deleteAny` deletes a stored Everyone or Topic_Channel Chat_Message sent by another User, THE Chat_Service SHALL delete it as criterion 1 states and write a Moderation_Event of kind `MESSAGE_DELETE`.
3. IF a User who is neither the sender nor holds `message.deleteAny` asks to delete a message, or the message does not exist, or the message is a Direct_Message sent by another User (which no Role may delete), THEN THE Chat_Service SHALL send the same `action:denied` response with reason `forbidden` and SHALL change nothing.
4. WHEN the Hollowmere_Client receives `chat:deleted`, THE Chat_Panel SHALL remove the message, its Thread view, and its Reaction chips within 1 second, and SHALL reduce the parent's reply count when the message was a reply.
5. IF the Chat_Service cannot delete the message, THEN THE Chat_Service SHALL delete nothing and THE Chat_Panel SHALL show a message stating that the message was not deleted.
6. THE Chat_Panel SHALL show a Delete action only on messages that the local User may delete under criteria 1 and 2, with a confirmation step.

### Requirement 52: Screen Sharing: Publishing and Audience

**User Story:** As a member, I want to share my screen with the people I am already talking to, so that we can look at the same thing.

#### Acceptance Criteria

1. WHERE the local User's Role holds `screen.share` and basic mode is not active, THE Hollowmere_Client SHALL show a screen share control, drawn with the existing screen-share icon, next to the microphone and camera controls.
2. WHEN the User activates the control while not sharing, THE Hollowmere_Client SHALL call the browser's `getDisplayMedia` for video only, with no audio, and SHALL publish the result as a LiveKit screen-share video track that is separate from the camera and microphone tracks, leaving the camera and microphone states unchanged.
3. IF the browser denies screen capture, THEN THE Hollowmere_Client SHALL show the message "Screen sharing is blocked. Allow it in your browser settings to share.". IF the User closes the picker without choosing a screen, THEN THE Hollowmere_Client SHALL show the message "Screen sharing was cancelled.". IF the browser has no `getDisplayMedia`, THEN THE Hollowmere_Client SHALL disable the control and state that the browser cannot share screens. In each case, THE Hollowmere_Client SHALL publish no track and keep the control idle.
4. THE Hollowmere_Client SHALL let one User run at most 1 Screen_Share at a time, and THE system SHALL allow several Users to share at the same time.
5. THE Media_Service SHALL subscribe a User to another User's Screen_Share track exactly when it subscribes that User to the other User's audio, so that a Screen_Share reaches the Proximity_Call neighbors of a sharer outside every Private_Area, or every User in the same Private_Area for a sharer inside one, and no other User.
6. WHEN a sharer or any possible recipient moves, changes Status to or from Do Not Disturb, enters or leaves a Private_Area, or leaves the World, THE Media_Service SHALL add or remove the affected Screen_Share subscriptions within 2 seconds, with the timing and hysteresis of Requirements 13 and 18.
7. WHILE a User with Do Not Disturb Status is sharing, THE Media_Service SHALL give the Screen_Share no recipient under Requirements 13.4 and 18.7, THE sharing SHALL continue, and THE Hollowmere_Client SHALL show the message "No one can see your screen right now.".
8. THE Media_Service SHALL issue each LiveKit token with permission to publish a screen-share track only when the User's Role holds `screen.share`, SHALL remove that permission within 2 seconds when a Role change makes the User a Guest, which ends an active share, and SHALL subscribe no User to a screen-share track that a Guest identity publishes.
9. THE Hollowmere_Client SHALL NOT apply the 320×180 reduction of Requirement 32.5 to Screen_Share video, SHALL request each Screen_Share at its published resolution at all times, and THE count of connected Users in Requirement 32 SHALL count Users only, not Screen_Shares.
10. WHEN the User activates the control while sharing, or the browser's own stop-sharing control ends the capture, THE Hollowmere_Client SHALL unpublish the screen-share track within 500 ms.
11. WHILE the local User is sharing, THE Hollowmere_Client SHALL show on the control a `wax-red` dot and the text "Sharing, visible to N", where N is the number of Users in the latest `media:peers` set, and SHALL show no frame of the local User's own Screen_Share.
12. WHERE basic mode is active, THE Hollowmere_Client SHALL show no screen share control and SHALL draw no Screen_Share frame.
13. THE Hollowmere_Client SHALL NOT use candle orange or ghostly cyan in the screen share control or its indicator, because neither meaning applies (Requirement 30.5 and 30.6).
14. WHEN a User is kicked, banned, or leaves, THE Media_Service SHALL end that User's Screen_Share subscriptions under Requirements 26.3, 38.2, and 39.2.
15. FOR ALL sets of Presences and FOR ALL Users U, THE set of Users that the Media_Service subscribes to U's Screen_Share SHALL equal the set of Users that it subscribes to U's audio (audience property).

### Requirement 53: Screen Share Frames in the Portrait_Bar

**User Story:** As a viewer, I want each shared screen in its own frame that I can enlarge, so that I can read it while still seeing who is talking.

#### Acceptance Criteria

1. WHEN the Hollowmere_Client receives a Screen_Share track from a connected User, THE Portrait_Bar SHALL add one frame for that Screen_Share within 1 second, placed directly after that User's camera frame, labelled "{Name}'s screen" (names up to 32 characters in full, or shortened with an ellipsis with the full label on hover and keyboard focus), so that several Screen_Shares show as several frames.
2. WHEN a Screen_Share ends, or its sharer stops being connected to the local User, THE Portrait_Bar SHALL remove its frame within 1 second, and WHEN the removed frame was enlarged, THE Portrait_Bar SHALL close the enlarged view.
3. IF no video frame arrives for a Screen_Share frame for 3 seconds, THEN THE Portrait_Bar SHALL show the text "Waiting for {Name}'s screen" in the frame, keep the label, and show the video again within 1 second after frames arrive.
4. WHEN the local User clicks a Screen_Share frame at normal size, THE Portrait_Bar SHALL enlarge that frame to at least 80% of the viewport width and at least 80% of the viewport height, with the video scaled to fit and its aspect ratio kept. The one-enlarged-frame-at-a-time rule of Requirement 15.3 SHALL apply across camera frames and Screen_Share frames, and a click on the enlarged frame or the Escape key SHALL return it to normal size (Requirement 15.4).
5. THE Portrait_Bar SHALL show no Active_Speaker glow and no candle flame on a Screen_Share frame, and SHALL draw it with the standard gilded frame.
6. WHILE Lights_On_Mode is enabled, THE Portrait_Bar SHALL enlarge and restore a frame without animation.
7. THE Portrait_Bar SHALL include Screen_Share frames in the horizontal scrolling of Requirement 15.9 and SHALL keep every Screen_Share frame in the bar.

### Requirement 54: File Attachments (Optional)

**User Story:** As a member, I want to attach a small file to a message, so that I can share a screenshot or a document in chat.

#### Acceptance Criteria

1. WHERE file attachments are enabled, THE Chat_Service SHALL let a User whose Role holds `attachment.upload` attach at most 3 Attachments to one Everyone, Topic_Channel, or Direct_Message Chat_Message or Thread reply, each at most 2 MiB (2,097,152 bytes).
2. THE Chat_Service SHALL accept an Attachment only when its content bytes identify it as png, jpeg, gif, webp, pdf, or txt (a txt file is text that is valid UTF-8 and contains no NUL byte), SHALL determine the type from the bytes and never from the Content-Type the Hollowmere_Client sends, SHALL require the filename extension to match the detected type, and SHALL reject svg, html, executables, and every other type with an error naming the first failing field.
3. THE Chat_Service SHALL store each Attachment's display name after removing path separators and control characters and limiting it to 100 characters (or "file" when nothing remains), and SHALL name the stored blob with a server-generated key that does not contain the client's filename.
4. THE Chat_Service SHALL store Attachment bytes through the Blob_Store interface, with a local-disk implementation for development and an S3-compatible implementation for production, and SHALL store the Attachment's metadata (id, spaceId, uploaderId, display name, detected content type, size, blob key, messageId, createdAt) in the database.
5. WHEN a Space_Member who is not banned and who can read the message requests an Attachment, THE server SHALL return the bytes with `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`, the detected content type, and `Cache-Control: private, no-store`. WHEN the Attachment is not yet attached to a message, only its uploader SHALL be able to download it, and for a Direct_Message Attachment only the sender and the recipient SHALL be able to download it.
6. IF an Attachment does not exist or the requester may not read it, THEN THE server SHALL answer 404 with the same response in both cases.
7. IF a Chat_Message carries at least 1 Attachment, THEN THE Chat_Service SHALL accept an empty body, and every attached id SHALL name an Attachment uploaded by the sender in the same Space and not yet attached to a message.
8. THE server SHALL accept at most 10 uploads per User in any 60-second window, SHALL keep the stored Attachment bytes of one Space at or under 200 MiB, and SHALL reject an upload that would exceed the quota with an error naming the quota.
9. WHEN a Chat_Message is deleted, THE Chat_Service SHALL delete its Attachment metadata and blobs. IF a blob cannot be deleted, THEN THE Chat_Service SHALL log the failure and a periodic sweep SHALL delete the orphaned blob, and the same sweep SHALL delete uploads that stay unattached for more than 1 hour.
10. THE Chat_Panel SHALL show each Attachment as a chip with its display name, size, and a download action, and SHALL render no Attachment inline.
11. THE README SHALL state that Attachments are not scanned for viruses or malware.
12. FOR ALL names, sizes, and byte sequences, THE shared validator `validateAttachment` SHALL accept an Attachment if and only if its size is 1 to 2,097,152 bytes, its leading bytes match the signature of an allowed type (or the txt rule), and its extension matches that type (validation property).

### Requirement 55: Phase-1 Art and Sound Assets

**User Story:** As a contest entrant, I want every new icon and sound generated in the repository from the same palette, so that the new features follow the originality and art rules.

#### Acceptance Criteria

1. THE Asset_Generator SHALL produce the six Reaction icons `icons/reactions/heart.png`, `thumbs-up.png`, `laugh.png`, `clap.png`, `party.png`, and `ghost.png`, each exactly 16×16 pixels, with a 1-pixel `void-black` outline, at most 4 shades per material, a 1-pixel highlight on the top-left edges only, and no single-pixel noise, using only colors of the base, nature, highlight, accent, wood, and iron families.
2. THE Asset_Generator SHALL produce the 16×16 glyph icons `icons/wave.png`, `ring.png`, `knock.png`, `reaction-add.png`, `thread.png`, `hash.png`, `paperclip.png`, `members.png`, and `desk.png`, drawn to the same rules as criterion 1.
3. THE Asset_Generator SHALL produce the Name_Plate texture `ui/name-plate.png` as a 24×12 pixel image that the World_Renderer stretches in 3 horizontal slices (6-pixel left cap, 12-pixel stretchable center, 6-pixel right cap), drawn with a `dark-wood` border, an `oak-brown` top-left highlight line, a `parchment` face, and `iron-grey` corner rivets.
4. THE Asset_Generator SHALL produce the knock indicator `effects/knock.png` as three 32×32 frames side by side (96×32 pixels) in `gilt-gold`, `parchment`, and `void-black`, where the first frame is the static form used while Lights_On_Mode is enabled.
5. THE Asset_Generator SHALL produce the synthesized sounds `sounds/knock.wav` (three short wooden knocks) and `sounds/ring.wav` (two bell tones), each with a peak amplitude of at most 40% of full scale.
6. THE Asset_Generator SHALL keep every new asset deterministic and palette-compliant under Requirements 29.3 and 29.11, and THE asset check script SHALL report each missing new asset and each size that differs from criteria 1 to 5 (Requirement 29.13).
7. THE Hollowmere_Client SHALL NOT use candle orange or ghostly cyan family colors in the Reaction icons, the wave, knock, or Name_Plate art, or the screen-share indicator, so that no reserved meaning of Requirement 30.5 or 30.6 is implied.

### Requirement 56: Rate Limits and Protocol Validation

**User Story:** As a Space owner, I want every new action rate limited and validated on the server, so that one User cannot flood the Space.

#### Acceptance Criteria

1. THE World_Server SHALL apply a sliding-window limit per User to each action, using these maximums: Wave 1 per target per 10 seconds and 10 per 60 seconds; Knock 1 per Private_Area per 10 seconds and 6 per 60 seconds; Ring 1 per target per 30 seconds and 6 per 60 seconds; World reaction 6 per 3 seconds; chat Reaction change 10 per 5 seconds; Topic_Channel creation 3 per 600 seconds; Desk claim, release, and move 10 per 60 seconds; administrative actions (Role change, kick, ban, unban, Desk assignment and clearing, Space rename, Invite_Code replacement, Topic_Channel archive, and message deletion of another User's message) 20 per 60 seconds; Attachment upload 10 per 60 seconds. Thread replies and Topic_Channel messages SHALL share the chat limit of Requirement 19 (5 messages in any 2 seconds).
2. IF a request exceeds its limit, THEN THE World_Server SHALL change no state and send the requester `action:denied` with reason `rate`, a message stating that the action is too frequent, and `retryAfterMs` set to the time until the oldest counted request leaves the window.
3. THE World_Server SHALL key the counters by User id, so that a User's second session shares the first session's counters, and SHALL keep them in memory for the life of the room.
4. IF a message payload is not an object, THEN THE World_Server SHALL ignore it without a reply. IF a payload is an object with a missing or wrongly typed field, an id longer than 128 characters, or a value outside its allowed set, THEN THE World_Server SHALL send `action:denied` with reason `invalid` and the first failing field name, and SHALL change no state.
5. WHEN the server runs without a database, THE server SHALL provide in-memory implementations of every store this feature adds (Desk_Claims, Topic_Channels and members, Reactions, Moderation_Events, Attachment metadata, and the Blob_Store) with the same observable behavior as the database-backed stores.
6. FOR ALL sequences of request times and FOR ALL limits {max, windowMs}, THE rate limiter SHALL accept a request exactly when fewer than `max` accepted requests lie within the preceding `windowMs`, and SHALL never accept more than `max` requests in any window of `windowMs` (rate limiter property).

## Kiroween Polish (Requirement 57)

### Requirement 57: Mobile Joystick, Mobile Layout, and Media-Off Display

**User Story:** As a visitor on a phone or in a narrow window, I want an on-screen joystick, a toolbar and panels that fit the screen, and honest media buttons, so that I can walk, react, and customize my Avatar without anything covering anything else.

#### Acceptance Criteria

1. WHERE the Hollowmere_Client runs on a device whose browser reports touch input and no mouse or trackpad pointer (`any-pointer: fine` does not match), THE Hollowmere_Client SHALL show an on-screen Joystick in the bottom-left corner of the World screen, drawn with the haunted chrome (a `parchment` base, a `dark-wood` border, and an `iron-grey` knob).
2. WHERE the device has a mouse or trackpad pointer, THE Hollowmere_Client SHALL NOT show the Joystick, whatever the viewport width or the Movement setting.
3. WHILE the Joystick is dragged beyond a dead zone of 25% of its radius, THE Hollowmere_Client SHALL hold the one arrow key (`ArrowUp`, `ArrowDown`, `ArrowLeft`, or `ArrowRight`) whose direction is nearest the drag, since movement has no diagonals (Requirement 9.1), by calling `MovementController.keyDown` when a key becomes held and `MovementController.keyUp` when it is no longer held. The Avatar SHALL then move exactly as it does for the same held arrow key, including the Movement_Controller rules of Requirement 9 (a movement key cancels a click-to-move route and Follow).
4. WHEN the Joystick is released, the pointer is cancelled, the window loses focus, or the Joystick leaves the screen, THE Hollowmere_Client SHALL release every key the Joystick holds, so the Avatar stops after its current step.
5. THE Settings panel SHALL show, on a device where the Joystick can be shown (criterion 1), a "Movement" choice with the two options "Joystick" and "Tap to move". THE Hollowmere_Client SHALL save the choice in localStorage under `hollowmere.movement`, SHALL default to "Joystick", and SHALL keep the choice in memory for the session when storage fails (as Requirement 27.7). WHERE the choice is "Tap to move", THE Hollowmere_Client SHALL hide the Joystick.
6. THE Movement_Controller SHALL keep tap-to-move working in both Movement settings, with the Joystick shown or hidden (Requirement 33.4, 33.5).
7. WHILE the viewport is narrower than 768 CSS pixels, THE World toolbar SHALL stay in one row without wrapping, SHALL show each button as its icon only, and SHALL keep each button's name in its `aria-label`. Each toolbar button SHALL keep a tap target of at least 44x44 CSS pixels where the row has room, and SHALL shrink evenly, to no less than 28 CSS pixels wide, rather than wrap when it does not.
8. WHEN a Reaction is sent from the reaction tray, or the User taps or clicks anywhere outside the reaction tray and its trigger, THE reaction tray SHALL close. WHILE the viewport is narrower than 768 CSS pixels, THE reaction tray SHALL open above the toolbar, centered on the viewport, and SHALL NOT cover any toolbar button.
9. THE "Lights On Mode" button on the arrival screens SHALL NOT cover any option, control, or scrollbar of the Avatar_Customizer, at any viewport size from 320 CSS pixels wide.
10. WHILE a phone is held in landscape (the viewport is wider than it is tall and at most 500 CSS pixels tall), THE Chat_Panel, People_Panel, Members panel, and settings panel SHALL be at most 60% of the viewport width and SHALL leave the strip that holds the local Avatar visible, and no panel SHALL cover the bottom-left corner that holds the Joystick.
11. WHILE the media availability is `unavailable` (the server runs with `HOLLOWMERE_MEDIA=off`, no LiveKit address is set, or the LiveKit connection failed), THE microphone and camera buttons SHALL show the off icon and the text "Off" and SHALL be disabled, whatever the Seance_Mirror states were.
12. WHILE the media availability is `unavailable`, THE Portrait_Bar SHALL show no frame with the "Connection failed" indicator (Requirement 13.10); the single media notice of Requirement 13 already says that voice and video are unavailable.
13. WHEN media becomes available again, THE microphone and camera buttons SHALL show their real states, and the Portrait_Bar SHALL show the connection-failed indicator again for any peer whose call failed (Requirement 13.10).

### Requirement 58: Kiroween Polish, Part 2

**User Story:** As a visitor, especially on a phone, I want a joystick I can place, letters that never cover the call portraits, a wider view, room names as I walk, a Follow that gets me as close as it can, a short first-visit tutorial, and a tidy Settings panel, so that my first minute in Hollowmere is easy.

#### Acceptance Criteria

1. (27.4) THE Settings panel SHALL replace the Movement row of Requirement 57.5 with a switch "Joystick: On / Off" (Off means tap to move only) and a choice "Joystick position: Left / Middle / Right" (default Right). Both SHALL be shown only on touch-only devices (Requirement 57.1) and saved in localStorage (`hollowmere.movement` and `hollowmere.joystickPosition`), with the storage-failure rules of Requirement 27.7.
2. (27.4) THE Joystick SHALL be 96x96 CSS pixels, SHALL sit above the toolbar with its bottom edge at 64 CSS pixels plus `env(safe-area-inset-bottom)`, at the left edge, centered (Middle), or at the right edge, and SHALL be drawn at opacity 0.7 until touched and at full opacity while dragged. Its knob SHALL be a round iron knob (`iron-grey`) with a 1-pixel `iron-dark` outline and a `stone-grey` top-left highlight.
3. (27.4) WHILE a phone is held in landscape (Requirement 57.10), THE side panels on the Joystick's side SHALL end above the Joystick.
4. (27.5) THE Hollowmere_Client SHALL draw the notification letters inside the top-edge stack, directly below the Portrait_Bar, so that letters and portrait frames never overlap; the letters SHALL keep taking clicks and taps.
5. (27.5) ON touch-only devices, THE Hollowmere_Client SHALL show at most 2 letters at a time (the rest stay queued, Requirement 31.8), and each normal Portrait_Bar frame SHALL be 96 CSS pixels wide with an 84x63 CSS pixel picture.
6. (27.6) THE Settings panel SHALL offer "View: Near / Far". Near SHALL use the zoom of Requirement 6.16; Far SHALL use zoom 1. The default SHALL be Far on touch-only devices whose viewport is under 600 CSS pixels wide at load, and Near otherwise. The choice SHALL be saved in localStorage (`hollowmere.view`) and SHALL apply at once. THE World_Renderer SHALL only use integer zooms.
7. (27.7) THE server SHALL read `HOLLOWMERE_JOIN_ROLE` (`GUEST` or `MEMBER`, default `GUEST` when unset or empty) and SHALL give that Role to a User who joins a Space with no existing Space_Member record. THE server SHALL refuse to start, with an error naming the variable and its allowed values, for any other value. An existing record keeps its Role (Requirement 2.6).
8. (27.8) WHEN the local Avatar enters a named Area other than the one it was last in, THE Hollowmere_Client SHALL show a small parchment banner at the top center for 3 seconds with the Area name and, for a Private_Area, the line "Private: only people inside can hear you". The banner SHALL NOT take clicks. WHILE Lights_On_Mode is enabled, it SHALL appear and leave without animation.
9. (27.9) WHILE Following, IF no route reaches a walkable Tile within 2 Tiles of the target, THEN THE Movement_Controller SHALL walk to the reachable Tile nearest the target (ties go to the shorter route) instead of stopping, and SHALL keep Following.
10. (27.9) WHEN the followed User is inside a Private_Area, THE Hollowmere_Client SHALL end Follow, walk to the Door_Tile of that Private_Area with the shortest route, and show a letter "{name} is in {room}. Knock?" with a Knock button that sends the existing Knock (Requirement 45.2) and a Dismiss button. IF no Door_Tile is reachable, THEN Follow SHALL stop with the message of Requirement 22.11.
11. (27.10) ON the first visit, THE Hollowmere_Client SHALL show a tutorial of 3 small parchment cards above the toolbar, one at a time and in order, that never cover the Joystick: (1) "Drag the joystick to walk" when the Joystick is shown, "Tap the floor to walk" on a touch-only device with the Joystick off, and "Walk with WASD or arrow keys" otherwise, done after the local Avatar walks 3 Tiles; (2) "Tap People to see who's here", done when the People_Panel opens; (3) "Walk up to someone to talk, walk away to end the call", done when a Proximity_Call or Private_Area_Call connects. Each card SHALL have a Skip button that marks it done. Each card's done state SHALL be saved in localStorage (`hollowmere.tutorial`), and a card's condition SHALL count even while an earlier card is shown.
12. (27.11) THE Settings panel SHALL group its controls under small headings, in this order: Display (Lights On Mode, View), Movement (Joystick on/off, Joystick position; touch-only devices only), Sound (Ambient sound, UI sounds), Help ("Show tutorial again", which clears the tutorial's done state so the cards show again). Every existing control SHALL keep its behavior and labels.

### Requirement 59: Kiroween Mini-Games

**User Story:** As a visitor, I want small Halloween games in the office (a candy hunt, a postcard of the view, and trick or treat at a knocked door), so that exploring Hollowmere with others is fun.

#### Acceptance Criteria

1. (28.1) THE Hollowmere_Client SHALL place one candy in each named Area except the spawn Area, on the walkable Tile inside the Area nearest the Area's center (ties go to the lower row, then the lower column), so that every client and every visit chooses the same Tiles. Areas with no walkable Tile get no candy.
2. (28.1) THE World_Renderer SHALL draw each candy not yet found as a small icon on its Tile, reusing an existing generated image (the jack-o'-lantern object tile at half size), with a gentle 1-pixel bob that Lights_On_Mode turns off.
3. (28.1) WHEN the local Avatar steps onto a candy's Tile, THE Hollowmere_Client SHALL collect it: the candy disappears, a letter "Candy found! {found}/{total}" shows, and a chip "🍬 {found}/{total}" next to the Space name updates. WHEN the last candy is found, THE Hollowmere_Client SHALL send a Party World reaction and show the letter "You found every candy in Hollowmere!".
4. (28.1) THE Hollowmere_Client SHALL save the found candies and any bonus candies in localStorage per Space (`hollowmere.candy.{spaceId}`), with the storage-failure rules of Requirement 27.7. Candy Hunt needs no server support.
5. (28.2) THE World toolbar SHALL have a postcard button (the camera icon, named "Save a postcard"). WHEN pressed, THE Hollowmere_Client SHALL capture the World canvas on screen and compose a PNG with a gilded frame, the text "Hollowmere · Kiroween 2026", and the local User's display name, and SHALL offer "Download" (file `hollowmere-postcard.png`) and, on touch-only devices whose browser can share files, "Share" through `navigator.share`.
6. (28.3) THE Knock letter shown to Users inside a Private_Area (Requirement 45.3) SHALL have two buttons, "Treat" and "Trick", which send `trickortreat` `{ to, choice }` to the knocker, and SHALL stay visible for 15 seconds.
7. (28.3) THE World_Server SHALL handle `trickortreat` exactly like a Wave (Requirement 44): the sender needs `world.interact`, `to` must be another User with a Presence on the same Map and not Do Not Disturb, the request counts against `trickTarget` (1 per target per 10 seconds) and `trickAll` (10 per 60 seconds), and an invalid payload, target, or rate gets the same `action:denied` replies as a Wave. A valid request SHALL send `trickortreat:received` `{ fromName, choice }` to the target only.
8. (28.3) WHEN the knocker receives a treat, THE Hollowmere_Client SHALL show the letter "{name} gave you a treat! 🍬", play `wax-seal.wav`, add 1 bonus candy to the Candy Hunt chip, and send a Party World reaction. WHEN it receives a trick, THE Hollowmere_Client SHALL show the letter "{name} played a trick on you! 🎃", play `knock.wav`, play the dissolve-into-mist effect on the local Avatar (which then reappears), and send a Ghost World reaction.
9. (28.3) THE sounds of criterion 8 SHALL play only while UI sounds are on (Requirement 28.7). WHILE Lights_On_Mode is enabled, a trick SHALL show the letter only, with no mist effect.

### Requirement 60: Phone Comfort

**User Story:** As a visitor on a phone, I want the chrome to fit the screen and its notches, controls that are big enough, one tidy menu, panels that close the way I expect, and a view and video bar I can adjust, so that Hollowmere is comfortable to use on a phone.

#### Acceptance Criteria

1. (29.1) THE stylesheet SHALL size every viewport-height rule with `100dvh`, each preceded by the same rule with `100vh` as a fallback. THE page's viewport meta SHALL include `viewport-fit=cover`, and the toolbar, the top-edge stack (`.world-top`), and the Joystick SHALL add the matching `env(safe-area-inset-*)` values to their edge offsets.
2. (29.2) THE page body and the World chrome SHALL set `user-select: none`, `-webkit-user-select: none`, `-webkit-touch-callout: none`, `-webkit-tap-highlight-color: transparent`, and `touch-action: manipulation`; the World canvas SHALL set `touch-action: none`. Text inputs, text areas, and chat message text SHALL stay selectable.
3. (29.3) ON touch-only devices, THE toolbar SHALL show only Microphone, Camera, Reactions, Chat, and a "Menu" button. "Menu" SHALL open a parchment sheet directly above the toolbar with large tiles: People, Status, Devices, Settings, Postcard, Share screen (only where the share control is shown, Requirement 52.1), and Members (only where the Members control is shown, Requirement 36.1). Tapping a tile SHALL open that control and close the sheet. On devices with a mouse or trackpad, the toolbar SHALL stay as it is.
4. (29.4) THE Settings, People, Chat, Members, Devices, Postcard, and Menu panels SHALL each have a header row with the panel title and a 44x44 CSS pixel "✕" close button at the top right (named "Close {title}"), which stays visible while the panel content scrolls. Escape SHALL close each of them. A tap or click outside the Settings, Devices, Postcard, or Menu panel SHALL close it; a tap (touch input) outside the People, Chat, or Members panel SHALL close it, so that clicking the World with a mouse to walk keeps a side panel open. A press on the toolbar button that opened a panel SHALL not count as outside, so that the button still toggles it.
5. (29.5) THE Settings Movement group SHALL offer "Joystick size: Small / Medium / Large", which sizes the Joystick at 96, 120, or 144 CSS pixels (default Medium), saved in localStorage (`hollowmere.joystickSize`). Every layout rule that clears the Joystick SHALL use its current size. ON touch-only devices every toolbar button SHALL be at least 44x44 CSS pixels.
6. (29.6) THE View setting SHALL offer "Near / Medium / Far": Near uses the zoom of Requirement 6.16 (2 at phone and laptop widths), Medium uses zoom 1.5, and Far uses zoom 1. The default SHALL be Medium on touch-only devices and Near otherwise. This replaces the integer-only rule of Requirement 58.6.
7. (29.7) THE Portrait_Bar SHALL be movable by dragging it. A drag SHALL start only after the pointer moves more than 6 CSS pixels, so that a tap still enlarges a frame (Requirement 15.3), and a drag SHALL NOT enlarge a frame. THE Portrait_Bar SHALL stay inside the viewport, re-clamped when the viewport changes size. Its position SHALL be saved in localStorage (`hollowmere.videoPosition`), and the Settings Display group SHALL have a "Reset video position" button that returns it to its place at the top center.
8. (29.8) ON touch-only devices, an open Chat, People, Members, Settings, Postcard, or Menu panel SHALL reach down to the top of the toolbar, with no blank strip between them.
9. (29.9) ON touch-only devices, THE Candy Hunt chip SHALL show "🍬 n/9" small at the top-left corner (inside the safe area), without the Space name, and the top-edge stack SHALL start below it so that the chip never overlaps the Portrait_Bar. On other devices, the Space name and chip box SHALL stay at the bottom-left and the toolbar SHALL start to the right of the box, so the two never overlap.
10. (29.10) THE postcard button SHALL use the Ghost reaction icon (`icons/reactions/ghost.png`), not the camera icon, so it cannot be confused with the Camera button.
11. (29.11) THE postcard caption "Hollowmere · Kiroween 2026" and the local name SHALL each be drawn with a font size of at least 4% of the postcard image's height.

### Requirement 61: Kiroween Extras

**User Story:** As a visitor, I want a few small surprises and helpers (a fortune-telling object, a shortcuts card, a ghost buddy for finishing the Candy Hunt, and a headcount before I enter), so that Hollowmere feels alive and easy to learn.

#### Acceptance Criteria

1. (30.1) THE Hollowmere_Client SHALL place one fortune Interactive_Object (type `fortune`, id `seance-crystal-ball`) in the Séance Conference Room, on the non-walkable Tile inside that Area nearest its center that has a walkable 4-directional neighbor (ties go to the lower row, then the lower column), so it sits on the meeting table and can be reached. It SHALL be drawn with an existing generated object image (the cauldron, `tiles/objects/cauldron-coffee-pot.png`) and SHALL get the faint cyan interactive glow, the strong glow, and the "Press X" hint of Requirement 23 like every Interactive_Object. The object is client-side; Map_Files may also contain `fortune` objects.
2. (30.1) WHEN the User uses the fortune object, THE Hollowmere_Client SHALL show a letter with one fortune from a fixed list of 20 short, friendly office and Halloween fortunes, chosen at random without repeats until all 20 have been shown in the page session, after which a new round starts.
3. (30.2) WHEN the User presses "?" while no text field has focus, THE Hollowmere_Client SHALL open (or, if open, close) a parchment card listing every keyboard shortcut: WASD or arrow keys to move, X to use an object, 1–6 for the six reactions, C for Chat, P for People, comma for Settings, and ? for the card itself. Escape, the card's "✕", or a press outside SHALL close it.
4. (30.2) WHILE no text field has focus and no Ctrl, Alt, or Meta key is held, C SHALL toggle the Chat_Panel, P SHALL toggle the People_Panel, and comma SHALL toggle the Settings panel; keys 1–6 SHALL keep sending the six World reactions (Requirement 47.2).
5. (30.3) WHILE every candy of the Candy Hunt has been found and the "Ghost buddy" setting is On, THE World_Renderer SHALL draw a small ghost (the Ghost reaction icon) one Tile behind the local Avatar (opposite its facing), bobbing by up to 2 pixels, for the local User only. WHILE Lights_On_Mode is enabled, the ghost SHALL not bob.
6. (30.3) THE Settings Display group SHALL have a "Ghost buddy: On / Off" switch (default On), saved in localStorage (`hollowmere.ghostBuddy`).
7. (30.4) THE server SHALL answer `GET /api/spaces/:code/count`, where `:code` is the Invite_Code, with `{ online }`: the number of Users with a connected Avatar in that Space, and no names or ids. An unknown or malformed code SHALL get 404 with the same body as a failed join's not-found answer. The route needs no session.
8. (30.4) THE arrival screens SHALL show "{n} spirits are haunting the office right now" ("1 spirit is haunting the office right now" for one) beside the Lights On strip, read once when the arrival flow starts, and SHALL show nothing when the count is 0 or the request fails.

### Requirement 62: Onboarding and Floating Joystick

**User Story:** As a visitor on a phone, I want one clear way to move, arrival cards whose button is always in reach, a small Lights On control, and a hint when an in-app browser blocks my camera, so that my first minute is easy.

#### Acceptance Criteria

1. (31.1) ON touch-only devices THE Settings Movement group SHALL offer "Movement: Joystick / Tap to move" (default Joystick, saved under `hollowmere.movement`) and "Joystick size" (Requirement 60.5). "Joystick position" and the "Joystick: On / Off" switch SHALL be removed; a saved On (`joystick` or `on`) SHALL read as Joystick and a saved Off (`tap` or `off`) as Tap to move. Devices with a mouse or trackpad SHALL keep keyboard movement and click-to-move together, unchanged.
2. (31.1) IN Joystick mode, a touch that starts on the World (not on any chrome) SHALL show the Joystick centered under the finger, dragging SHALL walk as the Joystick of Requirement 57.3 does, and lifting the finger, a cancelled touch, or a lost window focus SHALL hide it and release the key. A tap on the World SHALL NOT move the Avatar, except a tap on an Interactive_Object's Tile or another Avatar's Tile, which walks there as before. IN Tap to move mode, every tap SHALL walk as in Requirement 33.4 and no Joystick SHALL show.
3. (31.1) THE first tutorial card SHALL read "Touch and drag anywhere to walk" in Joystick mode and "Tap the floor to walk" in Tap to move mode (Requirement 58.11).
4. (31.2) THE Summoning (Avatar_Customizer) and Seance_Mirror cards SHALL keep their action button (Continue, Join) in a footer inside the card that is always fully visible and adds `env(safe-area-inset-bottom)`, while the card body scrolls above it, and SHALL show a small step label in the header: "1 of 2" on Summoning and "2 of 2" on the Seance_Mirror.
5. (31.3) THE arrival screens SHALL replace the Lights On strip below the card (Requirement 57.9) with a 44x44 CSS pixel light-bulb icon button in the top-right corner of the page, inside the safe area, named "Lights On Mode: Off" or "Lights On Mode: On", that toggles Lights_On_Mode; the arrival screen SHALL start below it, so it never covers the card.
6. (31.4) WHEN the camera or microphone permission is denied, THE Seance_Mirror SHALL also show, once, "Opened inside another app? Open this link in Safari or Chrome to use your camera and microphone.", keeping each "You can still join." message.

### Requirement 63: Wisp, the Front-Desk Ghost

**User Story:** As a first-time visitor, I want a friendly ghost at the front desk who greets me, gives a short tour, and shares tips and jokes, so that I learn Hollowmere by playing.

#### Acceptance Criteria

1. (32.1) THE World_Renderer SHALL draw Wisp, a client-only character, in the Lobby on the walkable Tile next to the reception counter nearest the counter's middle (ties go to the Tile nearest the Lobby's center, so she stands in front of the desk, then to the lower row and column), or on the walkable Tile nearest the Lobby's center when the Lobby has no reception counter. Wisp SHALL use the existing bedsheet (ghost) body with a fixed outfit tint, idle and facing down, the name plate "Wisp · Hollowmere Front Desk" drawn in `gilt-gold`. Wisp SHALL NOT carry the candle flame, because the candle flame only ever means an Active_Speaker.
2. (32.1) Wisp SHALL be an Interactive_Object (Requirement 23): the faint cyan glow, the strong glow and the "Press X" hint when the local Avatar is next to her, and X or a tap on the hint opens her dialogue. Until the first talk, a small parchment speech bubble "Psst! Come say hi." SHALL float above her; it SHALL not move in Lights_On_Mode.
3. (32.2) THE dialogue SHALL open in a parchment panel with Wisp's line, option buttons at least 44 CSS pixels tall, and the panel header of Requirement 60.4 ("✕"); Escape SHALL close it. On the first talk Wisp SHALL say "Boo! Welcome to Hollowmere, {name}. I run the front desk. How can I help?", and on later talks (remembered in localStorage, `hollowmere.wisp`) "Welcome back, {name}! How can I help?".
4. (32.2) THE options SHALL be: "Give me the tour" (4 pages with Next and Back: walking up to someone to talk and away to end the call; private rooms going dark and only the people inside hearing you; glowing things used with X or a tap; finding the 9 candies and knocking on a private room for Trick or Treat; the last page ends with "That's all! Have a spooky day."), "Who's here?" (opens the People_Panel), "Any candy tips?" ("I heard one is hiding in the {Area}..." naming an Area whose candy is not found yet, or "You found them all! Impressive."), "Tell me a joke" (one of 12 short, friendly ghost and office jokes, no repeats until all have been told), "Restart the tutorial" (later talks only; resets the tutorial cards), and "Bye" (shows "Don't be a stranger. Well, stranger than me." and closes the panel).
