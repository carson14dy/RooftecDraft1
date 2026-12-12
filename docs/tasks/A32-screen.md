# Task record: A32 screen, the customer document viewer

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | A32 of the app plan ("A32 · Customer document viewer"): the screen. Tier L (role refusals on money papers) |
| Approved | Plan row A32, Carson DeYoung 2026-11-17. Carson's standing approval to work the tasks in order (2026-11-06). Coordinator assigned the task 2026-12-12. Brief `docs/briefs/a32-document-screen.md` |
| Goal | The customer document viewer on `claude/a32-document-screen`: one read path (`/api/documents/:id` and `/file`) on the list's own checks, the General contractor's document rule, and the paper region as the stored file's own lines |
| Branch | `claude/a32-document-screen`, from main `c0522583` (merged) |
| Files | `app/pages/document/{Document.tsx,bag.ts,data.ts,live.css,words.ts}`, `app/routes/document.tsx`, `app/routes.ts`, `app/shell/links.ts`, `app/pages/project/overview/bag.ts`, `public/words/en.json` and `es.json`, `server/documents.ts`, `server/work-order-lines.ts` (new), `server/job-documents.ts`, `server/materials.ts`, `server/project-overview.ts`, `server/api.ts`; tests `tests/integration/a32-document-screen.test.ts` (new), `a15-sweeps`, `a28-overview`, `tests/unit/a32-document-bag.test.ts` (new), `a32-document-parity.test.ts` (new), `shell-links`, `client-bundle`, `port-isolation`, `city-no-real-rows`, `tests/e2e/a32-document.spec.ts` (new); the brief |
| Effort | Not measured |
| Wall clock | Start 15:46 UTC; records written 16:45 UTC, 2026-12-12. CI not yet run |
| Provider wait, user wait | Provider wait: not measured. User wait: 0 |
| Cost | $0 |
| Agents | Explore x4 (recon); builder x2 (T1 server, T2 page); fixer x2; checker x3; reviewer x2 (review and re-check); scribe |
| Gates | Advisor plan gate, twice (paper display approach; General contractor byte access), passed with conditions, all settled. Done gate: pending |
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
| Pixel gate, canvas checks | Not run. CI |

Defects found in review, all fixed and re-checked:

1. BLOCKER: W34 job files (the per-kind rule `mayOpenProjectFile` was not applied in the viewer).
2. SHOULD-FIX: fingerprint headers reached the General contractor.
3. SHOULD-FIX: an English page footer shown in Spanish.
4. SHOULD-FIX (later): the work order header.

Local only, not caused by A32: `tests/integration/a28-job-files.test.ts`, "round-trips the name…", fails in this container identically on main (an en-dash file name, 400).

## Exit lines

| Line | Result |
|---|---|
| FX14 | Passed (`a32-document-screen`) |
| Other rev 17 exit lines | Not run |
