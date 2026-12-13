# Task record: A36b part 2, pricing and P-84

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | A36b part 2 of the app plan: a recorded change request is priced into a new change-order version, and the changed prices of any version can be listed (P-84). Part 1: [docs/tasks/A36b-requests.md](A36b-requests.md). |
| Approved | Carson DeYoung approved the plan (2026-11-06); the coordinator started this lane (2026-12-13). |
| Tier | L (money, roles, schema-adjacent). |
| Goal | A priced change order is written from an open, matching change request, in one transaction with its event. The changed-prices list is served with hidden costs withheld. |
| Branch | `claude/a36b-pricing`. PR 215, based on main after PR 214 merged. |
| Files | `server/quotes.ts` quote-version route (`changeRequestId`, `rateOrigins` moved to module level, `versionChangedPrices`); `server/change-orders.ts` (the changed-prices route); `server/change-requests.ts` (`assertPriceable`, `recordPriced`, notices); `server/notifications.ts`; `packages/domain/src/changed-prices.ts`; `app/shell/notice-labels.ts`; `public/words/en.json`, `public/words/es.json`; `tests/integration/a36b-pricing.test.ts`; `docs/changes/2026-12-13-a36b-pricing.md`; `docs/tasks/A36b-pricing.md`; `CURRENT_STATE.md`; `docs/brain-inbox/2026-12-13-a36b-pricing.md`. |
| Migration | None. Migration 026 unchanged. |
| Effort | Not measured |
| Wall clock | Not measured |
| Provider wait, user wait | Not measured |
| Cost | $0 |

## Agents and gates
- Builder, reviewer (round 1), fixer as needed, scribe.
- Advisor gates: plan gate before the first builder starts. Done gate: the coordinator, before the mission is reported complete. Not measured whether a strike gate was used.

## Checks
Measured:
- `npm run typecheck`: clean.
- `npm test`: 316 files, 5958 passed.
- Integration, group 1: a15-sweeps, a36b-change-requests, t15-change-order-api, t15-change-order-sql: 76 passed.
- Integration, group 2: a20a-notifications, a31a-quote-engine, a31a-screen-roles, t11-estimator, t12-quote-api, t12-review-api, t12-races, a14-roles: 110 passed.
- a36b-pricing: 11/11 (with the root-mismatch guard, two-key pricing and the price-change message), 15 of 15 runs alone. It fails when another full suite shares the local cluster, which resets the shared database roles; run it alone.
- Byte-identity: `git diff --exit-code` on migration 026, `fixtures/golden/fx10-change-order.json`, and the T15 change-order tests: exit 0.
- Review round 1: passed. Nits: message wording; root-mismatch and concurrency tests; an unreachable cost-hiding branch.
- CI on f0e12311 (PR 215, the code after the review fixes): 16 jobs passed, 2 skipped; this includes the full database suite on PostgreSQL 18 in three shards.
- The local full database suite was not a clean run. Other agents ran database tests on the same local cluster at the same time and reset the shared login roles, so it hit `password authentication failed` and was stopped at 25 minutes. The four files that failed under that load pass alone: t15-closeout-sql 45/45, t15-readiness-api 24/24, t14-documents-sql 14/14, t14-ledger-sql 17/17. `licenses:check` and `constants:check` pass.

## Defects
- Review round 1 nits fixed (message wording, root-mismatch and concurrency tests); round 2 passed with record nits, fixed.

## Exit lines
None of rev 17 is touched beyond the change-order life. Not run end to end.

## Open items
- PRC-10 and C14 are unset: the hidden-condition decking price and the pre-authorized cap (Carson).
- Practice copy: questions 35 and 47 (Carson).
- Spanish notice wording: this lane's translations, for Carson's review.
- Changed-prices cost hiding is unit-tested only; reachable through the API once a role other than Owner or Admin holds `changeorder.approve`.
