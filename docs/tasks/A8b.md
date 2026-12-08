# Task record: A8b, parity on sample data: Sales phone, Crew phone, Canvass phone

This is the G7 record. Only measured values appear; anything not measured says so. This lane had no `design-ref/`: the reference pictures were made from the pinned design by the coordinator's re-make on this branch.

| Field | Value |
|---|---|
| Files | `app/routes/_phone.tsx`, `app/routes.ts`, `tests/visual/cases-a8b.ts`, `tests/visual/capture.ts`, `tests/e2e/canvas-gate/pages.ts`, `tests/unit/{phone-layout,a8b-cases,style-collisions-a8b,visual-gate,client-bundle}.test.ts`, `docs/tasks/A8b-style-collisions.md`, `tests/visual/README.md`, this record |
| Task | A8b of the app plan (4.1, A8a and A8b block): the Sales phone, Crew phone and Canvass phone artboards are 0-pixel copies in the sample test build, with the states they draw that are proportionate to compare, the crew phone and the shell also in Español, and the phone layout (`app/routes/_phone.tsx`, plan 1.1 tree 2) exists, empty |
| Approved | Carson DeYoung: working through the plan's tasks in order without stopping (2026-11-06; question 25, 2026-11-16). Design pin "Pin now, build app" (2026-11-25). Spanish pictures: Carson, 2026-11-17 (rows W38, W60). Picture cap 60 MB (2026-12-08) |
| Goal | Plan 4.1, A8b: generated screens and page styles, reference pictures at 390 x 844 (and a wider phone), pixel gate, client-bundle test; no production address changes |
| Branch | `claude/a8b-parity`, built from main b3e606b. The workers committed nothing; the session committed and pushed `10a5e31` (build) and `4c9f0dc` (review fixes). Main (with A7d, A8a, A15 and A19) merged at A8b's merge turn; pull request 71 |
| Effort | Not measured |
| Wall clock | Not measured. Measured runs, 2026-12-08, pinned image: the canvas gate for the three phones 1.3 min (24 passed, 6 skipped); the 48-case stability probe (6 loads each) 7.9 min of tests |
| Provider wait, user wait | Not measured |
| Cost | $0: no paid service, purchase or package. Model usage is Carson's own |
| Exit lines | F.8 ($0 new spend): passed. No other rev 17 exit line is touched |
| Legal audit | None: no legal or licensing point arose |

## What was built

The three boards were already ported (A1b), so the work is the layout, the proof and the gate around them:

