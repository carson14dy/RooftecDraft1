# Task record: A7b, parity on sample data: the Pipeline and the nine project pages

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | A7b of the app plan: the Pipeline artboard and the nine project-page artboards (the Overview `Survey2-Project`, the Lead tab `Project-Lead`, Measure, Quote `Survey2-Quote`, Agreement, Payments, Materials, Production, Closeout) are 0-pixel copies in the test (sample) build, every tab and state they draw, through the port tool and the A4 to A6 frame and kit; the style-collision report; the reference pictures; the pages in the canvas checks |
| Approved | Carson DeYoung: working through the plan's tasks in order without stopping (2026-11-06; question 25, 2026-11-16). The design pin: "Pin now, build app" (2026-11-25). Carson, 2026-11-29: a $75/month Actions budget replaces the minute stop line (records on pull request 41); tiered review (one review round, one fix round) |
| Goal | Plan 4.1, A7b "Done when": its artboards are 0-pixel copies in a test build; no production address changes |
| Branch | `claude/a7b-parity`, made from `claude/a6-kit` at `d67fbb9` (A6; A5, pull request 40, and A6 are not merged). Lane A7a (Dashboard, Reports, Settings) ran at the same time in another worktree on the same machine |
| Effort | Not measured |
| Commits | None by the worker; the session head commits (one checkpoint, `da887cc`, appeared under the work) |
| Pull request, CI minutes | None opened; no CI run triggered, nothing pushed. Billed CI minutes: not measured. Local measurements and the estimate are under CI minutes |
| Wall clock | 2026-11-29, from 17:11 UTC (the first recorded timestamp, the first re-make run; the sample build before it waited 9 min 19 s for the shared lock) to 23:25 UTC (the last check); the review fixes on 2026-11-30 ran to 00:38 UTC (the lock wait for the other lane's runs included). Most of it is the differential crawl (about 3 hours of browser time) and waiting for the lock the other lane shared |
| Provider wait, user wait | Not measured |
| Cost | $0: no paid service, purchase or paid tier, no package added. The browser image was already on this machine; the database image was rebuilt from `ops/postgis` out of its layer cache. Model usage is Carson's own (CLAUDE.md) |
| Exit lines | F.8 ($0 new spend): passed, no spend. No other rev 17 exit line is touched |
| Hand-written files | 18 changed or new against A6's head (`git diff --name-only d67fbb9`, the 36 new pictures and the manifest left out): 15 code, test, tool, workflow, picture-list and open-items files (4 new: `tests/visual/cases-a7b.ts`, `tests/unit/cases-a7b.test.ts`, `tests/unit/port-collisions.test.ts`, `tools/port/collisions.mjs`; 11 changed) and 3 documents (this record, `CHANGELOG.md`, `CURRENT_STATE.md`). No generated screen, style sheet or logic file changed: the port tool had already written the ten screens, their page sheets and their design logic (A1b), and A6's frame already draws them. Plan 4.1 splits a pull request above about 30 |

## What was built

**What A7b's "Files per task" line asked for, and where each is.** The ten generated screens (`app/ui/generated/<File>.tsx`), their page style sheets (`app/styles/pages/<File>.css`) and their design logic (`app/ui/legacy/<File>.logic.ts`, test builds only) were written by `npm run port` (A1b) and are loaded at their plan 1.2 addresses by the sample build; `npm run port:check` proves they match a fresh port of the pinned design. A7b's measured finding is that nothing in them has to change: the ten pages, whole, at both sizes, differ from the pinned design by **0 pixels** on their first comparison, inside the office frame (A4), its popups (A5), the kit (A6) and the project frame (A6). So A7b's work is the proof and the gate around it, not new screen code:

| Part | What it holds |
|---|---|
| Pixel cases (`tests/visual/cases-a7b.ts`, pushed onto `CASES` by `capture.ts`) | 20 plain cases, `page-<board>-1440x900` and `-390x844` for the ten boards, each the Owner's whole page on the design file's own default job; 16 first-screen cases (the role views, the empty company and panel states, Payments in Español, five states a press opens, each with its `shows`; the first-use panel's case scrolls the Activity feed into the window and says so in its `shows`). A separate file, so the lane beside it adds its rows without touching these |
| Reference pictures | 36 new, made from the pinned design with the design tool's runtime in the pinned image (`npm run visual:remake`); 100 in all |
| Canvas gate (`tests/e2e/canvas-gate/pages.ts`) | Nine pages added at depth top (the Closeout tab was there since A6): `/pipeline`, `/projects/P-1039`, `/projects/P-1045`, `/projects/P-1041/measure`, `/projects/P-1041/quote`, `/projects/P-1039/agreement`, `/projects/P-1032/payments`, `/projects/P-1036/materials`, `/projects/P-1036/production` |
| Style-collision report (`tools/port/collisions.mjs`, `tests/unit/port-collisions.test.ts`) | See below |
| `tools/port/render-canvas.mjs` | `--only=<regex>` runs only the cases whose names match, so a task re-makes or checks its own pictures; the manifest is still written only by a run of every case |
| `tools/port/report.mjs` | `cssRules` is exported (no output change) so the collision tool reads sheets the way the port report does |
| `tests/e2e/canvas-gate/words.txt`, `docs/plan/open-items.md` | A6's note: the Materials page prints "Sample price" (the pin's `PRICEBOOK.captured`), which hit the word list's "sample". The exact phrase "Sample price" is now set aside (list C of the word list, `sample | (?<![A-Za-z0-9])Sample price(?![A-Za-z0-9])`) **on every page the canvas checks read, not on Materials alone**: Pricebook's "Store web listing · Sample price" (A43, already in open items) will pass it too when A7c adds that page. Any other use of "sample" still fails, "sample prices" and "Sample pricing" included. The open-items line for the Materials label says so (fixed by A35, with the Materials prices note) |
| `.github/workflows/ci.yml`, `tests/unit/ci-workflow.test.ts` | The canvas job's cap goes from 30 to 60 minutes (the pixel gate keeps main's 30; see CI minutes) |

