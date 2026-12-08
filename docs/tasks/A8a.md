# Task record: A8a, parity on sample data: Sign in, Customer document, Customer link page

This is the G7 record. Only measured values appear; anything not measured says so. **Draft:** the reference pictures do not exist yet. This lane had no `design-ref/`, so the design side was never rendered and nothing was compared at 0 pixels; the pictures and their gate results are the coordinator's re-make (marked "pending" below).

| Field | Value |
|---|---|
| Task | A8a of the app plan (4.1, A8a and A8b block): the Sign in, Customer document and Customer link page artboards are 0-pixel copies in the sample test build, every state and document kind they draw that is proportionate to compare, and the paper layout (`app/routes/_paper.tsx`, plan 1.1 tree 3) exists, empty |
| Approved | Carson DeYoung: working through the plan's tasks in order without stopping (2026-11-06; question 25, 2026-11-16). Design pin "Pin now, build app" (2026-11-25). The picture cap raised to 60 MB (2026-12-08, per A7c's record) |
| Goal | Plan 4.1, A8a: the generated screens and page styles, reference pictures at 390 x 844 (the Document also at 1440), pixel gate, client-bundle test; no production address changes |
| Branch | `claude/a8a-parity`, built from main; the A7c and A7d branches are not merged. No commit, push or pull request by the worker; no CI run triggered |
| Effort | Not measured |
| Wall clock | 2026-12-08, about 17:25 to 17:50 UTC (estimated from file times, the start and end not noted). The canvas run: 17:43:06 to 17:43:46 UTC and 17:44:03 to 17:44:32 UTC. The 32-case stability probe: 5.3 min of tests |
| Provider wait, user wait | Not measured |
| Cost | $0: no paid service, purchase or package. The pinned image was already on the machine. Model usage is Carson's own |
| Exit lines | F.8 ($0 new spend): passed. No other rev 17 exit line is touched |
| Legal audit | None: no legal or licensing point arose |

## What was built

The three pages were already ported by the port tool (A1b), so the work is the paper layout, the proof and the gate around the pages:

- **`app/routes/_paper.tsx`** (new): the paper and public layout of plan 1.1 tree 3, created empty as `_office.tsx` was by A4: `<Outlet />` only. It draws no office shell, loads no `shell.css` or `kit.css`, reads no viewer (no loader), loads no Motion and no page sheet; it imports `react-router` and nothing else. `app/routes.ts` registers it as `layout("routes/_paper.tsx", [])` in tree 3, after the phones' layout and before the old public screens, with a comment. **No production address changes:** `sign-in`, `set-password` and `l` stay the old screens (retired by A13 and A34); `npm run build` and `draft:check:prod` pass.
- **`tests/unit/paper-layout.test.ts`** (new, 4 tests): the layout is in the route table in tree 3 and holds no route, the three old addresses are unchanged, the layout renders only its page, imports only `react-router` (no sheet, no viewer, no shell, no Motion, no sample code, no loader or action) and shares no import with the office layout.
- **`tests/unit/client-bundle.test.ts`** (+3 tests): `routes/_paper` joins the two lists that must load no office-shell code (A4) and no Motion code (A5), and one new test checks the layout is in the manifest, loads no style sheet, has no child route and does not load the office layout. The built layout loads `components`, `jsx-runtime` and the runtime chunk only.
- **`tests/visual/cases-a8a.ts`** (new): 32 cases (`A8A`), added to `CASES` by one import and one `CASES.push(...A8A)` in `capture.ts`, after A7b's push. 5 plain pages, whole: Sign in (`/sign-in`), its invite page (`/set-password`, design `#state=invite`) and the Customer link page (`/l`) at 390 x 844, the Document (`/documents/contract-1039`) at 390 x 844 and 1440 x 900. 27 extra views, each the first screen only and each with `shows`:

  | Page | Extra views |
  |---|---|
  | Sign in (5) | the refusal for empty fields; the forgotten-password note; the invite page's refusal for a short password; its old-invite view; access ended (`/sign-in#state=ended`) |
  | Document (13, at 1440 x 900) | the quote's older version (quote-1041-v1), the notice of cancellation (notice-1039), the execution record (execrec-1039), the change order (changeorder-1036-v3), an invoice (invoice-1032-deposit), a receipt (receipt-1032-deposit), a work order (workorder-1036-v1), the completion certificate (certificate-1032), the warranty (warranty-1032), the pick list (picklist-1036), the inspection report (inspection-1041), the notice in Español (`#lang=es` on both sides), the contract as the General contractor (the refusal, `#pg-deny-h`) |
  | Customer link (9) | the agreement, signed agreement, change order, completion papers and invoice links; an expired link and a bad link; the document sheet (PG-DOC); the agreement to electronic records |

  - The Customer link page's states are the design's own hash (`#link=<kind>&state=<state>`), the same on the app side (`/l#…`). The Document's address names its document (`/documents/<id>`, plan 1.2), and `pickBoard` puts the same `#doc=<id>` on it that the design's link carries; `&lang=es` is kept.
  - A role view shows a role's own element, not a banner: the Document has no "Viewing as" bar, so the General contractor's case shows the refusal heading `#pg-deny-h`.
  - **Not compared, on purpose:** a refusal that comes from a timer (the sign-in's "do not match a member" 600 ms after the press, Save's "Saved" 500 ms after), the pay sheet (PG-PAY: in the sample data no installment is both invoiced and not held until the walk makes the final invoice, so the invoice link offers no "Pay now"), the Customer link's receipt and credit-memo links, the Document's other quotes and contracts, Español on other documents.
