# Task record: A34c, the Payments screen, first part

| Field | Value |
|---|---|
| Task | A34c: schedule, ledger, payment and receipt, invoices and credit memos, documents, hand-over and role states of `Project-Payments`, on live data; not routed (test address `projects/:id/payments-next`) |
| Approved | Tier L under the standing approval (2026-11-06) and `docs/briefs/a34c-payments-screen.md` (2026-12-10) |
| Level of done | Local task. Not screen done (A34d) |
| Checks | After review (2026-12-12): typecheck, `npm test` (4773 passed), `port:check`, `secrets:check`, `constants:check`, `licenses:check`, `npm run build`: pass. Before review: typecheck, `npm test` (4645 passed), `words:check` (5609 keys), `port:check`, `secrets:check`, `npm run build`: pass. `tests/e2e/a34c-payments.spec.ts`: 2 passed against the local PostgreSQL. Pixel gate and canvas checks: CI judges (see the pull request) |
| Review (2026-12-12) | Reviewer: no blocker; four should-fix (unknown funding, unread hand-overs drawn as none, no per-role request test, Sales e2e without the amount check) and one nit (`pgSalesAmt` never set), all fixed. After the fixes: typecheck pass; `a34c-payments-bag` 25 passed, `a34c-payments-data` 5 passed; `words:check` 5795 keys; `tests/e2e/a34c-payments.spec.ts` 4 passed against a local PostgreSQL 16 with PostGIS 3.4 |
| Review round 2 (2026-12-12) | On the fix commit: pass with one should-fix (the contract drew twice for Sales on an own job; the design draws the "your job" line only without the schedule card), fixed. The per-role request test was checked by mutation: sending the payments read for a non-owner role turns 3 of its 5 tests red. After: typecheck pass; the two unit files 30 passed; e2e 4 passed |
| Exit lines | FX09 and `t14-named-cases`: unchanged; this branch changes no server, database or fixture file. The unit golden pins pass in `npm test`, and `tests/integration/t14*` ran locally on this branch: 34 files, 238 tests passed (PostgreSQL 16, PostGIS 3.4). Screen done: not met (A34d) |
| Effort, wall clock, provider and user wait, cost | Not measured |