**The style-collision report.** The design files reuse class names with different rules from one page to the next, so a page sheet is never loaded with another's. A1b's port report counts the selectors two page sheets write with different rules; it did not say how a page's own rules sit against the shared sheets it loads after. `node tools/port/collisions.mjs` (the ten boards by default, or the names given) reads `app/styles/pages/<File>.css` against the other page sheets and against `shell.css` and `kit.css` and prints, per board, three counts that measure three different things:

- **Another page sheet:** page selectors another page sheet writes with other rules (A1b's count).
- **The same selector in the shared sheets:** the page selector string is also written in `shell.css` or `kit.css` with other rules. It counts identical selector strings only, so its 0 says that no page selector of the ten is spelled the same way in the shared sheets; it does not say the sheets are independent.
- **Names a shared class and sets one of its properties:** the page selector contains a class the shared sheets style (`.sv-*`, `.kit-*`, `.sh-*`, `.rt-*`, `.is-*`) and sets a property a shared rule on that class also sets, under another selector string. This is the column that finds a page rule over a shared one, as Closeout's `.pg-tile .sv-btn{white-space:normal;height:auto;…}` over `shell.css`'s `.sv-btn{white-space:nowrap;…}`: which one wins is decided by specificity and then by the sheet order.

Measured on this tree:

| Board | Page selectors | Differ from another page sheet | Same selector in the shared sheets, other rules | Name a shared class and set one of its properties |
|---|---:|---:|---:|---:|
| Pipeline | 204 | 35 | 0 | 9 |
| Survey2-Project (Overview) | 185 | 60 | 0 | 3 |
| Project-Lead | 78 | 28 | 0 | 1 |
| Project-Measure | 104 | 45 | 0 | 6 |
| Survey2-Quote | 124 | 38 | 0 | 12 |
| Project-Agreement | 84 | 42 | 0 | 3 |
| Project-Payments | 69 | 23 | 0 | 3 |
| Project-Materials | 94 | 47 | 0 | 8 |
| Project-Production | 109 | 36 | 0 | 1 |
| Project-Closeout | 77 | 25 | 0 | 10 |

The second column equals the port report's own counts for the ten boards (a unit test reads them from `docs/tasks/A1b-port-report.md`). The third is 0 for all ten: no page selector of the ten is written in the shared sheets. The fourth is 56 page rules over a shared class (`tests/unit/port-collisions.test.ts` holds the counts and two examples). So the order "shared sheets first, one page sheet last" does decide the result for these 56 rules, as it does in the design, where the page's own style block follows the shared blocks; the pages are 0 pixels from the design in the sample build with that order, which is the measured proof that the order is right for them. The cross-page collisions are harmless only while two page sheets are never in one document; `tests/unit/port-collisions.test.ts` holds that the sample build appends exactly one `data-dc-page` link, after the shared sheets, from exactly one `load(sheets, …)`. A page sheet's own rules reaching another page in production is for the task that moves each page into a production route (A13 onward); this report is the tool for it.

## Pixel results (pinned image, Chromium 153.0.8010.12)

**Plain pages.** The first run (`--only=page-`, 2026-11-29, 17:11 to 17:13 UTC, 1.8 min): 20 of 20 at **0 different pixels**, no try taken again. Picture sizes:

| Page | 1440 x 900 (bytes) | 390 x 844 (bytes) |
|---|---:|---:|
| Pipeline | 212,726 | 156,855 |
| Overview (P-1039) | 612,428 | 497,251 |
| Lead tab (P-1045) | 309,518 | 253,977 |
| Measure (P-1041) | 527,304 | 345,231 |
| Quote (P-1041) | 492,494 | 397,925 |
| Agreement (P-1039) | 597,276 | 455,295 |
| Payments (P-1032) | 459,019 | 383,663 |
| Materials (P-1036) | 347,430 | 241,656 |
| Production (P-1036) | 495,327 | 418,015 |
| Closeout (P-1032) | 446,140 | 374,780 |
| Total | 4,499,662 | 3,524,648 |

The 20 held 8,024,310 bytes before compression (7,101,328 after). A6's Closeout cases (`project-closeout-1440x900`, `-390x844`, first screen only) stay as they are (no `--replace`); `page-closeout-…` compares the whole page, which closes A6's note that the Closeout page below the fold was not compared.

**State pictures (first screen, the picture cap).** 16, 2,770,377 bytes:

| Case | What it draws | Bytes |
|---|---|---:|
| `role-pipeline-gabe`, `role-pipeline-eli`, `role-pipeline-gc` | the Pipeline as Gabe and as Eli (Sales), and as the General contractor | 185,669; 157,052; 194,969 |
| `role-overview-gc` | the Overview as the General contractor | 169,215 |
| `role-payments-gabe`, `role-payments-gc` | Payments as Gabe and as the General contractor (the balance word, no amount) | 135,665; 136,870 |
| `empty-pipeline`, `empty-pipeline-390x844` | the empty company (the board's `emptyStates` tweak) at both sizes | 128,429; 77,125 |
| `first-use-overview-feed` | the K2 first-use panel on the Overview (`panelState`), which is the Activity feed's ("Nothing has happened on this job yet."), below the first screen: a `focus` step on the panel's button scrolls it into the window and `shows` (`[data-s="activity"] .kit-panel`) fails the case if it is not whole on screen. The first version of this case (`first-use-overview`, 185,863 bytes) compared the plain first screen: it differed from the plain Overview by 141 pixels, all in the rail's website-stats badge, and passed without the panel. Its uncommitted picture is deleted and the case renamed, so no `--replace` was used | 135,490 |
| `unavailable-materials` | the K2 unavailable panel on Materials | 196,806 |
| `payments-es` | Payments in Español (the `language` tweak; Carson, 2026-11-17, rows W38 and W60) | 216,942 |
| `pipeline-row-more` | a job row's More menu (`PG-ROW`) | 226,578 |
| `quote-history` | the Quote's History popup (`PG-HIST`) | 219,712 |
| `payments-record` | the Record payment sheet (`PG-62`) | 229,156 |
| `closeout-walkthrough` | the Record the walkthrough sheet (`PG-WALK`) | 221,894 |
| `materials-deliveries` | the Order and deliveries tab (scrolled to its tab bar) | 138,805 |

`allowed-differences.md` has no line. Each case's app picture equals the design's in the re-make before a picture is written, and again in the gate.

| Run | Result |
|---|---|
| Re-make, write, every case (`npm run visual:remake`, 2026-11-29, before the review fixes) | 22:16:54 to 22:25:59 UTC (9.0 min): 99 of 99 at 0 different pixels. One first try differed (`popup-p13-activity-gabe`, 1,168 pixels, the known sticky-row flake of A5) and passed on its second; the committed picture against the design was 0 on both. The 64 earlier pictures kept byte for byte (the manifest's diff only adds 350 lines) |
| Re-make `--check` (before the review fixes) | 22:37:05 to 22:45:56 UTC (8.7 min): 99 passed, the committed picture against the design 0 different pixels in all 99, the app against the design 0 in all 99, no try taken again |
| Gate (`npm run visual`, the pinned image, `--cpus=2`, `CI=true`), after the review fixes | 2026-11-30, 00:30:36 to 00:34:48 UTC: **102 passed** in 4.2 min (100 cases, the self-test and one more), no try taken again; the self-test differs by 75,683 pixels, so the gate is not blind. Before the fixes (2026-11-29, 22:30:27 to 22:34:39 UTC): 101 passed in 4.2 min with 99 cases |
| Re-make, write, every case, after the review fixes (2026-11-30) | 00:16:53 to 00:25:45 UTC (8.8 min): **100 of 100** at 0 different pixels, no try taken again; the manifest is rewritten (361 added lines, 1 removed); no existing picture was replaced. Before it, `--only='role-pipeline-eli\|first-use-overview-feed'` made the two changed pictures (12.7 s of test time, both at 0 pixels) |
| Size | After merging main (A7a's 51 pictures and the lossless compression) and compressing A7b's with `npm run pictures:compress` (0 differing pixels in all 151, by `scripts/pictures-same.mjs`): 151 pictures, 34,042,838 bytes, and the goldens folder with `manifest.json` (what the size check totals) 34,095,211 bytes, **81.3 % of the cap of 41,943,040 bytes (40 MiB)**; the 36 new ones 9,533,629 bytes (7,101,328 for the 20 whole pages, 2,432,301 for the 16 state pictures); 7,847,829 bytes (7.48 MiB) left. Before compression and before A7a, the 100 pictures held 34,292,571 bytes, 81.8 % |

**Every tab and state the artboards draw, compared outside the gate.** The gate holds 35 pictures of the ten pages; the cap does not allow a picture of every state, and plan 1.5 wants every tab and state at 0 pixels. So A7b compared them with a differential crawl that stores nothing (a scratch Playwright spec in the re-make's own browser, with the re-make's shots of the design and the app, removed before the record was written; the three files are in the checkpoint commit `da887cc` and gone from the tree). For each control the page draws (every button outside the shell's own), and for every button inside each popup that press opened, one press on a fresh page on both sides, the whole page compared at 0 different pixels (the first screen alone for a popup, where the full-page capture's resize would close it); a state that differed was taken again once on a fresh load.

| Board (1440 x 900) | States compared | Not pressable on the design (disabled) | Different |
|---|---:|---:|---:|
| Pipeline | 120 | 0 | 0 |
| Overview | 132 | 5 | 0 |
| Lead tab | 155 | 1 | 0 |
| Measure | 275 | 1 | 0 |
| Quote | 98 | 6 | 0 |
| Agreement | 107 | 6 | 0 |
| Payments | 204 | 21 | 0 |
| Materials | 178 | 18 | 0 |
| Production | 200 | 5 | 0 |
| Closeout | 139 | 7 | 0 |
| **Ten pages** | **1,608** | 70 | **0** |

(A press the design itself cannot make, a disabled control, is not a state, and the app's is disabled too.) The role and panel-state matrix, whole page, for each of the ten: the four other viewers (Project manager, Gabe, Eli, the General contractor), the panel states first use, loading and unavailable, the connection offline, and each page tweak (the Pipeline's `emptyStates`; the Overview's and Agreement's `clock` after the windows; Payments' three `payPage` states and Español): 87 states at 1440 x 900 and the same 87 at 390 x 844, **all at 0 different pixels** (the 1440 run 7.0 minutes of test time, the 390 run 5.9; `10 passed` in each log). The crawl was not run at 390 x 844: the 87 states and the 20 plain pages there are compared, the presses are not. The scratch specs are not in the tree; they stay in the history of the checkpoint commit `da887cc` (already on the remote; a squash merge of the pull request leaves them out of main's history). The method is reproducible from this paragraph and `tests/visual/capture.ts` (`shoot`, `newCaseContext`). Plan 1.5 asks for more than the gate holds; see open question 4.

## Checks

| Check | Result |
|---|---|
| `npm test` | 2026-11-30, after the review fixes (00:36:36 to 00:38:11 UTC): passed, 105 files (1 skipped), 1,821 tests (1,815 passed, 5 skipped, 1 to do), 93.7 s. Before them (2026-11-29, 22:34:39 to 22:36:01 UTC): 1,820 tests, 82.0 s. Before the manifest was written two tests failed by name (`visual-gate.test.ts`: a case with no manifest entry), as they must |
| `npm run typecheck` | Passed (2026-11-30, after the review fixes) |
| `npm run port:check`, `npm run port:verify-canvas` | Passed: 110 generated files match a fresh port; all pin checks pass |
| `npm run licenses:check`, `secrets:check`, `constants:check` | Passed: the licence list is current (154 production packages, no copyleft); no credentials in 1,040 tracked files, and none in the 30 text files of every new and changed file in a temporary git index; the constants match `constants.md` |
| `npm run visual` (pinned image) with its self-test | Passed (above) |
| `npm run visual:remake -- --check` (before the review fixes; the 2026-11-30 write run above compared all 100) | 22:37:05 to 22:45:56 UTC (8.7 min): 99 passed, the committed picture against the design 0 different pixels in all 99, the app against the design 0 in all 99, no try taken again |
| `npm run canvas-gate`, depth top (pinned image, `--cpus=2`, `CI=true`), before the review fixes | Twelve pages: 22:47:16 to 23:09:34 UTC, **112 passed, 24 skipped** (checks 1 and 2, the outside detector, on each of the twelve pages), 22.3 min. The first full run (19:07:19 to 19:29:12, 21.9 min) had 111 passed, 24 skipped and 1 failed: check 10 on Materials, fixed as above. Presses and popups: the shell template 171 and 103, the Dashboard 146 and 44, Closeout 107 and 50, the Pipeline 105 and 44, the Overview 130 and 51, the Lead tab 99 and 48 (757 strings), Measure 133 and 69, Quote 102 and 49, Agreement 95 and 50, Payments 122 and 60, Materials 99 and 49, Production 101 and 52; A5's popup tests included |
| `npm run canvas-gate -- -g Project-Materials`, depth top, after the word-list fix (pinned image, `--cpus=2`, `CI=true`) | 2026-11-30, 00:34:48 to 00:36:24 UTC: 8 passed, 2 skipped (the outside detector), 1.6 min; 99 presses, 49 popups, 796 strings read; check 10 passes with "Sample price" set aside in list C. The other eleven pages were not run again: the fix changes only which list holds the term, and the pages that print no "sample" word are unaffected |
| `npm run port:check`, `secrets:check`, `constants:check`, `licenses:check`, `typecheck` after the review fixes | Passed (2026-11-30): 110 generated files match a fresh port; no credentials in 1,040 tracked files; constants match; the licence list is current (154 production packages, no copyleft) |
| `npm run build`, `npm run draft:check:prod` | Passed (22:36 UTC): the production build, and 164 files scanned for 11 sentinels; no production route, address or file changed |
| `npm run sample:smoke` (pinned image, with `npm run sample:build`) | Passed (23:15:01 to 23:23:33 UTC, 8.5 min): 798 of 798 visible design links end on the board the design ends on (28 boards at 2 sizes) |
| `npm run test:e2e` (production build, a fresh PostGIS database) | 23:09:34 to 23:15:01 UTC: 150 of 150 passed in 5.4 min, in the pinned image with `--network host` against a fresh database from the `ops/postgis` image (PostgreSQL 18.7 with PostGIS) on port 55437, removed after |
| `npm run test:integration` | Not run: A7b changes no server, database, migration or rule file (`scripts/ci-changes.mjs`: `database=false`) |

**New tests:** `tests/unit/cases-a7b.test.ts` (3: the ten boards at both sizes as whole Owner pages, unique names in the gate's list on boards the pinned design holds, and each address is the page the design file opens on, its default job at its own tab); `tests/unit/port-collisions.test.ts` (5: the report on a small pair of sheets with its three columns, the port report's counts, no identical selector in the shared sheets, the 56 page rules over a shared class with two named examples, one page sheet per document); `tests/unit/visual-gate.test.ts` (the nine pages in the canvas gate's list; the word list's "Sample price" set aside, "Sample prices" and "sample job" not); `tests/unit/ci-workflow.test.ts` (the visual job's 60 minutes).

**Defects found and fixed during the work:** the first run of the differential crawl hung for 12 minutes on a disabled button (Playwright's actions have no timeout by default); the crawl sets one and treats a press the design cannot make as not a state. The `payments-record` case first named the wrong sheet: the page's two "Record payment" buttons open two sheets (`PG-62` from the header, `PG-PAY` from the empty list); the header's is the one pictured. The canvas checks failed one check on the first full run, the word list on Materials ("A “sample” in “Sample price”", check 10), the item A6 left; set aside as above (first as a list A term with a pattern, whose header allows a pattern only for a named product use that is not a label, and whose pattern was case-insensitive and unbounded; the review moved it to list C and bounded it to the whole phrase). **Found by the review and fixed (2026-11-30):** the `first-use-overview` case compared the plain Overview's first screen (the first-use panel is the Activity feed's, below it), so it passed without the panel; the case is renamed `first-use-overview-feed` and brings the panel on screen (a defect of the gate, not of a page; every page was already at 0 pixels in the matrix). The style-collision report's identical-selector column was 0 by construction and measured nothing about shared classes; a fourth column now does. The word list's "Sample price" exception sat in list A, case-insensitive and unbounded; it is in list C and bounded to the whole phrase. Smaller: the matrix's time (7.0, not 16 minutes), the cap's units, a stale 30-minute comment, an unused type export. The e2e tests and the sample smoke were not run again: the fixes change no app, server or build file.

## CI minutes

No CI run was triggered; billed minutes are not measured. `scripts/ci-changes.mjs` on this tree (54 changed files against A6's head, `--event pull_request`): `checks=full`, `nodes=[26]`, `port=true`, `database=true`, `e2e=true`, `visual=true`, `stack=false`; the workflow file changed, so every pull-request job runs, the Integration job included.

| Part (pinned image, `--cpus=2`, `CI=true`) | A7b, measured | Before (A6's record) |
|---|---|---|
| Pixel gate, 100 cases and the self-test | 4.2 min | 3.1 min (64 cases) |
| Canvas checks at depth top (a pull request; twelve pages) | 21.9 min (first run) and 22.3 min (final run), 112 passed and 24 skipped | 7.8 min (three pages) |
| Canvas checks, main's setting | Not measured (the shell template at full would add about 11 minutes to the pull request's figure: 13.3 and 14.1 min at full against 2.3 at top, measured 2026-11-28) | 17.3 min |

Nine pages at top cost about 2 minutes each (105, 130, 99, 133, 102, 95, 122, 99 and 101 presses). So the crawl on a pull request is about 22.3 minutes for twelve pages plus the install and the build, at or past the old 30-minute cap, and with the shell template at full it would pass it. Since main's ci-main-dedupe the canvas checks are their own job (the pixel gate, about 4 minutes with A7a's and A7b's pictures, is the `visual` job), so after merging main the cap raised is the **canvas job's, to 60 minutes**, in `ci.yml` (and its test); the pixel gate's stays 30. With A7a's Reports and Settings (about 2 minutes each) that is fourteen pages at top, about 27 to 28 minutes, and the shell template at full (13.3 to 17.3 minutes, in place of its top crawl) brings the job to an estimated 40 to 45 minutes, with room for A7c and A7d's pages; each page's crawl is still capped at 25 minutes. Estimated billed minutes for the canvas job (measured before the merge, when the crawl was in the visual job): a pull request about 30 to 34, main about 42 to 48 (A6's 12 to 14 and 23 to 25, plus 9 pages at 2 minutes and 1.1 minutes of gate on a pull request); GitHub's runner is not measured. The $75 a month Actions budget (Carson, 2026-11-29) replaces the stop line.

## Open questions for Carson

1. **The reference pictures' 40 MB cap (A6's open question 2, now measured).** After A7b (with A7a's pictures merged in and everything compressed) the 151 pictures hold 34,042,838 bytes, and the goldens folder 34,095,211 bytes, 81.3 % of the cap of 41,943,040 bytes (40 MiB), with 7,847,829 bytes (7.48 MiB) left (before the merge and compression: 100 pictures, 34,292,571 bytes, 81.8 %); the figures after this are A7b's own, taken before compression, and the compression saves about 3.6 % of them; this paragraph's figures are in bytes and MB of 1,000,000 bytes unless a MiB is named. The ten pages' plain pictures average 450 KB at 1440 and 352 KB at 390; the 16 state pictures 173 KB each, 34.5 % of the plain bytes on top. A7a (Reports and Settings at two sizes), A7c (Maps, Canvass, Pricebook), A7d (Tools, the three Team Hub pages, the Customer panel, Index), A8a and A8b still add about 29 plain pictures; at A7b's average of 401 KB that is about 11.6 MB, and about 4.0 MB of state pictures at A7b's ratio: **about 15.6 MB more, so about 50 MB in all (47.6 MiB), 119 % of the cap**, an estimate from A7b's averages (the phone pictures are smaller). The picture cap is not raised here. Proposed: decide before A7c whether the cap rises (to 60 MB, a repository's history grows by every picture for good), or whether the plain pictures at 390 x 844 become first-screen pictures (the whole page at 1440 stays), which would save about 3.5 MB per ten pages.
2. **The canvas job's 60 minutes.** Twelve pages at top take 21.9 minutes; a 30-minute cap fits only three. Main has since split the canvas checks into their own job (ci-main-dedupe), so the pixel gate is no longer held up by them; the canvas job's cap is raised to 60 here, and the pixel gate keeps 30. Whether 60 is right for fourteen pages and the shell template at full is an estimate from A7b's 22.3 minutes; GitHub's runner is not measured.
3. **The word list's "Sample price".** The exact phrase is set aside in `words.txt` (list C) on every page, tied to open-items lines fixed by A35 (Materials) and A43 (Pricebook). Proposed: as is; the alternative (a design change that renames the label) is for the next pin. If a page-scoped exception is wanted instead, `run.ts`'s `readWords` and `wordHits` need a per-page allow first.
4. **The gate does not hold everything plan 1.5 lists, because of the picture cap.** Plan 1.5 asks for every artboard as the Owner, six key screens as Gabe, Eli and Jaran (and, line 1116, as Allen where the design draws the Project manager's view), every artboard on an empty company, and the loading, unavailable and offline states. The gate holds, for the ten pages: the Owner whole at both sizes; the Pipeline as Gabe, Eli and the General contractor, the Overview as the General contractor and Payments as Gabe and the General contractor, **first screen only**; the empty company on the Pipeline only (at both sizes); first use on the Overview's feed and unavailable on Materials; Payments in Español. Not in the gate: the Project manager's view (Allen) and Eli on any page but the Pipeline; the empty company on the other eight boards; loading and offline on every page; and any role view below the first screen (a General contractor's customer amount printed on the Overview below 900 px would move no gate picture). Those were compared at 0 pixels outside the gate (the 87-state matrix at each size, `da887cc`'s scratch specs, whole page), once, and are not repeated by CI. Whole-page role pictures would add about 450 KB at 1440 each; the 87 states at 1440 are about 39 MB at A7b's plain-picture size. Proposed: keep the gate as it is until the cap is decided (question 1), then spend what the decision allows on, in this order, the General contractor's whole-page Overview and Payments, the Project manager on the Pipeline, and loading and offline on the Pipeline; or keep the 87-state matrix as a local spec that stores no pictures and compares the app to the design in the pinned image, run by a session that holds `design-ref/` the way `npm run visual:remake -- --check` is (7.0 minutes of test time at 1440, 5.9 at 390, measured; it cannot run in CI, which does not have the design runtime), which gives every state and role at no picture cost. The scratch spec that did it is in the history at `da887cc` (`tests/visual/scratch-a7b-matrix-remake.spec.ts`).

## What the next session needs

- **Reference pictures and the manifest.** `docs/tasks/A7a.md`'s lane adds its own cases, pictures and manifest entries; the manifest is written only by a run of every case, so the session that merges the two lanes re-runs `npm run visual:remake` once (the pictures it keeps byte for byte, so nothing is added to the history twice) and `-- --check`.
- **Shared lists.** `tests/visual/capture.ts` has one new line (`CASES.push(...A7B_CASES)`) and a comment; `tests/e2e/canvas-gate/pages.ts` and `tests/unit/visual-gate.test.ts` have nine new rows each; `ci.yml` and `ci-workflow.test.ts` the 60 minutes. Another lane that adds pages edits the same lines.
- **A task that re-makes only its own pictures** runs `node tools/port/render-canvas.mjs --only='<regex>'` (the regex matches the test titles, which begin with the case id).
- **The project frame's open items stay as A6 listed them** (the frame's facts, next action, who is accountable, tab addresses and dots on the design's logic until A28; the track's wording on a cancelled job, A17; the due line's English label, A39a). The ten pages are drawn from the design's logic and sample registry; wiring each to real data is A13 onward, A25a (the Pipeline), A27a and A28 onward.
- **The differential crawl** (above) is worth keeping as a one-off method when a page is wired to data: it found nothing here because the pages are the design's own markup and logic, and it would find a wiring that moves a pixel.
