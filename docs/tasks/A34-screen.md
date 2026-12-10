# Task record: A34c, the Payments screen, first part

| Field | Value |
|---|---|
| Task | A34c: schedule, ledger, payment and receipt, invoices and credit memos, documents, hand-over and role states of `Project-Payments`, on live data; not routed (test address `projects/:id/payments-next`) |
| Approved | Tier L under the standing approval (2026-11-06) and `docs/briefs/a34c-payments-screen.md` (2026-12-10) |
| Level of done | Local task. Not screen done (A34d) |
| Checks | typecheck, `npm test` (4645 passed), `words:check` (5609 keys), `port:check`, `secrets:check`, `npm run build`: pass. `tests/e2e/a34c-payments.spec.ts`: 2 passed against the local PostgreSQL. Pixel gate and canvas checks: CI judges (see the pull request) |
| Effort, wall clock, provider and user wait, cost | Not measured |
