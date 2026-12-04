## Inspiration

Working from home, we both missed the small stuff. Turning to someone with a quick question. Overhearing a conversation and joining in. On video calls, every chat has to be scheduled, and nobody just "drops by" a meeting link.

So we built an office you can walk around in. If you want to talk to someone, you walk over. When you're done, you walk away. And since it's Kiroween, we decorated the place for Halloween.

![The Hollowmere Office](https://raw.githubusercontent.com/Spectre7869/hollowmere/main/devpost/gallery/01-thumbnail.png)

## What it does

Hollowmere is a pixel-art Halloween office where you can wander, meet people and let conversations happen naturally. It runs in a browser tab. There's no account and nothing to install.

You pick a costume (ghost, skeleton, vampire, witch and a few more), check your camera in the Séance Mirror, and rise from a grave in the Pumpkin Patch. The office is right up the path.

**Walk up to someone and you're on a video call.** Their face shows up at the top of the screen, and a little candle appears over whoever is speaking. Walk away and their voice fades out until the call ends, the same way you'd step out of a conversation in a real office.

![Walking up to someone starts a call](https://raw.githubusercontent.com/Spectre7869/hollowmere/main/devpost/gallery/18-walk-up-call.png)

**Private rooms are actually private.** Step into the Library or the Séance Conference Room and the rest of the office goes dark. Everyone inside can hear each other, and nobody outside can.

![Inside the Library, the rest of the office goes dark](https://raw.githubusercontent.com/Spectre7869/hollowmere/main/devpost/gallery/23-private-room-call.png)

We gave ourselves one rule for the Halloween look: **every spooky effect means exactly one thing.** A candle means someone is talking. Darkness means you're in a private room. A cyan glow means you can use something. So the spooky bits aren't just decoration; they tell you what's going on.

Other things you can do:

- **Use things that glow.** Press X near the chalkboard and draw with everyone in the room, live. The bookshelves hold shared links.
- **Find people.** The People panel shows who's here, and you can Locate or Follow anyone.
- **Chat, wave, react, and share your screen** when talking isn't enough.
- **Lights-On Mode** turns off the flicker and fog if you'd rather work in a calm office.

![The shared chalkboard](https://raw.githubusercontent.com/Spectre7869/hollowmere/main/devpost/gallery/19-chalkboard.png)

### The Halloween games

Once the main idea worked, we wanted the office to be fun to wander around in, not just useful.

- **Wisp**, the ghost at the front desk, greets new people, gives the tour, and tells very bad jokes ("What do you call a ghost in the server room? A cache phantom.").
- **Candy Hunt:** there's a candy hidden in every room. The counter sits in the corner of the screen.
- **Trick or Treat:** knock on a private room's door, and the people inside choose. A treat gives you a bonus candy. A trick gets you a puff of ghostly mist.
- **The crystal ball** in the Séance room tells your fortune ("Your next deploy will go smoothly").
- **Ghost Postcard** saves a framed picture of the moment.

![Wisp at the front desk](https://raw.githubusercontent.com/Spectre7869/hollowmere/main/devpost/gallery/17-wisp.png)

![Trick or treat at the Library door](https://raw.githubusercontent.com/Spectre7869/hollowmere/main/devpost/gallery/21-trick.png)

### On a phone

On a phone, a joystick shows up right under your thumb wherever you touch, and the toolbar folds into one Menu button. You can also switch to tap-to-move in Settings, and drag people's video faces out of the way.

![Floating joystick and the phone menu](https://raw.githubusercontent.com/Spectre7869/hollowmere/main/devpost/gallery/25-phone.png)

## How we built it

Hollowmere is a TypeScript monorepo:

- **client:** React for the panels and Phaser 3 for the world
- **server:** Colyseus, which owns everyone's position and checks every move
- **shared:** the rules both sides need (movement, pathfinding, who's close to whom, permissions), so the client and server run the same code
- **LiveKit** for audio and video, **Yjs** for the shared chalkboard

![Architecture](https://raw.githubusercontent.com/Spectre7869/hollowmere/main/devpost/diagrams/architecture.png)

The call logic is simple on purpose. Every time someone moves, the server works out who is close to whom and tells each player who they should hear. The client turns that into a call and fades the volume with distance.

![How proximity calls work](https://raw.githubusercontent.com/Spectre7869/hollowmere/main/devpost/diagrams/proximity.png)

![What happens when you move](https://raw.githubusercontent.com/Spectre7869/hollowmere/main/devpost/diagrams/movement-sequence.png)

**All the art is made by code.** There are no art packs. Every tile, character part, icon, effect and sound comes from generator scripts in the repo, using one 64-colour palette. A check fails the build if a single pixel uses a colour outside the palette.

![The asset pipeline](https://raw.githubusercontent.com/Spectre7869/hollowmere/main/devpost/diagrams/asset-pipeline.png)

## How Kiro shaped the build

We used two Kiros on the same project, and they shared one `.kiro` folder.

**Kiro IDE: building it from a spec.** Abdullah started with a requirements-first spec instead of code. `requirements.md` had 56 numbered requirements with acceptance criteria. `design.md` had the architecture and 75 correctness properties, each pointing back to a requirement. `tasks.md` had 26 tasks, with checkpoints that stop for a full test run. Kiro logged 157 task runs over four days.

Two things helped most:

- **Steering files.** Kiro reads four files on every task: product, art direction, tech and structure. The art direction file has our palette down to the hex codes, plus rules like "walls are two tiles tall" and "light comes from the upper left". Because Kiro reads those every time, new art kept coming out in the same style.
- **Hooks.** One hook regenerates the sprites and checks the palette whenever a generator script is saved. Another runs the tests whenever a source file is saved. Nobody had to remember either one.

The spec also saved us when we changed our minds. The first version was a dark, gloomy manor, and after the first render it was clear nobody wants to work there all day. Instead of patching the art, we changed the requirements, the design and the steering, and Kiro rebuilt the look through a new task.

**Kiro Web: polishing it from a phone.** With the game working, Mujtaba opened it on a phone. It worked, but it felt cramped, and there wasn't much to do besides talk. So each round of play-testing became a short, exact prompt in Kiro Web. Kiro Web added a new requirement and task to the same spec, built it with tests, committed each sub-task on its own and opened a pull request. We ran the full test suite and a two-device live test on every pull request before merging.

That loop gave us six pull requests in one evening: the floating joystick and phone layout, the tutorial, Wisp, Candy Hunt, Trick or Treat, the crystal ball and the Ghost Postcard. The best prompts pointed Kiro at code that already existed. For example, "mirror the Wave handler exactly" got us a Trick or Treat message with the same permission checks and rate limits as the rest of the server.

In the end the spec has 63 requirements and 32 tasks, and the project has 212 test files with 2,181 tests passing, including the fast-check property tests. Full timeline: [KIRO.md](https://github.com/Spectre7869/hollowmere/blob/main/KIRO.md).

## Challenges we ran into

- **Making "near" feel right.** If calls start too easily, you hear the whole room. If they start too late, it feels broken. We tuned the distance and added a smooth fade so walking away feels natural.
- **Spooky but readable.** Our first dark map looked great in a screenshot and was miserable to use. The one-meaning rule fixed that.
- **Phones.** Small screens, rounded corners, thumbs covering the screen. The floating joystick and the single Menu came from a lot of being annoyed on a real phone.

## Accomplishments that we're proud of

- The main idea works with no explanation: people walk over and start talking.
- Every sprite and sound is ours, made by code, in one consistent style.
- One spec carried the whole project, across two people and two different Kiros.

## What we learned

- Write your theme as rules, not as a mood. "Every effect has one meaning" and an exact palette gave Kiro something it could follow.
- Change the spec, not just the code. When we changed direction, going through the requirements and the design kept the project clean.
- Small, exact prompts beat big vague ones. Each one became one tidy pull request.

## Why there's no sign-up

A virtual office only works if people actually show up, and every form between the invite link and the first conversation loses someone. So there's no account, email or password. You open a link, pick a costume, and you're in. The owner can still run the space: roles, kicks, bans and a fresh invite link all work without anyone signing up.

## What's next for Hollowmere

Desks you can claim with your own name plate, and topic channels with threads in chat (both already in the spec). After that, a minimap, a map editor, and more maps beyond the office.
