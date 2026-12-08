# Task record: A7d, parity on sample data: Tools, Team Hub (three), Customer panel, Index

This is the G7 record. Only measured values appear; anything not measured says so. **Draft:** the reference pictures do not exist yet. This lane had no `design-ref/`, so the design side was never rendered and nothing was compared at 0 pixels; the pictures and their gate results are the coordinator's re-make (marked "pending" below).

| Field | Value |
|---|---|
| Task | A7d of the app plan (4.1, A7a to A7d block): the Tools, Team Hub (Conversations), Team Hub Customers, Team Hub People, Customer panel and Index artboards are 0-pixel copies in the sample test build, every tab and state they draw, through the port tool and the A4 to A6 frame and kit |
| Approved | Carson DeYoung: working through the plan's tasks in order without stopping (2026-11-06; question 25, 2026-11-16). Design pin "Pin now, build app" (2026-11-25). The picture cap raised to 60 MB (2026-12-08, per A7c's record) |
| Goal | Plan 4.1, A7d "Done when": its artboards are 0-pixel copies in a test build; no production address changes |
| Branch | `claude/a7d-parity`, built from main; A7c's branch (`origin/claude/a7c-parity`) is not merged yet. No commit, push or pull request by the worker; no CI run triggered |
| Effort | Not measured |
| Wall clock | 2026-12-08 from 16:14 UTC (first timestamp) to about 16:55 UTC. The canvas run for the six pages: 16:35:43 to 16:42:33 UTC (6.8 min of tests) |
| Provider wait, user wait | Not measured |
| Cost | $0: no paid service, purchase or package. The pinned image was already on the machine. Model usage is Carson's own |
| Exit lines | F.8 ($0 new spend): passed. No other rev 17 exit line is touched |
| Legal audit | None: no legal or licensing point arose |
| Review | Not yet |

## What was built

The six pages were already ported by the port tool (A1b) and drawn in the office frame by A4 to A6, so the work is the proof and the gate around them, not new screens:

- **No new generated screen, style or logic file.** `app/ui/generated/{Tools,TeamHub,TeamHub-Customers,TeamHub-People,CustomerDrawer,Index}.tsx`, `app/styles/pages/*.css` and `app/ui/legacy/*.logic.ts` are what `npm run port` writes; `port:check` finds 110 files match. Production routes and addresses are unchanged (`npm run build` and `draft:check:prod` pass).
- **`tests/visual/cases-a7d.ts`** (new): 57 cases (`A7D`), added to `CASES` by one import and one `CASES.push(...A7D)` in `capture.ts`, after A7b's push. 12 plain pages, whole, as the Owner at 1440 x 900 and 390 x 844 (`tools-…`, `teamhub-…`, `teamhub-customers-…`, `teamhub-people-…`, `customer-panel-…`, `index-…`). 45 extra views, each the first screen only and each with `shows` (and `steps` where a press opens it):

  | Page | Extra views |
  |---|---|
  | Tools (15) | the four other tools at their own addresses (`/tools/notes`, `/tools/tasks`, `/tools/inbox`, `/tools/stats`; `designHash` `#tool-<x>` on the design); the General contractor on Calendar and Activity, Gabe on Tasks and Website, Eli on Activity; Calendar's empty company, unavailable and offline (390); the new appointment sheet (P-20), the task lists (PG-LISTS), filing a website request as a lead (P-15) |
  | Team Hub (6) | the Channels tab; Gabe; the General contractor; the empty company; offline (390); the new chat sheet (PG-NEW) |
  | Customers (4) | Gabe; the General contractor; the empty company; the send-text hand-off (P-30) |
  | People (7) | the Project manager; the General contractor; the empty company; unavailable; offline (390); the invite sheet (PG-INV); a person's more menu (PG-MENU) |
  | Customer panel (4) | Gabe; the General contractor; unavailable; the customer switcher (PG-SWITCH) |
  | Index (9) | the Project manager; Gabe; Eli; the General contractor; the empty company; loading; offline (390); the export sheet (PG-EXP); the merge sheet (P-126) |

  - Every role case's `shows` is the "Viewing as" banner (`.sh-vab`), so it fails if the role was not applied. The roles chosen are the ones whose text differs from the Owner's beyond the banner (a text comparison of each page for each role, as measured below).
  - **The Customer panel's address** is `/team/customers?customer=pat-lindgren`: the panel over the design file's default page, on the design's default customer (the logic's own comment: "default Pat Lindgren"), the address plan 1.2 gives (`?customer=<id>`). `pickBoard` puts the same `#customer=pat-lindgren` on it that the design's own link carries.
  - Not covered, for size: the Team Hub's Folders and Teams tabs, the other Index tabs, Tools' calendar event, mention and job pickers and reply sheet, the voice-call, add-people and file sheets, Eli and the Project manager on most pages. Loading is covered on the Index only.
