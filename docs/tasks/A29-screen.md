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

## "Screen done" clauses

| Clause | Result |
|---|---|
| 0 different pixels as Owner at both sizes | Not run in this ticket: CI's pixel gate (`page-lead-*`, `sales-new-lead-390x844`) is the record |
| First-use state on an empty company | Not run (needs the pinned image) |
| Gabe, Eli and Jaran views | The parity test covers them key by key; Jaran read only and Sales without "Lead from" are covered by `a29-lead.spec.ts`. The pictures were not run |
| Ten canvas checks | Not run here: CI's canvas checks |
| No sample data in the production build | Passed: `client-bundle.test.ts` (44) and `draft:check:prod` |
| No design logic left in `app/ui/legacy/` | Not met: the legacy logic stays, as in A27a, A30 and A49 |
| No open-items line | Not met: see "A29 screen" in `docs/plan/open-items.md` |

## Checks (2026-12-10, T6)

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
