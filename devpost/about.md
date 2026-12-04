## Inspiration

Remote work lost the small conversations. Nobody wanders over to your desk, nobody overhears a chat on the sofa and joins in, and every "got a minute?" turns into a calendar invite. Pixel-art gathering worlds bring some of that back: you get a place to walk around in, and being near someone is enough to start talking.

I wanted to build one for Halloween, and I wanted the costume to do a job. Candles, fog and ghostly glows are easy to sprinkle over a map, and too much of them makes it hard to find anything. So I set one rule from the start: every spooky effect has to tell you something, and it only shows while that thing is true.

## What it does

Hollowmere is a multiplayer, pixel-art office that runs in a browser tab. Open an invite link, dress up as a Halloween character, and walk around the Hollowmere Office with everyone else who has the link. Walk up to someone and a video call opens. Walk away and it fades out.

There is no account, email or password. You build a costume, check your camera and microphone in the Séance Mirror, and rise from a grave in the Pumpkin Patch courtyard. The target is talking to someone within 60 seconds of opening the link.

- **Costumes:** eight bodies (bedsheet ghost, skeleton, zombie, vampire, witch, plague doctor, headless gentleman and porcelain doll), with outfits, headwear, accessories, a tint and an aura.
- **Proximity calls:** within 3.5 tiles of someone, you hear and see them. Their face appears in the Portrait Bar at the top of the screen, and their voice gets quieter as you walk away until the call closes.
- **Ten rooms:** a lobby, an open office, a break room with cauldron coffee pots, a lounge, a game room with ping-pong, and four private rooms (the Séance Conference Room, the Library, a Focus Room and the Crypt Server Room). Inside a private room you hear everyone in that room and nobody outside it.
- **Chat:** Nearby, Everyone and direct messages.
- **Things to use:** a Cursed Bookshelf that opens links, a chalkboard whiteboard that people draw on together, and a People panel with Locate and Follow.
- **Quick hellos:** wave at someone across the office, knock on a private room's door, ring someone to come over, or float one of six pixel reactions above your head.
- **Screen sharing:** shown only to the people who can already hear you.
- **Roles:** the owner and admins can change roles, kick, ban, rename the Space and replace the invite link.

The office is bright and colourful by default. The haunted effects appear only while they mean something:

- A candle flame over someone's head, and a glowing frame around their portrait, means that person is talking.
- When the rest of the office goes dark and foggy, you're inside a private room.
- A faint cyan glow on an object means you can press X to use it.
- A glowing ghost path on the floor leads to the person you chose to Locate.

**Lights-On Mode** is the calm view. It removes flicker, fog drift, blur and screen shake, but every one of those meanings still reads. It turns on by itself when your system asks for reduced motion.

## Try it

1. Open the invite link and wait for the lantern to finish loading.
2. Build your costume in the Summoning screen.
3. Allow your camera and microphone in the Séance Mirror (you can join with them off), and join.
4. Walk with the arrow keys or WASD, or click a spot on the floor.
5. Walk up to another visitor to start a call. Open a second browser window with the same link if you're on your own.
6. Step into the Library or the Séance Conference Room to see the private-room view, and press X next to a glowing object to use it.

To run it locally (no database, LiveKit server or API key needed; audio and video are off in this mode):

```bash
git clone https://github.com/Abdulla09/Hollowmere.git
cd Hollowmere
npm install
npm run dev:server    # terminal 1
npm run dev:client    # terminal 2
npm run create-space  # terminal 3: prints an invite link
```

## How I built it

Hollowmere is a TypeScript monorepo with four packages:

- `client`: React for the panels and menus, Phaser 3 for the world, Vite for the build.
- `server`: the World Server on Colyseus, with Prisma and PostgreSQL in production or an in-memory store for local runs.
- `shared`: the rules both sides need (movement, pathfinding, proximity, permissions, rate limits). It has no browser or Node-only code, so the client and server run the exact same functions.
- `scripts`: the asset generator, dev tools and the deploy smoke test.