- **`app/routes/_phone.tsx`** (new): the phone layout of plan 1.1 tree 2, created empty as A4 created `_office.tsx` and A8a `_paper.tsx`: `<Outlet />` only; no shell, no viewer, no Motion, no style sheet (this task's choice; the plan says only "No shell"), imports `react-router` only. `app/routes.ts` registers `layout("routes/_phone.tsx", [])` ahead of the old phone screen. **No production address changes:** `/crew` stays the old `crew.tsx` (A39 retires it); no `/sales` or `/canvass/phone` production address exists (A40, A42).
- **`tests/unit/phone-layout.test.ts`** (4 tests) and **`tests/unit/client-bundle.test.ts`** (+4 tests in one new block at the end of the file, so it does not touch the lines A8a edits): the layout is in the manifest with no child route, does not load the office layout, loads no office-shell code and no Motion, and loads no shared style sheet. The sheet check is real: the manifest's `css` list is empty for every route, so it reads the chunks, where the office layout's set names `/assets/kit-*.css` and `/assets/shell-*.css` and the phone layout's names none; an in-memory build proves it can fail. Not mutation-checked on the real build in this lane.
- **`tests/visual/cases-a8b.ts`** (new): 48 cases (`A8B`), added to `CASES` by one import and one push in `capture.ts`. 7 whole pages: Sales, Crew and Canvass at 390 x 844 as their default users (Gabe; Jaran, offline; Eli) and at 430 x 932 ("phone frame stretches on a wider phone"), and the crew phone in Español. 41 first-screen views, each with a `shows` that names the state (see `tests/visual/README.md`): Sales 16 (the first fix round added Measure, Camera and the inspection report's customer copy), Crew 10, shell in Español 2, Canvass 10 (added: an offline tap that saves on the phone), and 3 at 600 x 900, above the frame's 480 px cap (Sales, Crew, Canvass).
- **`tests/unit/a8b-cases.test.ts`** (7 tests): the whole pages and sizes, 20 to 35 first screens that name what they show (never a bare `#pg-h1`), role cases name the element the role changes, connection and sheet cases name their state element, the Español cases, board and address agreement with the design, and the canvas-gate rows.
- **Style-collision report:** `docs/tasks/A8b-style-collisions.md` (Field-Sales, Survey2-Crew, Canvass-Phone), written by `tools/port/style-collisions.mjs` and held current by `tests/unit/style-collisions-a8b.test.ts` (3 tests). The tool already had its `report(pages, title, test)` signature on main.
- **Canvas gate:** `pages.ts` gains the three phones at depth top, after the Closeout row (a slot no other lane's rows use); `visual-gate.test.ts` holds the list. No change to `run.ts` was needed: the phones have popups and no busy state.
- **The crew phone's logo.** The design's header image is the shared logo blob (`/_blob/4a5ddff1fc643e250a559e7b463dcc22`), which no pinned board carries. The re-make (`tools/port/render-canvas.mjs`) copies the app's own `public/brand/rooftec-logo.png` in as that blob and the design server serves it as a PNG, so the design side draws the same image as the app, and the app draws it from the same file. No logo was invented or copied in by this task. The pictures therefore compare, but the crew-specific logo file that plan 4.1 says "comes from Carson" is still not here (open item 1).

## App-side measurement (pinned image, Chromium, `--cpus=2`, `CI=true`, after `npm run sample:build`)

A scratch spec (deleted, not committed) ran each case through `capture.ts`'s own `newCaseContext` and `shoot()`, 6 fresh loads per case; the PNGs went to a scratch folder (never to `tests/visual/goldens`; no `visual:remake` was run).

| Result | Value |
|---|---|
| Cases | 48 of 48 pass (`shows` wholly on screen before and after the picture, no page error). First round: Sales as the General contractor shows the shell's refusal (`#sh-perm-h`), not `#pg-gate-h`; "Interested" moves the sheet on to the next door, so its `shows` is the toast, not the pressed tile; the Owner's "Recover photos" needed a `scroll` step; the crew online case first named a permit line that the offline page draws too; later (coordinator's pictures) it differed by 93,779 px and was replaced by `crew-back-online` |
| `shows` fails without its state | Checked for 14 of the first 34 first-screen/whole cases (not all 48; the 7 added in the fix round name a state element or heading of their own and were not removed-state tested): role removed (Sales as the General contractor and as the Project manager, Crew as the Project manager, Canvass as the Project manager), connection removed (Sales offline; the old Crew online case, since replaced), press removed (new lead, Do not knock, Interested), language removed (crew and shell in Español), hash removed (closeout job, wrap-up): every one failed by name |
| Stability | **48 of 48 cases give 6 byte-identical pictures** (288 loads, no retry). No fix to `app/sample/` was needed: the boards mount after the page sheet and `document.fonts.ready` through the bare branch of `app/sample/screen.tsx` |
| Bytes, as the browser writes them (before compression) | 2,695,805 in all, 48 pictures: the 7 whole pages 616,623 and the 41 first screens 2,079,182; the largest is `shell-es-1440x900` at 131,598, the smallest `canvass-phone-do-not-knock` at 18,969 |
| Phone frame width (probe, `.pg-phone` bounding box) | 390 at 390 x 844 and 430 at 430 x 932 on all three boards (the frame stretches); 480 at 600 x 900 on all three (the `max-width:480px` cap); the side border is 1 px at 600 on the Sales phone (the `@media (max-width:480px){.pg-phone{border:0}}` rule is off above 480) and 0 on the Crew and Canvass frames at 600, which draw no side border. The lasting proof is the three `…-600x900` cases (each names `.pg-phone #pg-h1` on screen); the 430 x 932 whole pages are the stretch pictures |
| Canvas gate (`CANVAS_GATE_DEPTH=top`, the three phones) | 24 passed, 6 skipped (the outside detector), 0 failed, 1.3 min. Sales 20 presses, 4 popups, 207 strings; Crew 32 and 23, 386; Canvass 26 and 3, 137 |

## Pixel results

| Run | Result |
|---|---|
| Coordinator's re-make of A8b's own cases (pinned image, 2026-12-08, `6c5aeee`) | 47 of 48 at 0 different pixels; `crew-online-390x844` differed (93,779 pixels: the design's "Back online. Uploading 4 photos…" bar), the cause and the replacement case at the end of this record |
| Coordinator's re-make of the replacement `crew-back-online-390x844` (`956d481`) | 0 different pixels; 48 pictures in all, 2,367,698 bytes |
| Full re-make for the manifest | At A8b's merge turn, by the coordinator, after main was merged in |
| CI before the manifest (pull request 71) | `visual-gate.test.ts` failed its 2 manifest tests and the gate failed every A8b case on the missing manifest entry, before any comparison; every case with an entry passed at 0 different pixels |

## Checks

Run 2026-12-08 in `/home/user/a8b` after the fix round:

| Command | Result |
|---|---|
| `npm test` | 2,946 passed, 2 failed, 5 skipped, 1 todo: the two failures are the visual-gate missing-picture tests ("are exactly the manifest's pictures" and the comparator test that reads `sales-390x844.png`), expected until the coordinator's re-make |
| `npm run typecheck` | passed |
| `npm run port:check` | passed (110 generated files match a fresh port) |
| `npm run secrets:check` | passed (1,401 files, no credentials) |
| `npm run licenses:check` | passed (182 production packages, no copyleft) |
| `npm run constants:check` | passed (constants 0.5, rules pack 0.1) |
| `npm run build` | passed |
| `npm run draft:check:prod` | passed (166 files, 11 sentinels) |
| Canvas gate, the three phones (`CANVAS_GATE_DEPTH=top`, pinned image) | 24 passed, 6 skipped, 0 failed, 1.4 min |
| `client-bundle` and `phone-layout` unit tests (after `npm run build`) | 43 passed |

Defects found and fixed in the fix round: the first round left `#screen=measure` and `#screen=camera` without a case; the "not compared" reason for the inspection report's PG-COPY was wrong (`#screen=inspect&job=P-1041` opens it from "Preview the inspection report"); the Canvass phone's offline tap had no case; the wider phone had no case above its 480 px cap; the bundle test's sheet pattern missed the `live` sheet and had no Shell-chunk assertion. The first draft's `.pg-phone` `shows` for the 600 cases was taller than the window and failed by name; it now names `.pg-phone #pg-h1`.

## Open questions for Carson

1. **The crew logo file.** Plan 4.1 and `docs/plan/open-items.md` say the crew phone's logo file comes from you. The design's header uses the shared logo blob and the re-make serves the app's own logo as it, so the picture matches without it. Is a crew-specific logo wanted? If so, send the file; A39 places it.
2. **The Español shell** is the shell template (`_Shell`) first screen at both sizes; the Dashboard has no `language` tweak, so no Dashboard Español picture exists.
3. **Not compared** (reasons in `tests/visual/README.md`): the quote's "Show the customer" sheet (PG-COPY on the quote) and send sheet (P-31), both needing an approved quote version; the `conflict` tweak; the Canvass phone's Held result (needs a lapsed licence on arrival after a timed send); and the other Sales roles. The inspection report's PG-COPY and the camera screen are compared.

**Crew online, replaced (2026-12-08).** The steady online state set by the `connection` tweak is not compared: the two harnesses apply tweaks at different moments (before mount in the app, after mount in the design), and only the crew phone reacts to that transition (`pgUpdate`: `pgBack`, the drain, the "Back online" bar), so the design drew a bar the app did not (93,779 px). `crew-online-390x844` (props `connection: online`) is replaced by `crew-back-online-390x844` (no props; presses "Try again" on the default offline phone; `shows` the `.pg-ban.is-on` bar "Back online. Uploading"). Still 48 cases (7 whole, 41 first screen). Measured in the pinned image: 6 loads, byte-identical (59,331 bytes), bar reads "Back online. Uploading 4 photos…" each time. Not yet compared with the design (no design-ref here); its picture is the coordinator's.

**Defect found by the coordinator's re-make and fixed:** `crew-online-390x844` set the crew phone's connection tweak to online. The crew phone starts offline; the design applies a case's tweaks after its logic mounts, so it saw offline then online and drew the "Back online" bar, while the app applies them before mount and saw no change. The case is replaced by `crew-back-online-390x844`, which presses the page's own "Try again" from the default offline phone, so both sides make the same change. The steady online state set by the tweak is not compared.
