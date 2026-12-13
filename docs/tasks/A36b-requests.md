# Task record: A36b part 1, the change request

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | A36b part 1 of the app plan: a change request is recorded on a job, with its ending (returned or withdrawn). Brief: [docs/briefs/a36b-change-orders.md](../briefs/a36b-change-orders.md) (commit `1d5cab4e`). |
| Approved | Carson DeYoung approved the plan (2026-11-06); the coordinator started this lane (2026-12-13). |
| Tier | L (schema, money-adjacent rules, roles). |
| Goal | A request is written, listed, returned or withdrawn with its rules enforced on the server. Pricing is part 2. |
| Branch | `claude/a36b-requests`. PR 214. |
| Files | `db/migrations/107_change_request.sql`; `server/change-requests.ts`; the `change.request` action and its registries (`server/export.ts`, `server/index-delete.ts`, `server/project-history.ts`, the a15-sweeps list, the t9 export list); `tests/unit/authorize.test.ts`; the A36b integration test `tests/integration/a36b-change-requests.test.ts`; `docs/changes/2026-12-13-a36b-requests.md`; `docs/spec/data-model.md`; `CURRENT_STATE.md`; this record. |
| Migration | 107 (`change_request`, `change_request_event`). Migration 026 unchanged. |
| Effort | Not measured |
| Wall clock | Not measured |
| Provider wait, user wait | Not measured |
| Cost | $0 |

## Agents and gates
- Explore x4 (recon), builder x1, reviewer, scribe.
- Advisor gates: plan gate before the first builder starts. Done gate: the coordinator, before the mission is reported complete.

## Checks
Measured:
- `npm run typecheck`: pass.
- `npm test`: 5953 passed, 1 expected fail, 5 skipped.
- `npm run secrets:check`: pass.
- Integration on local PostgreSQL 16 with PostGIS 3:
  - a36b-change-requests 10/10
  - a15-sweeps 19/19
  - t9-export-restore 37/37
  - t15-change-order-api 28/28
  - t15-change-order-sql 19/19
  - t15-schema 8/8
  - a36a-production 48/48
- Byte-identity: `git diff --exit-code main` passes for migration 026, `fixtures/golden/fx10-change-order.json`, and the T15 change-order tests.
- CI on head f661e01f (run 49117263019): 16 jobs passed, 2 skipped (stack and OpenTofu, main only or untouched), 12 m 7 s wall clock. The records-only push after it runs the document steps only.

## Defects
- The first WIP push (`d1155f37`) imported a file that was not yet committed, and CI failed. The next push (`88a80668`) fixed it.

## Exit lines
None of rev 17 is touched beyond the change-order life. Not run end to end until part 2.

## Open items
- PRC-10 and C14 are unset: the hidden-condition decking price and the pre-authorized cap (Carson).
- Change orders stay practice copies (questions 35 and 47, Carson).
- Pricing, P-84, notices and screens are not in part 1.
