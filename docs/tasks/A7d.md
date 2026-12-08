# Task record: A7d, parity on sample data: Tools, Team Hub (three), Customer panel, Index

This is the G7 record. Only measured values appear; anything not measured says so. This lane had no `design-ref/`: the reference pictures were made from the pinned design by the coordinator's re-make, on this branch, and this lane ran the gate against them (below).

| Field | Value |
|---|---|
| Task | A7d of the app plan (4.1, A7a to A7d block): the Tools, Team Hub (Conversations), Team Hub Customers, Team Hub People, Customer panel and Index artboards are 0-pixel copies in the sample test build, every tab and state they draw, through the port tool and the A4 to A6 frame and kit |
| Approved | Carson DeYoung: working through the plan's tasks in order without stopping (2026-11-06; question 25, 2026-11-16). Design pin "Pin now, build app" (2026-11-25). The picture cap raised to 60 MB (2026-12-08, per A7c's record) |
| Goal | Plan 4.1, A7d "Done when": its artboards are 0-pixel copies in a test build; no production address changes |
| Branch | `claude/a7d-parity`, built from main; A7c's branch (`origin/claude/a7c-parity`) is not merged yet. No commit, push or pull request by the worker; no CI run triggered |
| Effort | Not measured |
| Wall clock | 2026-12-08 from 16:14 UTC (first timestamp) to about 16:55 UTC (estimated, the end not noted). The canvas run for the six pages: 16:35:43 to 16:42:33 UTC (6.8 min of tests). The fix round (after the review): not measured |
| Provider wait, user wait | Not measured |
| Cost | $0: no paid service, purchase or package. The pinned image was already on the machine. Model usage is Carson's own |
| Exit lines | F.8 ($0 new spend): passed. No other rev 17 exit line is touched |
| Legal audit | None: no legal or licensing point arose |
| Review | One round, two reviewers; fixes listed under "Review round" below |

## What was built

The six pages were already ported by the port tool (A1b) and drawn in the office frame by A4 to A6, so the work is the proof and the gate around them, not new screens:

- **No new generated screen, style or logic file.** `app/ui/generated/{Tools,TeamHub,TeamHub-Customers,TeamHub-People,CustomerDrawer,Index}.tsx`, `app/styles/pages/*.css` and `app/ui/legacy/*.logic.ts` are what `npm run port` writes; `port:check` finds 110 files match. Production routes and addresses are unchanged (`npm run build` and `draft:check:prod` pass).
- **`tests/visual/cases-a7d.ts`** (new): 60 cases (`A7D`), added to `CASES` by one import and one `CASES.push(...A7D)` in `capture.ts`, after A7b's push. 12 plain pages, whole, as the Owner at 1440 x 900 and 390 x 844 (`tools-…`, `teamhub-…`, `teamhub-customers-…`, `teamhub-people-…`, `customer-panel-…`, `index-…`). 48 extra views, each the first screen only and each with `shows` (and `steps` where a press opens it):

  | Page | Extra views |
  |---|---|
  | Tools (15) | the four other tools at their own addresses (`/tools/notes`, `/tools/tasks`, `/tools/inbox`, `/tools/stats`; `designHash` `#tool-<x>` on the design); the General contractor on Calendar and Activity, Gabe on Tasks and Website, Eli on Activity; Calendar's empty company, unavailable and offline (390); the new appointment sheet (P-20), the task lists (PG-LISTS), filing a website request as a lead (P-15) |
  | Team Hub (7) | the Channels tab; Gabe; the General contractor; the Project manager; the empty company; offline (390); the new chat sheet (PG-NEW) |
  | Customers (4) | Gabe; the General contractor; the empty company; the send-text hand-off (P-30) |
  | People (8) | the Project manager; Gabe (his own Commission section, scrolled to); the General contractor; the empty company; unavailable; offline (390); the invite sheet (PG-INV); a person's more menu (PG-MENU) |
  | Customer panel (5) | Gabe; the General contractor; the Project manager (the draft-review line); unavailable; the customer switcher (PG-SWITCH) |
  | Index (9) | the Project manager; Gabe; Eli; the General contractor; the empty company; loading; offline (390); the export sheet (PG-EXP); the merge sheet (P-126) |

  - Every role case's `shows` is the "Viewing as" banner (`.sh-vab`), so it fails if the role was not applied, except two that show the element only that role is given: Gabe's Commission heading on People (`#pg-com-h`, after a `scroll` step to his Commission section, which is below the first screen) and the Project manager's draft-review line on the Customer panel (`.cp-consent:has-text("Carson reviews every customer message")`). The roles chosen are the ones whose text differs from the Owner's beyond the banner (a text comparison of each page for each role, made while choosing them; the output was not kept).
  - **The Customer panel's address** is `/team/customers?customer=pat-lindgren`: the panel over the design file's default page, on the design's default customer (the logic's own comment: "default Pat Lindgren"), the address plan 1.2 gives (`?customer=<id>`). `pickBoard` puts the same `#customer=pat-lindgren` on it that the design's own link carries.
  - Not covered, for size: the Team Hub's Folders and Teams tabs, the other Index tabs, Tools' calendar event, mention and job pickers and reply sheet, the voice-call, add-people and file sheets, Eli and the Project manager on most pages. Loading is covered on the Index only.
