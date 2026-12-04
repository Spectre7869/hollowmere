# Hollowmere Repository Structure

The repository is split into one shared library, two runtime packages, one asset-generation package, and the generated assets directory. Put code in the package whose rules it follows, and keep anything that both client and server need in `shared/`.

## Top-Level Layout

| Path | Contents |
|---|---|
| `shared/` | Pure TypeScript logic used by client and server: map loading and printing, collision, pathfinding, proximity, volume curve, chat routing, Avatar_Config, palette, validation. This is the property-tested core. |
| `client/` | The Hollowmere_Client: React UI (panels, screens, chrome), the Phaser World_Renderer, the Movement_Controller, the Interaction_System, the Audio_Engine, and the LiveKit client. |
| `server/` | The Node.js server: World_Server (Colyseus rooms), Space_Service, Session_Service, Media_Service, Chat_Service, Prisma schema and data access. |
| `scripts/` | The Asset_Generator (`generate-assets.ts` plus one generator script per asset group) and the asset check script (`check-assets.ts`). |
| `assets/` | Generated output only: sprite sheets, tiles, icons, UI ornaments, the part catalog, and sound files. Regenerate with `npm run assets`; never hand-edit. |
| `.kiro/steering/` | Steering files: `product.md`, `art-direction.md`, `tech.md`, `structure.md`. |
| `.kiro/specs/` | Specs (requirements, design, tasks). |
| `.kiro/hooks/` | Agent hooks, such as regenerating assets when a generator script changes and running tests when a source file is saved. |

The whole `.kiro` directory is tracked in version control; no ignore rule may exclude anything under it.

## Package Conventions

- Each package has `src/` for source and its own `tsconfig.json` extending `tsconfig.base.json`; build output goes to `dist/` and is not committed.
- `shared/src/index.ts` is the barrel export. Client and server import from `@hollowmere/shared`, never from deep paths into another package.
- `shared/` must not import from `client/`, `server/`, or `scripts/`, and must not use DOM, Phaser, React, Colyseus, LiveKit, or Prisma APIs.
- Tests live next to their source as `*.test.ts`.
- Map_Files are Tiled-compatible JSON and are read by both client and server through `shared`'s `parseMapFile`.

## Naming

- Files use kebab-case (`check-assets.ts`, `map.ts`); React components use PascalCase file names (`ChatPanel.tsx`).
- Glossary terms from the spec (Avatar_Config, Private_Area, Portrait_Bar, and so on) map to PascalCase types and camelCase values in code (`AvatarConfig`, `privateAreaIdAt`).
- Palette color ids from `art-direction.md` map to constants in `shared/src/palette.ts` (for example `moss-green` becomes `MOSS_GREEN`).