![How Hollowmere fits together](https://raw.githubusercontent.com/Abdulla09/Hollowmere/main/devpost/diagrams/architecture.png)

### The server decides, the client predicts

![Moving one tile: predict, confirm, correct](https://raw.githubusercontent.com/Abdulla09/Hollowmere/main/devpost/diagrams/movement-sequence.png)

The World Server is authoritative. It accepts at most one step per 200 ms per person and decides where everyone is. The client doesn't wait for it: your character moves the moment you press a key, and each step is recorded as pending. When the server confirms a tile, that step and everything before it are confirmed. If the server puts you somewhere else, or a step goes unanswered for a second, the client snaps back to the server's tile. Rejected steps are batched into at most one correction per 150 ms, so a laggy connection doesn't flood you with jumps.

### Who hears whom

![Who hears whom](https://raw.githubusercontent.com/Abdulla09/Hollowmere/main/devpost/diagrams/proximity.png)

Audio and video run through LiveKit, but LiveKit doesn't decide who is connected. The server does. A pure function in `shared/` takes everyone's position and returns the pairs of people who should hear each other: two people connect within 3.5 tiles and disconnect past 4.5 tiles, so standing on the edge doesn't flicker the call on and off. People in the same private room always connect, and nobody connects through a private room's walls. The server compares that set with LiveKit's current state and only sends the changes.

On the client, volume is 100% within one tile and falls in a straight line to zero at the disconnect distance. The candle flame lights when a person's microphone stays above −45 dBFS for 100 ms and goes out after 500 ms of quiet, so it doesn't flicker between words.

### Every pixel comes from a script

![Every pixel comes from a script](https://raw.githubusercontent.com/Abdulla09/Hollowmere/main/devpost/diagrams/asset-pipeline.png)

There is no downloaded or hand-drawn art. Every tile, sprite, icon, UI ornament, effect and sound is made by TypeScript generators I wrote in `scripts/`. They draw onto plain pixel grids with no blending, using a seeded random number generator, so running `npm run assets` twice gives byte-identical files. The PNG writer refuses any colour outside the fixed 64-colour Hollowmere palette, and `npm run assets:check` checks the whole folder again, along with every tile and character frame being 32×32.

Characters are built from layers (aura, body, outfit, accessory, headwear) with a frame for every direction, idle and walk. That gives a lot of costume combinations from a small set of generators. The office map is generated too, as a Tiled-format file with floor, wall, object and above-avatar layers, so you walk behind tall plants and in front of sofas.

### The whiteboard

The chalkboard in the Séance Conference Room uses Yjs, so two people drawing at once see their strokes merge instead of overwrite each other. The server keeps one document per board in memory, relays each change to the other people looking at it, and caps update and document sizes.

## How Kiro shaped the build

### Specs

The whole project is one spec, `.kiro/specs/hollowmere/`, written requirements-first. It has 56 requirements with numbered acceptance criteria, from arriving and building a costume to deployment and this write-up. The design lists 76 correctness properties, and the task list breaks the work into tasks with checkpoints that stop for a full test run. I worked through the tasks one at a time, and every task points back to the requirement numbers it covers.

### Steering

Four steering files are read on every task. `product.md` has the ten rooms, the "one spooky effect, one meaning" rule and the timed demo script. `art-direction.md` has the 32×32 top-down view, the depth rules and the palette down to its hex codes. `tech.md` has the stack and the architecture rules, and `structure.md` says what each package may import. New rooms, icons and effects all came out in the same style without me restating it.

### Hooks

Two agent hooks are in `.kiro/hooks/`. Saving a generator script reruns `npm run assets` and the palette check, so the art in the repo always matches its generators. Saving a source file runs the test suite.

### Property tests from the specs

The repo has 180 test files across the client, server, shared rules and asset scripts. The newer features have fast-check property tests taken straight from the design's correctness properties: permissions only grow with rank, there is always exactly one owner, a new invite link turns the old one off, the rate limiter never lets too much through, and screen shares only reach people who can hear you.

## Challenges I ran into

### The manor that became an office

The first spec described a dark medieval manor, and I built it. After the first render it was clear that a dark map is a bad place to spend a workday. I changed the whole look to a bright modern office decorated for Halloween. That change went through the spec rather than around it: the requirements, design and steering were rewritten, and a new task replaced the manor art and map. Two more tasks then fixed what later renders showed: the floors, the walls, the furniture detail and the camera zoom.

### Making spooky readable

My first idea was fog and darkness everywhere. It looked moody, and you couldn't find anyone. The one-meaning rule fixed that: the office stays bright, and darkness only appears when you step into a private room, to show that the rest of the office can't hear you. Lights-On Mode was harder than switching effects off, because every meaning had to survive. The private-room view became a still 55% dim with no blur, the speaker's flame became a single steady frame, and the ghost path stopped pulsing.

### Calls that don't flicker

If a call opens and closes at the same distance, two people standing on the line keep connecting and dropping. Opening at 3.5 tiles and closing at 4.5, with a volume fade in between, made walking away feel like leaving a conversation rather than hanging up.

### Pixel art without an artist

With no artist and only 64 colours, every shading ramp, outline and drop shadow had to be written in TypeScript and checked by eye after each change. Depth was the hardest part: walls two tiles tall, furniture spread over several tiles, and an above-avatar layer so you can walk behind things.

## Accomplishments that I'm proud of

- Open a link, pick a costume, and be talking to someone in under a minute, with no account.
- Calls that open and fade as you walk, and private rooms that really are private.
- A whole office, eight costumed bodies, icons, effects and sounds, all generated by my own scripts in one palette.
- A Halloween theme that stays readable, and a calm mode that keeps every meaning.
- Roles, moderation, quick interactions and screen sharing on top of the core, all checked on the server.

## What I learned

Writing a theme down as rules works better than describing a mood. "One spooky effect, one meaning" and an exact palette in the steering files kept every new piece consistent. I also learned that specs matter most when the plan changes: when the manor became an office, rewriting the spec first meant the new art replaced the old cleanly instead of piling on top of it. And in a multiplayer world, small numbers decide how it feels: a 150 ms correction window, a one-tile gap between connecting and disconnecting, a 500 ms wait before the flame goes out.

## Why there's no sign-up

A virtual office only works if people actually turn up, and every form between the invite link and the first conversation loses someone. So there is no account, email or password: you open a link, pick a costume and you're in. The owner can still run the Space, because roles, kicks, bans and a fresh invite link all work without anyone signing up.

## What's next for Hollowmere

Claimable desks with name plates and topic channels with threads in chat (both already specified), then a minimap, a map editor, and more maps after the office.