- **`capture.ts`**: the import and the push, and the new step `{ scroll: selector }` (identical text and position to A7c's change, so the two merge clean). The comment above the push says what it is. No existing case was changed; the new ids are unique (`a7d-cases.test.ts` checks every id in `CASES`).
- **Canvas gate**: the six pages added at depth top (`tests/e2e/canvas-gate/pages.ts`, after A7b's rows, with a comment; `visual-gate.test.ts` holds the list). The Customer panel's page has a query string: the crawl compares `location.href` without its hash to the address as it stands, and the query stays, so it is crawled as `/team/customers?customer=pat-lindgren` (71 presses, 38 popups: it works as it is).
- **Style-collision report**: A7c's exact change to `tools/port/style-collisions.mjs` (`report(pages, title, test)` and the two text lines), applied unchanged, so the two lanes merge clean. `docs/tasks/A7d-style-collisions.md` (six sheets) is written by that tool and held current by `tests/unit/style-collisions-a7d.test.ts` (3 tests). A7a's report is byte for byte unchanged.
- `tests/unit/a7d-cases.test.ts` (5 tests): the 12 plain pages are whole as the Owner at both sizes, the other views are first screens that name what they show (40 to 60 of them), every case's board is in the pinned design and at its address, each page's roles and the panel states are covered and each role case shows the banner, the six pages are in the canvas gate at depth top.
- `tests/visual/README.md`: the A7d paragraph (marked "the pictures are not made yet").

## App-side measurement (pinned image, Chromium 153, `--cpus=2`, `CI=true`, after `npm run sample:build`)

A scratch spec (not committed) ran each case through `capture.ts`'s own `newCaseContext` and `shoot()` against the sample build: the case's props and storage set, its steps run, its `shows` element required wholly in the window before and after the viewport picture, page errors collected, the PNG written to a scratch folder (never to `tests/visual/goldens`; no `visual:remake` was run).

| Result | Value |
|---|---|
| Cases | 57 of 57 pass (`shows` on screen, no page error). Run 5 times: 57 of 57 each time |
| Bytes, as the browser writes them (before the pictures are compressed) | 10,198,137 in all: the 12 plain pages 2,854,527 (Tools 440,618; Team Hub 416,838; Customers 587,469; People 558,471; Customer panel 408,620; Index 442,511) and the 45 extra views 7,343,610 (Tools 2,148,311; Team Hub 1,026,525; Customers 838,226; People 1,259,936; Customer panel 737,299; Index 1,333,313). The largest picture is `teamhub-customers-390x844` at 341,690 |
| Estimate when compressed | About 9.0 MB, if oxipng saves what A7b's pictures show (8,024,310 + 2,770,377 down to 7,101,328 + 2,432,301: 11.5 %). Not measured: oxipng is not installed here |
| Cap | Main with A7b holds 34.0 M; with A7c (5.2 M) the folder is 39.3 M of 60 MB (A7c's raised cap); with A7d's estimated 9.0 M about 48.3 M, 80 %. Not measured: the pictures are the re-make's |
| Not deterministic | **`teamhub-customers-1440x900` gave 3 different pictures in 12 runs** (245,779 bytes in 8; 245,040 in 3; 245,306 in 1), all in the conversation thread (x 554 to 1044, y 253 to 572). The cause: `pgScrollEnd` (`TeamHub-Customers.logic.ts`, line 244) scrolls the thread to its end in a 0 ms timeout; under the capture's frozen clock the thread's `scrollTop` was 19 in 7 of 10 runs and 0 in 2 (`scrollHeight` 343, `clientHeight` 324), and the same page opened without the capture's frozen clock gave 19 in 12 of 12. Every other case gave the same picture in all 5 runs (the other Customers cases, Team Hub (5 px of scroll), and the panel, which share the function, included). The design side has the same function, so the reference may be the 19 or the 0 picture; the gate's two fresh retries (`FRESH_RETRIES`) pass a case that matches on any of its three tries. See open question 2 |

## Pixel results

**Pending the coordinator's re-make.** Not measured: the design side, the reference pictures, `npm run visual`, `visual:remake -- --check`, and the picture size. `visual-gate.test.ts` fails two tests until the pictures exist (below).

## Checks

| Check | Result |
|---|---|
| `npm test`, 2026-12-08 | 155 files passed, 1 file failed, 1 skipped (157): 2,865 tests passed, **2 failed**, 5 skipped, 1 to do, 85.8 s. Both failures are in `tests/unit/visual-gate.test.ts` and have the one cause, that the 57 new cases have no reference picture yet: "the comparator (zero tolerance) > reads the browser's own screenshots" (ENOENT on `tools-1440x900.png`) and "the reference pictures > are exactly the manifest's pictures, one per case, each with its recorded hash" (the list of pictures lacks the 57). No other test failed, the new `a7d-cases` and `style-collisions-a7d` tests and the depth-list test included |
| `npm run typecheck` | Passed |
| `npm run port:check` | Passed: 110 generated files match a fresh port |
| `npm run secrets:check` | Passed: 1,316 files, no credentials |
| `npm run licenses:check` | Passed: 182 production packages, no copyleft |
| `npm run constants:check` | Passed (constants.md 0.5, rules pack 0.1) |
| `npm run build`, `draft:check:prod` | Passed (163 files scanned, 11 sentinels); no production file changed |
| `npm run canvas-gate` for the six pages (`-g`), `CANVAS_GATE_DEPTH` unset as `pages.ts` sets depth top, `--cpus=2`, `CI=true`, pinned image, 16:35:43 to 16:42:33 UTC, after `sample:build` | 48 passed, 12 skipped (checks 1 and 2, the outside detector, on each page), 0 failed, 6.8 min of tests. Presses and popups: Tools 87 and 52; TeamHub 81 and 39; TeamHub-Customers 99 and 38; TeamHub-People 76 and 37; CustomerDrawer 71 and 38; Index 93 and 29. Check 10 (the word list) had no hit on any of the six: `words.txt` is unchanged. See CI minutes below |
| `visual`, `visual:remake`, `sample:smoke`, `test:e2e` | Not run (no `design-ref/` here; no app, server or database file changed) |

## CI minutes (the canvas job)

The six pages took 6.8 min of tests in the pinned image on 2 CPUs (crawl seconds by the phase lines: Tools 77.9, TeamHub 67.5, TeamHub-Customers 69.4, TeamHub-People 61.7, CustomerDrawer 65.5, Index 63.6). `ci.yml` has `timeout-minutes: 60` for the job. The whole job with A7a, A7b, A7c and A7d together is not measured here; A7c's record gives 27.9 min for eight pages (the shell template at full depth, 14 min or so, included), and A7d's six add 6.8 min to whatever A7a to A7c measure. Not measured together.

## Open questions for Carson

1. **The size of A7d's pictures** is about 9.0 MB estimated (10.2 MB before compression) for 57 pictures, at the top of the "about 9 MB" the coordinator named. If the folder is to leave more room for A8a and A8b, the cheapest cuts are the larger popup pictures (the invite sheet, the more menu, the send-text hand-off, each about 225 to 240 KB) and Gabe on Customers (245 KB).
2. **`teamhub-customers-1440x900` is not the same picture on every load** (above): the conversation thread's scroll position is set by a 0 ms timeout that the capture's frozen clock sometimes loses. The re-make's reference may be the unlucky variant; then the gate would fail about half its runs for that case. Option for the coordinator: run the re-make's `--check` several times and keep the case only if it is stable, or choose the reference that the app draws most often (the 19-pixel scroll). The worker did not change the design's logic or the capture to hide it.

## Not done

- The reference pictures, the design-side render and every pixel result (no `design-ref/`).
- `CHANGELOG.md`, `CURRENT_STATE.md` and the plan's A7d status line, which the coordinator writes with the pictures.
- Compression of the pictures (oxipng is not installed here).