- **Style-collision report**: A7c's exact change to `tools/port/style-collisions.mjs` (`report(pages, title, test)` and the two text lines), applied unchanged (`git apply` of A7c's diff of that file), so the lanes merge clean. `docs/tasks/A8a-style-collisions.md` (three sheets) is written by that tool and held current by `tests/unit/style-collisions-a8a.test.ts` (3 tests). Sign in restyles `.sv-shell`, `.sv-sidecol` and `.sv-main`; the three pages share class names with the phone pages (`.pg-phone`, `.pg-body`, `.pg-h1`, and the like), so they never share a document, as before.
- **Canvas gate**: the Document at `/documents/contract-1039`, depth top (`pages.ts`; `visual-gate.test.ts` holds the list). Sign in and the Customer link page are **not** in it yet (below).
- **`capture.ts`**: the import and the push only. No `{ scroll }` step was needed, so none was added. No existing case was changed; the new ids are unique (`a8a-cases.test.ts`).
- `tests/unit/a8a-cases.test.ts` (6 tests): the five plain pages are whole at the named sizes; the other views are first screens that name what they show (15 to 30); every case's board is in the pinned design and the app address and design hash name the same state; each state, document kind, Español and role case is there; the Document is in the canvas gate.
- `tests/visual/README.md`: the A8a cases paragraph (marked "the pictures are not made yet") and the canvas-gate sentence.

## App-side measurement (pinned image, Chromium 153, `--cpus=2`, `CI=true`, after `npm run sample:build`)

A scratch spec (deleted, not committed) ran each case through `capture.ts`'s own `newCaseContext` and `shoot()` against the sample build, 6 fresh loads per case: the case's storage set, its steps run, its `shows` element required wholly in the window before and after the viewport picture, page errors collected, each PNG hashed; the PNGs went to a scratch folder (never to `tests/visual/goldens`; no `visual:remake` was run).

| Result | Value |
|---|---|
| Cases | 32 of 32 pass (`shows` on screen, no page error), 6 loads each. One round of fixes: the General contractor's `shows` was `.sh-vab` and then `#sh-perm-h`, neither on the Document; it is `#pg-deny-h`. The pay-sheet case (never drawn: no "Pay now" in the sample data) became the electronic-records case |
| Stability | **32 of 32 cases give 6 byte-identical pictures in 6 loads** (192 loads, no retry). No fix to `app/sample/` was needed: the three boards are mounted by the bare branch of `app/sample/screen.tsx`, which mounts after the page sheet and `document.fonts.ready`, so nothing measured in a logic timer meets the fallback font. The Customer link page's 250 ms "Opening your documents" state is gone before the picture (`still()` waits 600 ms for the page to be quiet) |
| Bytes, as the browser writes them (before the pictures are compressed) | 3,726,880 in all, 32 pictures: the 5 plain pages 1,571,377 and the 27 extra views 2,155,503 (by case below) |
| Cap | Not measured against the folder: the pictures are the re-make's. Estimated with A7b's 11.5 % compression saving, about 3.3 MB |

