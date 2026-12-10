# Task record: A29 screen, the Lead tab and the New lead and Log a call sheets

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | A29 of the app plan ("A29 · Project: lead"): the screen half. Tier L |
| Approved | The coordinator, 2026-12-10, under Carson DeYoung's standing approval (2026-11-06). Brief `docs/briefs/a29-lead-screen.md` |
| Goal | `Project-Lead` live on `/projects/:id/lead`; the New menu opens New lead (P-15) and Log a call (P-17); the old New project page is retired |
| Branch | `claude/a29-lead-screen`, on the engine `claude/a29-lead-engine` (the engine's end-to-end cases ran on a scratch merge of the two; nothing committed) |
| Effort | Not measured |
| Wall clock | Not measured |
| Provider wait, user wait | Not measured |
| Cost | $0 |
| Exit lines | F.8 ($0 new spend): passed. Every other exit line was not run as an exit line |

## Tickets

- **T0:** the engine (its own branch).
- **T1:** the minimal re-pin and port.
- **T2:** the bag, the words, the data, the parity and hydration tests.
- **T3:** the page and route.
- **T4:** the writes.
- **T5:** the New lead and Log a call sheets.
- **T6:** retire `project-new.tsx`, re-point the end-to-end tests, and `a29-lead.spec.ts`. `NewLeadForm.tsx` is kept until A41 (change note).

## Review

Verdict: pass, with 2 should-fix and nits, all fixed (a found lead never reads "Company lead"; Text follows the primary phone; straight to the Lead page). A second round followed the A30 merge: Log a contact now follows the server's answer (change note).

## "Screen done" clauses (2026-12-10, after the A30 merge)

| Clause | Result |
|---|---|
| 0 different pixels as Owner at both sizes | Passed locally for the Lead, Overview, Pipeline and Measure cases and the New menu and Help popups: 52 of 52 selected cases, 0 different pixels (`npm run visual`, this machine's Chromium 158, not the pinned 153). The whole gate: 350 passed, 27 failed with the same pixel counts on `origin/main` (popup-p11-notes 102, popup-toast-undo 102, crew and canvass phone 39 to 69, maps-pin 3, quote-history 364) and the browser-version test: this machine, not the change. CI's pinned image is the record |
| First-use state on an empty company | Not run (needs the pinned image) |
| Gabe, Eli and Jaran views | The parity test covers them key by key; Jaran read only and Sales without "Lead from" by `a29-lead.spec.ts`. The pictures were not run |
| Ten canvas checks | `npm run canvas-gate -- --grep Project-Lead`: 8 passed, 2 skipped (the design detector, as for the other pages); 99 presses, 48 popups, 758 strings. `app/shell/popups/live.css` is not in the sample build (no `live-*.css` asset; `_office` is not in it) |
| No sample data in the production build | Passed: `client-bundle.test.ts` (44) and `draft:check:prod` |
| No design logic left in `app/ui/legacy/` | Not met: the legacy logic stays, as in A27a, A30 and A49 |
| No open-items line | Not met: see "A29 screen" in `docs/plan/open-items.md` (two lines closed here: the Overview's Log a call, now wired, and the lead call list order, now read back from the server) |

## Acceptance list (after the merge with A30, 2026-12-10)

| Item | Result |
|---|---|
| Lead page on `/projects/:id/lead`; a lead-step job redirects | PASS (`a29-lead.spec.ts`) |
| Text only with consent; Jaran read only; "Lead from" Owner only | PASS (`a29-lead.spec.ts`) |
| New lead sheet: duplicate warning, one job on a double Create, the same address opens the open job | PASS (`a29-lead.spec.ts`) |
| Old shell "+ Project" opens New lead through the Pipeline | PASS (`a29-lead.spec.ts`) |
| Log a contact in the New menu from the server's answer (Owner yes; plain Sales and the General contractor no) | PASS (unit, integration and `a29-lead.spec.ts`) |
| `/projects/new` retired (shows "Job not found") | PASS (`a29-lead.spec.ts`) |
| `t6-property` and `mx2-map` (the old map's New lead form, kept until A41) | NOT re-pointed: they still drive the old map and were not run here. Their database halves (`t6-properties`, `mx2-lead-from-building`) ran and passed |
| The Spanish | Unreviewed |

## Checks (2026-12-10, after the A30 merge)

| Check | Result |
|---|---|
| `npm run typecheck` | Clean |
| `npm test` | 238 files passed, 1 skipped; 4,261 tests passed, 5 skipped, 1 to do |
| `words:check`, `port:check`, `constants:check` | Pass (5,170 keys in each language; 132 generated files match; constants match) |
| `npm run build`, then `client-bundle.test.ts`; `draft:check:prod` | 44 passed; pass |
| Integration: a29-*, a30-*, t6, t7, mx2, a15-sweeps, migrations | 11 files, 161 tests passed (local PostgreSQL 16 + PostGIS) |
| Playwright on a fresh database: a29-lead (7), a30-measure, t11-measurements, a28-project; then design-cream-review-lead, design-cream-shell, studio-intake | 23 passed; 15 passed |
| Full suites on the pinned image | The pull request's CI |

## Earlier checks (T6, before the merge)

| Check | Result |
|---|---|
| `npm run typecheck` | Clean |
| `npm test` | 229 files passed, 4,061 tests passed, 5 skipped, 1 to do |
| `words:check`, `port:check` | Pass (4,936 keys in each language; 132 generated files match) |
| `npm run build`, then `client-bundle.test.ts`; `draft:check:prod` | 44 passed; pass |
| Integration: a29-lead-engine, t6, t7, mx2 | 64 passed (local PostgreSQL 16 + PostGIS) |
| Playwright `a29-lead` | 5 of 5 passed, on a scratch merge with the engine branch (this branch alone has no `may` block, so its Owner reads the page read only) |
| Playwright `a28-project`, `t6-property`, `mx2-map`, design-cream R3, review-lead, shell | 35 of 35 passed (same scratch merge) |
| Playwright design-cream 3, 5, 6, 8, a21, a22, a27a, a45 | 18 of 18 passed (same scratch merge) |
| Full suites, pixel gate, canvas checks | The pull request's CI |
