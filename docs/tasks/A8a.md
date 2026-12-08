# Task record: A8a, parity on sample data: Sign in, Customer document, Customer link page

This is the G7 record. Only measured values appear; anything not measured says so. This lane had no `design-ref/`: the reference pictures were made from the pinned design by the coordinator's re-make on this branch.

| Field | Value |
|---|---|
| Task | A8a of the app plan (4.1, A8a and A8b block): the Sign in, Customer document and Customer link page artboards are 0-pixel copies in the sample test build, every state and document kind they draw that is proportionate to compare, and the paper layout (`app/routes/_paper.tsx`, plan 1.1 tree 3) exists, empty |
| Approved | Carson DeYoung: working through the plan's tasks in order without stopping (2026-11-06; question 25, 2026-11-16). Design pin "Pin now, build app" (2026-11-25). The picture cap raised to 60 MB (2026-12-08, per A7c's record) |
| Goal | Plan 4.1, A8a: the generated screens and page styles, reference pictures at 390 x 844 (the Document also at 1440), pixel gate, client-bundle test; no production address changes |
| Branch | `claude/a8a-parity`, built from main; main merged at A8a's merge turn (A7c and A7d in). The workers committed nothing; the session committed and pushed; pull request 70 |
| Effort | Not measured |
| Wall clock | Not measured (the session's start and end were not noted). Measured runs, 2026-12-08, pinned image: the canvas gate for the three A8a pages 41 s (24 passed, 6 skipped); the same gate on the shell template, Settings and the Pipeline 5.5 min; the 43-case stability probe (6 loads each) 4.1 min of tests |
| Provider wait, user wait | Not measured |
| Cost | $0: no paid service, purchase or package. The pinned image was already on the machine. Model usage is Carson's own |
| Exit lines | F.8 ($0 new spend): passed. No other rev 17 exit line is touched |
| Legal audit | None: no legal or licensing point arose |

## What was built

The three pages were already ported by the port tool (A1b), so the work is the paper layout, the proof and the gate around the pages:

- **`app/routes/_paper.tsx`** (new): the paper and public layout of plan 1.1 tree 3, created empty as `_office.tsx` was by A4: `<Outlet />` only. It draws no office shell, reads no viewer (no loader), loads no Motion and loads no style sheet at all (the plan says only "No shell" for tree 3, so loading no sheet is this task's choice, not the plan's); it imports `react-router` and nothing else. `app/routes.ts` registers it as `layout("routes/_paper.tsx", [])` in tree 3, after the phones' layout and before the old public screens, with a comment. **No production address changes:** `sign-in`, `set-password` and `l` stay the old screens (retired by A13 and A34); `npm run build` and `draft:check:prod` pass.
- **`tests/unit/paper-layout.test.ts`** (new, 4 tests): the layout is in the route table in tree 3 and holds no route, the three old addresses are unchanged, the layout renders only its page, imports only `react-router` (no sheet, no viewer, no shell, no Motion, no sample code, no loader or action) and shares no import with the office layout.
- **`tests/unit/client-bundle.test.ts`** (+4 tests): `routes/_paper` joins the two lists that must load no office-shell code (A4) and no Motion code (A5); one test checks the layout is in the manifest, has no child route, does not load the office layout and loads no shared style sheet; one proves that sheet check can fail (in-memory build). The manifest's `css` list is `[]` for every route (the sheets arrive through each layout's `links` as `?url` imports), so the sheet check reads the chunks: the office layout's chunk set names `/assets/kit-*.css` and `/assets/shell-*.css`, the paper layout's set names neither. Mutation-checked on the real build: a `kit.css?url` link added to `_paper.tsx` made the test fail (`expected [ '/assets/kit-…css' ] to deeply equal []`), then removed. The built layout loads `components`, `jsx-runtime` and the runtime chunk only.
- **`tests/visual/cases-a8a.ts`** (new): 43 cases (`A8A`), added to `CASES` by one import and one `CASES.push(...A8A)` in `capture.ts` (the import after the `png` import and the push before A7b's, places no other lane's lines use). 5 plain pages, whole: Sign in (`/sign-in`), its invite page (`/set-password`, design `#state=invite`) and the Customer link page (`/l`) at 390 x 844, the Document (`/documents/contract-1039`) at 390 x 844 and 1440 x 900. 38 extra views, each the first screen only and each with `shows`:

  | Page | Extra views |
  |---|---|
  | Sign in (6) | the refusal for empty fields; the forgotten-password note; the invite page's refusals for a short password and for passwords that differ (immediate, no timer); its old-invite view; access ended (`/sign-in#state=ended`) |
  | Document (18, at 1440 x 900) | the quote's older version (quote-1041-v1), the notice of cancellation (notice-1039), the execution record (execrec-1039), the change order (changeorder-1036-v3), an invoice (invoice-1032-deposit), a receipt (receipt-1032-deposit), a work order (workorder-1036-v1), the completion certificate (certificate-1032), the warranty (warranty-1032), the pick list (picklist-1036), the inspection report (inspection-1041), the notice in Español (`#lang=es` on both sides); refusals: the contract as the General contractor, an invoice as the Project manager, the contract as Sales (Eli); a document not on file (`#pg-none-h`); the "Left off this document" popover (PG-LEFT); the send sheet (P-31) |
  | Customer link (14) | the agreement, signed agreement, change order, completion papers and invoice links; the expired, withdrawn, no-longer-current and bad-link failures; the staff "Viewing as" note (the invoice link as the Project manager); the paper the General contractor is refused on the signed-agreement link; the Signing card; the document sheet (PG-DOC); the agreement to electronic records |

  - The Customer link page's states are the design's own hash (`#link=<kind>&state=<state>`), the same on the app side (`/l#…`). The Document's address names its document (`/documents/<id>`, plan 1.2), and `pickBoard` puts the same `#doc=<id>` on it that the design's link carries; `&lang=es` is kept.
  - **`shows` names what the view draws** (review fix 1). A kind or failure case uses `#pg-h1:has-text("<its heading>")` (for the Document the paper's label, for a link the kind's heading or the failure's line, for the Español notice the paper's own title, which the heading does not translate), never the bare `#pg-h1` that every paper has and the link page shows during its 250 ms busy state. `a8a-cases.test.ts` fails a bare `#pg-h1`.
  - **Three link cases drew the empty list in the first round** (agreement-1041, changeorder-1036, closeout-1032): a link lists stored papers only, and those papers are previews in the sample data (`stored: false` in `fixtures/canvas/registry.ts`) until the walk stores them. They now set the story facts that store them (`1041.agreementPrepared`, `1036.changeOrderApproved`, `1032.docs`) in `rooftec.story.v1`, through the case's `storage`: `newCaseContext` writes the same entries into `localStorage` before the page's first script on the app side and the design side alike (only the tweak props differ by side), and the design reads that key through the same `story()`. Checked on the pictures: each now lists its two papers (the agreement and the right to cancel; the certificate and the warranty; the change order). The Signing card is drawn only when papers are listed, so the agreement link now also covers it (case `sign-block`, the page scrolled to its end with `End`, which is below the first screen); the electronic-records case uses the same seed.
  - A role view shows a role's own element, not a banner: the Document has no "Viewing as" bar, so the refusals show the refusal heading `#pg-deny-h`; the link page's staff note (`pgStaffOn`) and its per-paper refusal line (`denyOn`) are each a case.
  - **Not compared, with the reason:** a refusal that comes from a timer (the sign-in's "do not match a member" 600 ms after the press, Save's "Saved" 500 ms after); the pay sheet (PG-PAY: in the sample data no installment is both invoiced and not held until the walk makes the final invoice, so the invoice link offers no "Pay now"); the Customer link's receipt and credit-memo links (their papers are Document cases); the Document's other quotes and contracts; Español on other documents (the same renderer); Sales and the Project manager on every paper (one refusal of each reason is compared).