- **`capture.ts`**: the import and the push, and the new step `{ scroll: selector }` (identical text and position to A7c's change, so the two merge clean). The comment above the push says what it is. No existing case was changed; the new ids are unique (`a7d-cases.test.ts` checks every id in `CASES`).
- **Canvas gate**: the six pages added at depth top (`tests/e2e/canvas-gate/pages.ts`, after A7b's rows, with a comment; `visual-gate.test.ts` holds the list). The Customer panel's page has a query string: the crawl compares `location.href` without its hash to the address as it stands, and the query stays, so it is crawled as `/team/customers?customer=pat-lindgren` (71 presses, 38 popups: it works as it is).
- **Style-collision report**: A7c's exact change to `tools/port/style-collisions.mjs` (`report(pages, title, test)` and the two text lines), applied unchanged, so the two lanes merge clean. `docs/tasks/A7d-style-collisions.md` (six sheets) is written by that tool and held current by `tests/unit/style-collisions-a7d.test.ts` (3 tests). A7a's report is byte for byte unchanged.
- `tests/unit/a7d-cases.test.ts` (5 tests): the 12 plain pages are whole as the Owner at both sizes, the other views are first screens that name what they show (40 to 60 of them), every case's board is in the pinned design and at its address, each page's roles and the panel states are covered and each role case shows the banner, the six pages are in the canvas gate at depth top. A panel-state case must show a `.kit-panel`, `.th-none` or `.th-empty` element, never the always-drawn `#pg-panel`.
- `tests/visual/README.md`: the A7d paragraph (marked "the pictures are not made yet").

## App-side measurement (pinned image, Chromium 153, `--cpus=2`, `CI=true`, after `npm run sample:build`)

A scratch spec (not committed) ran each case through `capture.ts`'s own `newCaseContext` and `shoot()` against the sample build: the case's props and storage set, its steps run, its `shows` element required wholly in the window before and after the viewport picture, page errors collected, the PNG written to a scratch folder (never to `tests/visual/goldens`; no `visual:remake` was run).

| Result | Value |
|---|---|
| Cases | 60 of 60 pass (`shows` on screen, no page error), one run of all 60 after the fix round. Before the fix round: 57 of 57, run 5 times |
| Bytes, as the browser writes them (before the pictures are compressed) | 10,790,633 in all: the 12 plain pages 2,854,527 (Tools 440,618; Team Hub 416,838; Customers 587,469; People 558,471; Customer panel 408,620; Index 442,511) and the 48 extra views 7,936,106 (Tools 2,148,311; Team Hub 1,206,425; Customers 838,226; People 1,465,295; Customer panel 944,536; Index 1,333,313). The largest picture is `teamhub-customers-390x844` at 341,690 |
| Estimate when compressed | About 9.5 MB, if oxipng saves what A7b's pictures show (8,024,310 + 2,770,377 down to 7,101,328 + 2,432,301: 11.5 %). Not measured: oxipng is not installed here |
| Cap | Main with A7b holds 34.0 M; with A7c (5.2 M) the folder is 39.3 M of 60 MB (A7c's raised cap); with A7d's estimated 9.5 M about 48.8 M, 81 %. Not measured: the pictures are the re-make's |
| Stability (font cause, fixed) | **Before the fix `teamhub-customers-1440x900` gave 3 different pictures in 12 runs** (245,779 bytes in 8; 245,040 in 3; 245,306 in 1), all in the conversation thread (x 554 to 1044, y 253 to 572), the thread's `scrollTop` 19 in most loads and 0 in some (`scrollHeight` 343, `clientHeight` 324). **The cause is the fonts, not the frozen clock:** `pgScrollEnd` (in `TeamHub-Customers.logic.ts`, `TeamHub.logic.ts` and `CustomerDrawer.logic.ts`) measures in a 0 ms timeout after the logic mounts; the sample build mounts the logic as the frame first draws, before the Plex faces have loaded, so the measure fell on the fallback font; the design mounts it after its faces have loaded. The fix is the same class as A7a's `pgNavShow`: `withInstance` in `app/sample/office.tsx` runs the design's own `pgScrollEnd` once `document.fonts.ready` resolves, skipped if the logic has unmounted (`tests/unit/sample-settings-strip.test.ts`). **After the fix, 12 loads each of 21 cases that draw a thread** (the plain Team Hub, Customers and panel at both sizes, `teamhub-channels`, `-gabe`, `-gc`, `-pm`, `-first-use`, `-new-chat`, `teamhub-customers-gabe`, `-gc`, `-first-use`, `-send-text`, `customer-panel-gabe`, `-gc`, `-pm`, `-unavailable`, `-switch`): **1 distinct picture (byte-identical PNG) in every case, 252 of 252 loads.** Thread `scrollTop` (scrollHeight, clientHeight) in every load: `teamhub-customers-1440x900` and `-send-text` 19 (343, 324); `customer-panel-1440x900` and `-switch` 42 (362, 320); `teamhub-1440x900`, `-gc` and `-new-chat` 5 (490, 485); every other case 0 or no thread. The 19 picture, 245,779 bytes, is the variant the loads gave most often before the fix. Not measured: what the design side gives (no `design-ref/`) |

## Pixel results

| Run | Result |
|---|---|
| Coordinator's first re-make (`npm run visual:remake`, pinned image, 2026-12-08, `235f1b2`) | 57 of A7d's 60 pictures written; 3 cases differed on every try (the select text, below) |
| Coordinator's full re-make after the select fix and main merged (`b286515`) | Every case: **262 passed, 0 failed**; the last 3 pictures and the manifest written |
| Gate (`npm run visual`, pinned image, `--cpus=2`, `CI=true`, after `npm run sample:build`), this lane, 2026-12-08 18:38:52 to 18:48:18 UTC | **264 passed** in 9.4 min (262 cases, the manifest check and the self-test); the self-test moves `--ink` one step: 75,683 different pixels |
| Size | A7d's 60 pictures: 9,511,900 bytes (as committed by the coordinator). The goldens folder with the manifest: 48,819,573 bytes, 262 pictures, under the 60 MB cap (81.4 %) |

## The coordinator's first re-make (2026-12-08) and the select fix

The coordinator made 57 of A7d's 60 pictures from the pinned design (`235f1b2`). Three cases differed on every try: `teamhub-people-390x844` (272 pixels, the "Screens read in" select) and `index-390x844` and `index-offline-390x844` (761 pixels each, the "Step" and "Source" selects). In each, the app's select text was 1 px above the design's, at 390 wide only. Cause, measured on the app side: a native select lays its text out once, with the face it has then; the sample build draws the board before the faces load, and the design mounts its logic after them. The three selects sit at fractional heights (y 1192.89, 610.5 and 678.89), so the fallback face's line box rounded 1 px higher; hiding and showing them again after the faces load moved their text down exactly 1 px. Fix (`app/sample/office.tsx`, sample build only): once `document.fonts.ready` resolves, each select is laid out again. Measured after the fix (pinned image, 1 load of each of the 211 app pictures before and after): only those three pictures changed, with 761 and 272 changed pixels in the regions the coordinator named; the 208 cases with a reference picture (A7d's 57 included) are at 0 different pixels against it; 6 loads of each of the three are byte-identical. The design side was not run here (no `design-ref/`); the coordinator's next full re-make checks it.

## Checks

| Check | Result |
|---|---|
| `npm test`, 2026-12-08 18:48:59 to 18:50:12 UTC, on the final tree (pictures and manifest in, main merged) | Passed: 160 files (1 skipped), 2,938 tests passed, 5 skipped, 1 to do. Before the pictures existed, the two `visual-gate.test.ts` tests that read the manifest failed, as they must |
| `npm run typecheck` | Passed |
| `npm run port:check` | Passed: 110 generated files match a fresh port |
| `npm run secrets:check` | Passed: 1,316 files, no credentials |
| `npm run licenses:check` | Passed: 182 production packages, no copyleft |
| `npm run constants:check` | Passed (constants.md 0.5, rules pack 0.1) |
| `npm run build`, `draft:check:prod` | Passed (163 files scanned, 11 sentinels); no production file changed |
| `npm run canvas-gate` for the six pages (`-g`), `CANVAS_GATE_DEPTH` unset as `pages.ts` sets depth top, `--cpus=2`, `CI=true`, pinned image, 16:35:43 to 16:42:33 UTC, after `sample:build` | 48 passed, 12 skipped (checks 1 and 2, the outside detector, on each page), 0 failed, 6.8 min of tests. Presses and popups: Tools 87 and 52; TeamHub 81 and 39; TeamHub-Customers 99 and 38; TeamHub-People 76 and 37; CustomerDrawer 71 and 38; Index 93 and 29. Check 10 (the word list) had no hit on any of the six: `words.txt` is unchanged. See CI minutes below |
| Canvas gate again after the `pgScrollEnd` change, `-g "TeamHub|CustomerDrawer"` (the three Team Hub pages and the Customer panel), same image, `--cpus=2`, `CI=true`, after `sample:build` | 32 passed, 8 skipped (the outside detector), 0 failed, 4.7 min of tests. The Tools and Index pages were not re-run (the change reaches only logic with `pgScrollEnd`) |
| `npm run visual` | Passed: 264 in 9.4 min (Pixel results) |
| `visual:remake`, `sample:smoke`, `test:e2e` | The re-make was run by the coordinator (Pixel results); the smoke and e2e not run here (no production, server or database file changed; CI runs them) |

## CI minutes (the canvas job)

The six pages took 6.8 min of tests in the pinned image on 2 CPUs (crawl seconds by the phase lines: Tools 77.9, TeamHub 67.5, TeamHub-Customers 69.4, TeamHub-People 61.7, CustomerDrawer 65.5, Index 63.6). `ci.yml` has `timeout-minutes: 60` for the job. The whole job with A7a, A7b, A7c and A7d together is not measured here; A7c's record gives 27.9 min for eight pages (the shell template at full depth, 14 min or so, included), and A7d's six add 6.8 min to whatever A7a to A7c measure. Not measured together.

## Open questions for Carson

1. **The size of A7d's pictures** is about 9.5 MB estimated (10.8 MB before compression) for 60 pictures, at the top of the "about 9 MB" the coordinator named. If the folder is to leave more room for A8a and A8b, the cheapest cuts are the larger popup pictures (the invite sheet, the more menu, the send-text hand-off, each about 225 to 240 KB) and Gabe on Customers (245 KB).
2. **The Customers thread's scroll** (settled): the unstable picture was a font race in the sample build, fixed in `withInstance` (above). Which scroll the design draws (19 px or 0) is the coordinator's re-make to show; the app draws 19 on every load now.

## Review round

One round, two reviewers; fixes listed:

1. The unstable Customers picture: cause found (the fonts, not the frozen clock) and fixed (`pgScrollEnd` in `withInstance`, with a unit test); stability measured (above).
2. `tools-cal-first-use` showed `#pg-panel`, which is drawn in every state; it now shows the first-use panel (`#pg-panel .kit-panel:not([role])`), and a unit test requires a panel-state case to name a `.kit-panel`, `.th-none` or `.th-empty` element.
3. Added Gabe on People (his Commission section, scrolled to), the Project manager on the Team Hub and on the Customer panel (the draft-review line); 57 cases became 60.
4. The README's and the record's address of the Customer panel now say it is over the Team Hub's Customers page (`/team/customers?customer=pat-lindgren`), as `pages.ts` does.

## Not done

- The reference pictures, the design-side render and every pixel result (no `design-ref/`).
- `CHANGELOG.md`, `CURRENT_STATE.md` and the plan's A7d status line, which the coordinator writes with the pictures.
- Compression of the pictures (oxipng is not installed here).
