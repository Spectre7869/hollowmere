# Hollowmere Product

Hollowmere is a browser-based, multiplayer, 2D top-down pixel-art gathering world built for Kiroween 2026 (Costume Contest category). Visitors appear as ghosts, ghouls, and other Halloween-costumed characters inside the Hollowmere Office, a bright modern office decorated for Halloween, with an outdoor Pumpkin Patch courtyard that holds a small graveyard. Walking near another visitor opens audio and video automatically, and the call fades out when visitors walk apart.

## Demo Target

A judge opens an invite link, picks a ghost, and is talking to someone within 60 seconds. Every product decision should protect this path: the lantern loader, the Avatar_Customizer ("Summoning"), the Seance_Mirror device check, and the first Proximity_Call must stay fast and need no account, email, or password.

## The Hollowmere Office

The Hollowmere Office Template has exactly 10 named Areas:

| Area | Type | What it is |
|---|---|---|
| Pumpkin Patch | spawn | Outdoor courtyard with pumpkins, autumn trees, and a small graveyard; new visitors rise from a grave here. |
| Lobby | public | Front desk and waiting sofas; Avatars returning to a saved spot here fade in. |
| Open Office | public | Rows of desks with monitors and office chairs. |
| Break Room | public | Kitchen counter, cauldron coffee pots, water cooler, vending machines. |
| Lounge | public | Sofas, bean bags, plants, and string lights. |
| Game Room | public | Ping-pong table and bean bags. |
| Séance Conference Room | private | Meeting table, whiteboard (a Chalkboard), candles. |
| The Library | private | Bookshelves, including a Cursed_Bookshelf, and reading chairs. |
| Focus Room | private | Small quiet room with one desk. |
| Crypt Server Room | private | Server racks with blinking lights and cobwebs. |

## Atmosphere with a Function

Every spooky element has exactly one UI job, and is shown only while that meaning applies:

- A candle flame over an Avatar and a glowing Portrait_Bar frame mean that User is the Active_Speaker.
- A darkened, fog-blurred map means the local User is inside a Private_Area.
- A faint cyan glow means an object is interactive (press X to open it).
- A glowing Ghost_Path on the floor leads to a User the local User has chosen to Locate.

The office is bright and colorful by default; darkness and fog appear only where they carry one of these meanings. Lights_On_Mode is the accessibility mode that reduces darkness, fog, flicker, screen shake, and sudden effects while keeping every meaning above readable.

## P0 Scope

P0 covers: invite-link arrival with Temporary_Sessions, the Avatar_Customizer and Seance_Mirror, the Hollowmere Office map with private rooms and the Pumpkin Patch courtyard, keyboard and click-to-move movement, authoritative multiplayer presence, proximity and private-room audio/video, the Portrait_Bar, chat (Nearby, Everyone, Direct_Message), the People_Panel with Locate and Follow, Statuses, the Cursed_Bookshelf and Chalkboard Whiteboard, ambient and UI sound, haunted UI chrome, Lights_On_Mode, and a basic mobile mode.

Remaining P1 and P2 items (voice fog ring, minimap, locked rooms, meetings, map editor, the Crypt map, other auth modes) are out of scope. Native mobile apps, billing, enterprise SSO, and 3D rendering are non-goals.

## P1 Additions

The P1 additions build on P0 and are specified in Requirements 35–56 of the Hollowmere spec. Each one keeps the Demo Target: an invite-link visitor is a Guest and can still walk, talk, chat, react, wave, and knock with no extra step.

- **Roles and administration**: the Owner and the Admins they appoint get a Members panel with a member list (including offline members), role changes between Admin, Member, and Guest, kick, ban and unban, Space rename, and a "generate fresh invite link" action that turns the old link off. Roles rank Owner, Admin, Member, Guest, and every permission check runs on the server. Guests can chat, call, react, wave, ring, knock, and use the whiteboard, but cannot claim a desk, create channels, upload files, or share their screen.
- **Claimable desks**: every desk in the Open Office and the Focus Room can be claimed by one member. A small name plate marks the desk, the owner arrives at the desk on join, "Go to my desk" walks back with one click, and "Visit desk" in the People panel walks to a colleague's desk. Owners and Admins can assign or clear any desk.
- **Quick interactions**: Wave says hello to one person from anywhere, Knock taps on a private room from outside, Ring invites someone to come to you with a "Go" letter, and six pixel reactions (heart, thumbs-up, laugh, clap, party, ghost) float above an Avatar for people nearby. This replaces the P1 "emotes" and "knocking" items; locked rooms stay out of scope.
- **Workplace chat**: public topic channels (the existing Everyone chat is the default `general` channel), reactions on stored messages with the same six icons, threads on Everyone and channel messages, deletion of one's own messages (any message for Owner and Admins), and optional small file attachments.
- **Screen sharing**: Owners, Admins, and Members can share their screen with exactly the people who hear them: Proximity_Call neighbors outside, or everyone in the room inside a Private_Area. Each share is its own frame in the Portrait bar and can be enlarged to fill most of the screen.

Spooky elements keep their single UI meaning. The new indicators (reaction icons, the wave icon, the knock indicator, the name plate, and the screen-share indicator) use no candle-orange and no ghostly-cyan color, because neither of those meanings applies to them.

### Demo additions

The 2:30–3:30 demo script below is unchanged. Optional extra beats if time allows: wave at a visitor and send a reaction (during beat 4), and open the Members panel as the Owner (after beat 8).

## Originality Rule

All sprites, tiles, icons, UI ornaments, and sounds are generated in this repository by the Asset_Generator. Never add third-party sprite packs, tilesets, icon libraries, or runtime font requests. Screenshots of other products may guide the look, but no art is copied or traced from them.

## Demo Script

The demo video runs between 2:30 and 3:30 and follows these beats in order:

1. Open the invite link and watch the lantern loader (0:00–0:15).
2. Build an Avatar in the Summoning screen: body, outfit, head, accessory, tint, aura (0:15–0:40).
3. Pass the Seance_Mirror device check, join, and rise from a grave in the Pumpkin Patch (0:40–1:00).
4. Walk into the Lobby toward another visitor; the Proximity_Call opens and the Portrait_Bar appears; the candle flame shows who is speaking (1:00–1:40).
5. Enter a private room such as The Library; the outside office darkens and fog-blurs (1:40–2:05).
6. Send messages in the Chat_Panel across Nearby, Everyone, and a Direct_Message (2:05–2:25).
7. Open a Cursed_Bookshelf link in The Library and draw on the Chalkboard whiteboard in the Séance Conference Room (2:25–2:55).
8. Turn on Lights_On_Mode and show the same meanings in the calmer view (2:55–3:15).