Bytes by case: signin 26,606; set-password 31,540; customer-link 65,000; document-390x844 544,620; document-1440x900 903,611 (the five plain pages); the extra views: Sign in 29,629 (empty), 32,256 (forgot), 33,969 (short password), 25,723 (old invite), 25,528 (ended); Document first screens from 38,061 (General contractor) to 149,926 (Español); Customer link first screens from 27,385 (expired) to 58,410 (document sheet). The largest is `document-1440x900` at 903,611.

## Pixel results

**Pending the coordinator's re-make.** Not measured: the design side, the reference pictures, `npm run visual`, `visual:remake -- --check` and the picture size after compression. `visual-gate.test.ts` fails two tests until the pictures exist (below).

## Checks

| Check | Result |
|---|---|
| `npm test`, 2026-12-08 | 158 files passed, 1 file failed, 1 skipped (160): 2,935 tests passed, **2 failed**, 5 skipped, 1 to do, 72.9 s. Both failures are in `tests/unit/visual-gate.test.ts` and have the one cause, that the 32 new cases have no reference picture yet (the comparator test reads `signin-390x844.png`, and the manifest-and-folder test lists the 32). No other test failed |
| `npm run typecheck` | Passed |
| `npm run port:check` | Passed: 110 generated files match a fresh port |
| `npm run secrets:check` | Passed: 1,338 files, no credentials |
| `npm run licenses:check` | Passed: 182 production packages, no copyleft |
| `npm run constants:check` | Passed (constants.md 0.5, rules pack 0.1) |
| `npm run build`, `draft:check:prod` | Passed (166 files scanned, 11 sentinels); the only production files changed are `app/routes.ts` and the new `app/routes/_paper.tsx` |
| `npm run canvas-gate` for the Document, `-g "Document at"`, pinned image, `--cpus=2`, `CI=true`, after `sample:build` | 8 passed, 2 skipped (checks 1 and 2, the outside detector), 0 failed: 16 presses, 6 popups, 182 strings read, 21 seconds of crawl |
| Canvas gate for Sign in (`/sign-in`, phone) | **Check 8 fails** ("popups were opened, so the check looked at something": the page has no popup, 0 tested); the other checks pass. Left out of `pages.ts` |
| Canvas gate for the Customer link page (`/l`, then `/l#link=executed-1039`, phone) | **Check 8 fails**: 4 presses, 0 popups, 10 strings read. The page draws "Opening your documents" for 250 ms from its mount (`pgMount`); the crawl's still window is 150 ms (`run.ts`), so it crawls that state. Left out of `pages.ts` |
| `visual`, `visual:remake`, `sample:smoke`, `test:e2e` | Not run (no `design-ref/` here; no app, server or database file changed beyond the empty layout) |

## Open questions for Carson

1. **Sign in and the Customer link page are not in the canvas gate.** Sign in has no popup and check 8 demands one; the link page's 250 ms load state is crawled instead of the page. A small change to `tests/e2e/canvas-gate/run.ts` and its spec would take them in (a per-page flag for "no popups", and a longer still window for the link page). It is outside A8a's files, so it was not made.
2. **The paper layout loads no `kit.css` or `shell.css`, as the plan has it, but the three pages use their classes** (`.sv-btn`, `.sv-fld`, `.kit-refuse`, `.kit-paper`, the document paper's own rules). The task that moves the first page in (A13 for Sign in) must either split a paper sheet out of `kit.css` or load the kit sheet on that route; the design's pages as drawn here still load all three shared sheets (the sample root). This is for the A13 plan to decide.
3. **The pay sheet (PG-PAY) is not compared** (see above): it needs the sample data's final-installment invoice, which exists only after the walk.

## Not done

- The reference pictures, the design-side render and every pixel result (no `design-ref/`).
- `CHANGELOG.md`, `CURRENT_STATE.md` and the plan's A8a status line, which the coordinator writes with the pictures.
- Compression of the pictures (oxipng is not installed here).
