# How Kiro was used to build Hollowmere

This page describes how Kiro (specs, steering files, and agent hooks) was used to build Hollowmere. The numbers come from the files in this repository.

## Specs

The whole project is one spec, `.kiro/specs/hollowmere/`, written with the requirements-first workflow:

- `requirements.md` has 34 numbered requirements, from arrival and Avatars to deployment and the submission write-up. Each requirement has acceptance criteria that tasks and tests refer to by number (for example `Requirements 34.13`).
- `design.md` describes the architecture and lists 54 correctness properties. Each property names the rule it checks, so a task can say "write the property test for Property N".
- `tasks.md` is the implementation plan. It has 25 top-level tasks and 81 numbered sub-tasks. Tasks 1–6 build the monorepo, the asset pipeline, the map, movement and the single-player client. Tasks 7–21 add the server, multiplayer, Avatars, proximity audio and video, private areas, chat, interactive objects, the People_Panel, atmosphere and Lights_On_Mode, then performance, mobile mode and packaging.
- Three sections were added after the first version, and are numbered out of order so the earlier numbers stay stable: task 22 (deployment), task 23 (rework of the art and map into the Hollowmere Office), and tasks 24 and 25 (visual polish and fixes to the remaining visual issues). The notes at the end of `tasks.md` explain the ordering.

## Steering files

`.kiro/steering/` holds four files that Kiro reads for every task:

| File               | What it guides                                                                                                                                                    |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `product.md`       | What Hollowmere is, the 10 Areas of the office, the rule that every spooky element has one UI job, the P0 scope, the originality rule, and the timed demo script. |
| `art-direction.md` | The 32×32 top-down view, the depth rules, the office look, the fixed 64-color Hollowmere_Palette, color meaning rules, and the haunted UI chrome.                 |
| `tech.md`          | The stack (React, Phaser 3, Vite, Colyseus, LiveKit, Yjs, Prisma), the architecture rules, the testing rules, and the common commands.                            |
| `structure.md`     | The package layout, what may be imported where (`shared/` has no browser or Node-only code), and the naming conventions.                                          |

The palette in `art-direction.md` is the single source for asset colors. `shared/src/palette.ts` mirrors it and `npm run assets:check` rejects any pixel outside it.

## Agent hooks

Two hook files are in `.kiro/hooks/`:

- `regenerate-assets.json` runs `npm run assets && npm run assets:check` when a TypeScript file under `scripts/` is saved or created, so the generated art always matches the generators and stays inside the palette.
- `test-on-save.json` runs `npx vitest --run` when a `.ts` or `.tsx` file under `src/` in `client`, `server`, `shared` or `scripts` is saved.

## Process

- **Task-by-task execution.** Tasks were run one at a time. Each run was handed to a sub-agent, which read the requirements, design and task text, implemented that task only, and ran the tests. Checkpoint tasks (6, 10, 13, 16, 19 and 21) stop for a full test run before the work continues.
- **Deterministic Asset_Generator.** Every sprite, tile, icon, UI ornament, effect and sound is produced by scripts in `scripts/` (`npm run assets`). Running it twice gives byte-identical files. No third-party art, icon sets or web fonts are used.
- **Property-based testing.** The design defines 54 properties to be tested with fast-check, at least 100 runs each. In the task list these tests are optional sub-tasks (marked `*`) and most of them have not been written. At the time of writing, fast-check is a dev dependency, and the only test file that uses it is `shared/src/contrast.test.ts`, which has a helper check for the contrast ratio (Property 46). The rest of the suite is example-based unit and integration tests, which pass with `npm test`.

## How the work was steered

The first version of the art and map was a medieval manor, as the early spec described. After the first render, the user redirected the look to a modern, bright office decorated for Halloween. The user supplied reference screenshots of other gathering apps, and these were used for the look only: no art was copied or traced. The change went through the spec rather than around it. The requirements, design, steering files and a new task 23 were rewritten for the Hollowmere Office, and tasks 24 and 25 then fixed visual problems found in later renders (floors, walls, furniture detail, camera zoom). Completed tasks 1–6 keep their original manor wording, and task 23 replaces their output.

## Demo

The demo script, timed for a 2:30–3:30 video, is in the Demo Script section of `.kiro/steering/product.md`.