- **Style-collision report**: A7c's exact change to `tools/port/style-collisions.mjs` (`report(pages, title, test)` and the two text lines), applied unchanged (`git apply` of A7c's diff of that file), so the lanes merge clean. `docs/tasks/A8a-style-collisions.md` (three sheets) is written by that tool and held current by `tests/unit/style-collisions-a8a.test.ts` (3 tests). Sign in restyles `.sv-shell`, `.sv-sidecol` and `.sv-main`; the three pages share class names with the phone pages (`.pg-phone`, `.pg-body`, `.pg-h1`, and the like), so they never share a document, as before.
- **Canvas gate** (review fix 4): all three pages are in `pages.ts` at depth top, after the Dashboard's row (a slot no other lane's rows use): `{ board: "SignIn", path: "/sign-in", depth: "top", popups: false }`, `{ board: "Customer-Link", path: "/l#link=executed-1039", depth: "top" }` and `{ board: "Document", path: "/documents/contract-1039", depth: "top" }`. No check is weakened. `GatePage.popups: false` makes check 8 assert that **no** popup opened (`tested === 0`; `popupCountFault` in `run.ts`, unit-tested in `a8a-cases.test.ts`), which is stricter than the default "at least one". `load()` in `run.ts` now also waits, after the still window, until no `[aria-busy="true"]` remains (at most 5 s), which takes the link page's 250 ms busy state out of the crawl. `visual-gate.test.ts` holds the depth list (the three added after the Dashboard).
- **`capture.ts`**: the import (after the `png` import) and the push (before A7b's) only. No `{ scroll }` step (A7c adds one on its branch; the sign-block case uses `{ press: "End" }` so the lanes do not depend on each other). No existing case was changed; the new ids are unique (`a8a-cases.test.ts`).
- `tests/unit/a8a-cases.test.ts` (10 tests): the five plain pages are whole at the named sizes; the other views are first screens that name what they show (15 to 45); no kind or failure case uses a bare `#pg-h1`; the three seeded links carry the facts that store their papers; every case's board is in the pinned design and the app address and design hash name the same state; each state, document kind, Español, role, popover, sheet and failure case is there; the three pages are in the canvas gate (Sign in with `popups: false`); check 8's count rule.
- `tests/visual/README.md`: the A8a cases paragraph (placed after the "Whole pages" bullet, where no other lane's paragraph goes; marked "the pictures are not made yet") and the canvas-gate sentence.

## App-side measurement (pinned image, Chromium 153, `--cpus=2`, `CI=true`, after `npm run sample:build`; repeated after the review fixes)

A scratch spec (deleted, not committed) ran each case through `capture.ts`'s own `newCaseContext` and `shoot()` against the sample build, 6 fresh loads per case: the case's storage set, its steps run, its `shows` element required wholly in the window before and after the viewport picture, page errors collected, each PNG hashed; the PNGs went to a scratch folder (never to `tests/visual/goldens`; no `visual:remake` was run).

| Result | Value |
|---|---|
| Cases | 43 of 43 pass (`shows` on screen before and after the viewport picture, no page error), 6 loads each. In the fix round: the Español notice's `shows` is the paper's own title (`text="Su derecho a cancelar, en palabras sencillas"`, the heading `#pg-h1` stays English); the sign-block case needed `End` (the Signing card is below the first screen). First round: the General contractor's `shows` was `.sh-vab` and then `#sh-perm-h`, neither on the Document, now `#pg-deny-h`; the pay-sheet case (never drawn: no "Pay now" in the sample data) became the electronic-records case |
| Stability | **43 of 43 cases give 6 byte-identical pictures in 6 loads** (258 loads, no retry). No fix to `app/sample/` was needed: the three boards are mounted by the bare branch of `app/sample/screen.tsx`, which mounts after the page sheet and `document.fonts.ready`, so nothing measured in a logic timer meets the fallback font. The Customer link page's 250 ms "Opening your documents" state is gone before the picture (`still()` waits 600 ms for the page to be quiet) |
| Bytes, as the browser writes them (before the pictures are compressed) | 4,453,712 in all, 43 pictures: the 5 plain pages 1,571,377 and the 38 extra views 2,882,335 (Sign in 183,530, the Document 2,017,864, the Customer link page 680,941). The largest is `document-1440x900` at 903,611; the largest extra view `document-contract-1039-left-off` at 174,536 |
| Cap | Not measured against the folder: the pictures are the re-make's. The A8a pictures as written total 4.45 MB, under the 5 MB held for this task; compression not measured |

Bytes by case: signin 26,606; set-password 31,540; customer-link 65,000; document-390x844 544,620; document-1440x900 903,611 (the five plain pages); the extra views: Sign in from 25,528 (ended) to 36,425 (passwords differ); Document first screens from 30,328 (not on file) to 174,536 (the Left-off popover), Español 149,926; Customer link first screens from 27,359 (withdrawn) to 61,565 (the refused paper). Every picture was read by eye for the states the review named (the seeded links list their papers, the sheets are open, the refusals read as named).

## Pixel results

| Run | Result |
|---|---|
| Coordinator's re-make of A8a's own cases (pinned image, 2026-12-08, `7361a94`) | **43 of 43** at 0 different pixels; 43 pictures written, 3,897,436 bytes |
| Full re-make for the manifest | At A8a's merge turn, by the coordinator, after main (with A7d) was merged in |
| CI before the manifest (pull request 70, `7361a94`) | `visual-gate.test.ts` failed its 2 manifest tests and the gate failed every A8a case on the missing manifest entry, before any comparison; every case with an entry passed at 0 different pixels |

## Checks

| Check | Result |
|---|---|
| `npm test`, 2026-12-08 | 158 files passed, 1 file failed, 1 skipped (160): 2,940 tests passed, **2 failed**, 5 skipped, 1 to do, 79 s. Both failures are in `tests/unit/visual-gate.test.ts` and have the one cause, that the 43 cases have no reference picture yet (the comparator test reads `signin-390x844.png`, and the manifest-and-folder test lists the cases). No other test failed |
| `npm run typecheck` | Passed |
| `npm run port:check` | Passed: 110 generated files match a fresh port |
| `npm run secrets:check` | Passed: 1,345 files, no credentials |
| `npm run licenses:check` | Passed: 182 production packages, no copyleft |
| `npm run constants:check` | Passed (constants.md 0.5, rules pack 0.1) |
| `npm run build`, `draft:check:prod` | Passed (166 files scanned, 11 sentinels); the only production files changed are `app/routes.ts` and the new `app/routes/_paper.tsx` |
| `npm run canvas-gate` (`CANVAS_GATE_DEPTH=top`) for the three A8a pages, `-g "SignIn at|Customer-Link at|Document at"`, pinned image, `--cpus=2`, `CI=true`, after `sample:build` | 24 passed, 6 skipped (checks 1 and 2, the outside detector, for each page), 0 failed, 41 s. Sign in: 6 presses, **0 popups** (check 8 passes under `popups: false`), 19 strings read. Customer link (`/l#link=executed-1039`): 5 presses, 3 popups, 29 strings read. Document: 16 presses, 6 popups, 182 strings read |
| Canvas gate re-run on existing pages for the `aria-busy` wait (shell template, Settings and Pipeline at depth top, same image) | 24 passed, 6 skipped, 5.5 min; counts identical to the recorded ones: shell template 171 presses and 103 popups (1,589 strings), Settings 62 and 28, Pipeline 105 and 44. The wait changed nothing there |
| `visual`, `visual:remake`, `sample:smoke`, `test:e2e` | Not run (no `design-ref/` here; no app, server or database file changed beyond the empty layout) |

## Open questions for Carson

1. **The three pages are in the canvas gate** (settled in the fix round): Sign in with `popups: false` (no popup, and check 8 asserts none opens), the link page at `/l#link=executed-1039` with the busy-state wait. Nothing is open here.
2. **The paper layout loads no style sheet yet; the plan does not say it should not.** The plan says only "No shell" for tree 3 (plan 1.1) and lists the paper sheet as a kit piece. The three pages use classes whose rules are in `kit.css` (`.kit-refuse`, `.kit-paper`, the document paper's rules) and in `shell.css` (`.sv-btn`, `.sv-fld` base rules and the element-wide rules `body`, `a`, `p`, `h1`; `kit.css` sets no element-wide rule). The task that moves the first page in (A13 for Sign in) decides what the paper layout loads: `shell.css`, a split-out base sheet, or the page's own sheet in its route's links. The design's pages as drawn here still load all three shared sheets (the sample root). This is for the A13 plan to decide.
3. **The pay sheet (PG-PAY) is not compared** (see above): it needs the sample data's final-installment invoice, which exists only after the walk.

## Not done

- The reference pictures, the design-side render and every pixel result (no `design-ref/`).
- `CHANGELOG.md`, `CURRENT_STATE.md` and the plan's A8a status line, which the coordinator writes with the pictures.
- Compression of the pictures (oxipng is not installed here).
