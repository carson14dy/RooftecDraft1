# Task record: A32 screen, the customer document viewer

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | A32 of the app plan ("A32 · Customer document viewer"): the screen. Tier L (role refusals on money papers) |
| Approved | Plan row A32, Carson DeYoung 2026-11-17. Carson's standing approval to work the tasks in order (2026-11-06). Coordinator assigned the task 2026-12-12. Brief `docs/briefs/a32-document-screen.md` |
| Goal | The customer document viewer on `claude/a32-document-screen`: one read path (`/api/documents/:id` and `/file`) on the list's own checks, the General contractor's document rule, and the paper region as the stored file's own lines |
| Branch | `claude/a32-document-screen` (PR #157), from main `086ae072`; main merged three times while it was open (`c0522583`, then A42b, then `c48d718b`) |
| Files | `app/pages/document/{Document.tsx,bag.ts,data.ts,live.css,words.ts}`, `app/routes/document.tsx`, `app/routes.ts`, `app/shell/links.ts`, `app/pages/project/overview/bag.ts`, `public/words/en.json` and `es.json`, `server/documents.ts`, `server/work-order-lines.ts` (new), `server/job-documents.ts`, `server/materials.ts`, `server/project-overview.ts`, `server/api.ts`; tests `tests/integration/a32-document-screen.test.ts` (new), `a15-sweeps`, `a28-overview`, `tests/unit/a32-document-bag.test.ts` (new), `a32-document-parity.test.ts` (new), `shell-links`, `client-bundle`, `port-isolation`, `city-no-real-rows`, `tests/e2e/a32-document.spec.ts` (new); the brief |
| Effort | Not measured |
| Wall clock | Start 15:46 UTC; records written 16:45 UTC; first full CI run 16:52–17:15 UTC, 2026-12-12 |
| Provider wait, user wait | Provider wait: not measured. User wait: 0 |
| Cost | $0 |
| Agents | Explore x4 (recon); builder x2 (T1 server, T2 page); fixer x2; checker x3; reviewer x2 (review and re-check); scribe |
| Gates | Advisor plan gate, twice (paper display approach; General contractor byte access), passed with conditions, all settled. Done gate: held once (Document links from other screens, the Spanish footer proof, a `from` guard, stale records), then settled |
| Exit lines | FX14: passed, via `a32-document-screen`. Every other rev 17 exit line: not run (the brief names no others) |

## Decisions

The dated decision lines are in `docs/changes/2026-12-12-A32-screen.md` (a to k) and in `docs/decisions/decision-register.md`. The paper is the stored file's own lines, with no drawn blocks; "screen done for every document kind" is not met for the paper region.

## Checks and defects

| Check | Result |
|---|---|
| `npm run typecheck` | PASS |
| `npm test` (unit) | 207 files; 3,711 passed, 5 skipped |
| `npm run port:check` | 131 match |
| `npm run words:check` | 5,800 keys in each language |
| `npm run secrets:check`, `npm run licenses:check`, `npm run constants:check` | PASS |
| `npm run build`, then `client-bundle.test.ts` | 51 passed |
| Integration batch: a15-sweeps, a32-document-screen, a32-documents, a28-overview, t8-photos, a28-retire-files, a34*, t12-customer-pdf | 8 files; 101 passed. Then a32-document-screen: 9 of 9 after the last fix |
| Playwright: a32-document, a28*, a34* | 11 passed |
| Whole integration suite | Not run locally (out of memory). Runs in CI |
| CI on `eb4608dd` (after the second main merge) | Every job passed (integration 3 of 3 shards, end-to-end, sample build smoke, pixel gate 2 of 2, canvas checks 4 of 4) except Checks (Node 26): `draft:check:prod` found ".dc.html" in the production build (defect 5) |
| `node draft/check-static.mjs --prod` after the fix | passed (229 files, 11 sentinels) |

Defects found in review, all fixed and re-checked:

1. BLOCKER: W34 job files (the per-kind rule `mayOpenProjectFile` was not applied in the viewer).
2. SHOULD-FIX: fingerprint headers reached the General contractor.
3. SHOULD-FIX: an English page footer shown in Spanish.
4. SHOULD-FIX (later): the work order header.
5. CI: Back's `from` carried the design's file name with its `.dc.html` extension (the Overview linked `from=Survey2-Project.dc.html`), a sentinel the production build may not hold. `from` now carries the screen name without the extension (`Survey2-Project`, with an optional `#fragment`), which `shellHref` reads.
6. Done gate: `from=constructor` passed the check and met inherited table keys; names an object already answers to are refused (`Object.hasOwn`), with tests. The Spanish footer is proven through the word files' own lookup (`Page 1 of 2` → `Página 1 de 2`).

Local only, not caused by A32: `tests/integration/a28-job-files.test.ts`, "round-trips the name…", fails in this container identically on main (an en-dash file name, 400).

## Exit lines

| Line | Result |
|---|---|
| FX14 | Passed (`a32-document-screen`) |
| Plan test "no internal figure, constant ID or draft value on any customer document" | Failed for the stored agreement and execution record (constant IDs such as `(CLK-11)` in their terms lines, written by the engine's templates); passed for every other kind. Open item for Carson |
| Plan "Done when: `Document` meets screen done for every document kind" | Not met: the paper region shows the stored file's lines, not the drawn blocks, and the Owner, Gabe, Eli and Jaran pixel match of the rest of the page was not measured. The A32 plan row stays open |
| Other rev 17 exit lines | Not run |

## Screen-done verification (2026-12-13, lane "screens 5")

Re-checked against the plan's "screen done" (`docs/plan/rooftec-app-plan.md:1124`) on main `41471d7b`. Nothing in the A32 files has changed since 2026-12-12. The row stays open: three clauses fail or are unmeasured, and what closes them is a Carson decision or a task of its own.

| Clause | Result | Evidence | Who closes it |
|---|---|---|---|
| Owner, full seed, both sizes, 0 px | Pass on the sample build; production page not measured | `document-1440x900`, `document-390x844` and one case per document kind (`tests/visual/cases-a8a.ts:86-113`) green in CI, on the sample build. The live paper region is the stored file's lines, not the drawn blocks (decision a), so it cannot match the design | Carson (open item 5, `docs/plan/open-items.md:432`) |
| First-use state on an empty company | Not measured | No first-use case; `document-not-on-file` (`cases-a8a.ts:117`) is the nearest state | A new case, if the design draws one |
| Gabe, Eli, Jaran, Allen | Partly measured on the sample build | The refusals as Jaran (`document-contract-1039-gc`), Allen (`document-invoice-1032-deposit-pm`) and Eli (`document-contract-1039-sales`), `cases-a8a.ts:114-116`. No Gabe case, and the page has no "Viewing as" bar | Carson's open items 2 and 3 (`open-items.md:429-430`) decide which papers those roles see |
| Ten canvas checks | 8 of 10 run and pass | `tests/e2e/canvas-gate/pages.ts:25`, depth top; checks 1 and 2 (the design detector) need the outside tool | `CANVAS_DETECTOR` (outside tool) |
| No sample data in the production build | Pass | `npm run build`, then `tests/unit/client-bundle.test.ts` (`routes/document` chunks and sources, `:271`, `:290`, `:478-486`) and `node draft/check-static.mjs --prod` (256 files, 11 sentinels), 2026-12-13 | — |
| No design logic in `app/ui/legacy/` | **Fail** | `app/ui/legacy/Document.logic.ts` (8,087 bytes), imported by `app/pages/document/bag.ts` and the parity test; the shared paper logic `_docs.logic.ts` also serves Customer-Link and Field-Sales | A rewrite task of its own, as A24, A50b and A36b did (`REWRITTEN`, `tools/port/port.mjs:344`) |
| No line in the open-items list | **Fail** | `docs/plan/open-items.md:320, 428-434` | Carson for items 1, 2, 3, 5 and 6 (item 1: constant IDs such as `(CLK-11)` in stored agreements, which moves stored fingerprints); item 4 waits on the send sheet P-31 |
