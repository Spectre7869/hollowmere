# How Kiro built Hollowmere

Hollowmere was built by a team of two with two Kiro tools: **Abdullah** built the game in **Kiro IDE** (30 Nov to 3 Dec 2026), and **Mujtaba** turned it into a phone-friendly Halloween game in **Kiro Web** (4 to 5 Dec 2026). Every number on this page comes from files in this repository, so you can check it.

## Build timeline

Kiro IDE keeps its own log of every spec task it ran, with timestamps, in [`.kiro/specs/hollowmere/tasks.meta.json`](.kiro/specs/hollowmere/tasks.meta.json) (`executionHistory`). The first four rows come from that log; the Kiro Web rows are the merge times of its pull requests.

| When (IST) | Who and which Kiro | What Kiro did |
|---|---|---|
| Mon 30 Nov, from 01:23 | Abdullah, Kiro IDE | 53 task runs: monorepo, steering files, the asset generator, the map, movement (tasks 1 to 9) |
| Tue 1 Dec | Abdullah, Kiro IDE | 52 task runs: World_Server, multiplayer, proximity calls, private rooms, chat, People panel, Lights-On Mode (tasks 8 to 21) |
| Wed 2 Dec | Abdullah, Kiro IDE | 30 task runs: roles, moderation, screen sharing, property tests (task 26) |
| Thu 3 Dec, until 17:56 | Abdullah, Kiro IDE | 22 task runs: wave, knock, ring and reactions (task 26) |
| Fri 4 Dec | Team | Repository moved to `Spectre7869/hollowmere` for the submission, unchanged ([history](../../commits/main)) |
| Fri 4 Dec, 22:55 | Mujtaba, Kiro Web | Task 27, Req 57: mobile joystick, mobile layout, media-off display ([PR #1](../../pull/1)) |
| Fri 4 Dec, 23:31 | Mujtaba, Kiro Web | Task 27.4 to 27.11, Req 58: joystick position, overlaps, zoom, screen sharing for visitors, room banner, Follow fix, first-visit tutorial, grouped Settings ([PR #2](../../pull/2)) |
| Fri 4 Dec, 23:31 | Mujtaba, Kiro Web | Task 28, Req 59: Candy Hunt, Ghost Postcard, Trick or Treat ([PR #3](../../pull/3)) |
| Fri 4 Dec, 23:58 | Mujtaba, Kiro Web | Task 29, Req 60: phone comfort: one-menu toolbar, proper close buttons, movable video, safe areas, no text selection ([PR #4](../../pull/4)) |
| Sat 5 Dec, 00:13 | Mujtaba, Kiro Web | Task 30, Req 61: fortune crystal ball, keyboard shortcuts, ghost buddy, live headcount ([PR #5](../../pull/5)) |
| Sat 5 Dec | Mujtaba, Kiro Web | Tasks 31 and 32: floating joystick, onboarding, and Wisp the front-desk ghost ([PR #6](../../pull/6)) |

## Spec-driven development

The whole project is one spec, [`.kiro/specs/hollowmere/`](.kiro/specs/hollowmere/), written requirements-first:

- [`requirements.md`](.kiro/specs/hollowmere/requirements.md): numbered requirements with acceptance criteria, from arrival and costumes to deployment. Requirements 1 to 56 came from Kiro IDE; Requirements 57 onward were added from Kiro Web.
- [`design.md`](.kiro/specs/hollowmere/design.md): the architecture and 75 correctness properties. Each property names the requirement it checks.
- [`tasks.md`](.kiro/specs/hollowmere/tasks.md): the implementation plan. Tasks 1 to 26 came from Kiro IDE; tasks 27 onward from Kiro Web. Every task points back to the requirement numbers it covers, and checkpoint tasks stop for a full test run.

**How it compared to vibe coding.** Halfway through, the look changed from a dark medieval manor to a bright office decorated for Halloween. Because the change went through the spec (requirements, design, steering, then a new task 23), the new art replaced the old cleanly instead of piling on top of it. The same thing made the Kiro Web session easy: Kiro Web read the same spec and steering and wrote each new requirement and task in the same format, with tests next to each change.

## Steering

Four steering files in [`.kiro/steering/`](.kiro/steering/) are read on every task:

| File | What it steers |
|---|---|
| `product.md` | The 10 rooms, the rule that every spooky effect has exactly one UI meaning, the scope, the demo script |
| `art-direction.md` | The 32×32 top-down view, depth rules and the fixed 64-colour palette down to its hex codes |
| `tech.md` | The stack and architecture rules (the server decides, the client predicts) |
| `structure.md` | Which package may import what |

The strategy that mattered most: **write the theme as rules, not as a mood.** "One spooky effect, one meaning" and an exact palette meant new rooms, icons, the joystick and the tutorial all came out in the same style without restating it.

## Agent hooks

Two hooks in [`.kiro/hooks/`](.kiro/hooks/):

- `regenerate-assets.json`: saving a generator script reruns `npm run assets` and the palette check, so the art in the repo always matches its generators and never leaves the palette.
- `test-on-save.json`: saving any source file runs the test suite.

## Property-based testing

The design's correctness properties are tested with fast-check (13 test files, 100+ runs each). Kiro records each property test's last result in `tasks.meta.json` (`pbtResults`). Examples: permissions only grow with rank, there is always exactly one Owner, a fresh invite link turns the old one off, the rate limiter never lets too much through, and screen shares only reach people who can already hear you.

## Kiro IDE and Kiro Web: how they differed

| | Kiro IDE (Abdullah) | Kiro Web (Mujtaba) |
|---|---|---|
| Where it runs | On the laptop, with the whole toolchain | In a cloud sandbox linked to the GitHub repository |
| Best for | Building: long spec-driven runs, hooks firing on save | Focused changes from anywhere: one spec task at a time |
| How work arrives | Commits from the laptop | A branch and a pull request per task, with one commit per sub-task (six pull requests in one evening) |
| Testing | Full suite on save through the hook | Logic tests in the sandbox; the full suite and typecheck run before merging |

Both read the same `.kiro/` folder, so the steering and spec carried over from one tool to the other with no setup.

## What one evening of Kiro Web added

Each line is one requirement and one task in the spec, built by Kiro Web from a short prompt and reviewed as a pull request:

- **Phones:** floating joystick or tap-to-move, a one-row toolbar with a Menu sheet, proper close buttons, movable video faces, Near / Medium / Far view, safe areas for rounded screens, no accidental text selection.
- **First-time players:** a three-card tutorial, a room banner that explains private rooms, and Wisp, the front-desk ghost who gives the tour and tells jokes.
- **Halloween games:** Candy Hunt (9 candies, one per room), Trick or Treat on a knock, the Ghost Postcard, a fortune crystal ball, and a ghost buddy for finding every candy.
- **Fixes:** Follow walks to the nearest spot or the door of a private room, letters never cover video faces, visitors can share their screen.

## Numbers

- Kiro IDE: 56 requirements, 75 correctness properties, 26 tasks, 157 logged task runs over four days
- Kiro Web: requirements 57 onward and tasks 27 onward, six pull requests in one evening
- Final spec: 63 requirements and 32 tasks
- Tests: 212 test files and 2,181 tests passing, including the fast-check property tests
- Every sprite, tile, icon, effect and sound generated by code in one 64-colour palette
