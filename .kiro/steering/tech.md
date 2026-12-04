# Hollowmere Tech Stack

Hollowmere is a TypeScript monorepo using npm workspaces (`shared`, `client`, `server`, `scripts`) on Node.js 22 or later (the Colyseus 0.18 server needs it). All packages compile with TypeScript strict mode from `tsconfig.base.json`.

## Stack

- **Client**: React for panels, screens, and UI chrome; Phaser 3 for world rendering (tilemaps, Avatars, lighting, Atmosphere); Vite as bundler and dev server. React and Phaser share state through a small typed event bus.
- **Server**: Node.js with Colyseus authoritative rooms (one room per Space) patching state at 15–20 Hz. The server also issues LiveKit tokens, computes media subscriptions from authoritative Presence, routes chat, and serves Spaces and Temporary_Sessions.
- **Media**: LiveKit (WebRTC SFU), one LiveKit room per Space. The server drives who hears whom by updating subscriptions; clients never grant themselves audio.
- **Whiteboard**: Yjs documents, one per Chalkboard, hosted by the World_Server.
- **Persistence**: PostgreSQL via Prisma.
- **Maps**: Tiled-compatible JSON Map_Files, parsed by the same `shared` Map_Loader on client and server.
- **Audio**: Web Audio API for synthesized ambient sound and UI sounds, plus pre-generated WAV files from the Asset_Generator.

## Architecture Rules

- The World_Server owns all Presence. Clients send movement requests, predict the local Avatar, and reconcile to authoritative patches.
- Pure logic (map parsing and printing, collision, pathfinding, proximity geometry, volume curves, chat routing, Avatar_Config serialization, validation) lives in `shared/` and has no browser or Node-only dependencies, so client and server run identical rules.
- Validation returns the `Result<T>` shape: `{ ok: true, value }` or `{ ok: false, error: { field, message } }`. Do not throw for expected validation failures.
- The client loads images, audio, and fonts only from the repository's assets and bundled fonts. No runtime requests to third-party origins for art or fonts.

## Testing

- Vitest is the test runner (`npm test` runs `vitest --run` once and exits).
- Property-based tests use fast-check with at least 100 runs per property. Tag each property test with a comment `Feature: hollowmere, Property N: <title>` and a `**Validates: Requirements X.Y**` line linking it to the design.
- Unit tests sit next to the source file with a `.test.ts` suffix.
- Tests exercise real logic; do not mock `shared/` functions to make tests pass.

## Common Commands

- `npm install`: install all workspaces.
- `npm test`: run the full test suite once.
- `npm run typecheck`: build-mode type check of every package.
- `npm run lint` and `npm run format:check`: ESLint and Prettier.
- `npm run assets`: regenerate every asset into `assets/` (added with the Asset_Generator).
- `npm run assets:check`: verify palette compliance, required assets, and 32×32 sizes (added with the asset check script).
