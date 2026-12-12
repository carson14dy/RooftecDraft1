# Task record: A36a engine, Production's server side

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | A36a of the app plan (`docs/plan/rooftec-app-plan.md:1706-1712`), first pull request: the server side of Production. The re-pin and the two screen parts (A36a-1, A36a-2) follow. |
| Approved | Carson DeYoung: working through the plan's tasks in order without stopping (2026-11-06). The coordinator assigned A36a to the project-frame lane, to start once A34 was on main ("A36a Production is unblocked", 2026-12-12). |
| Goal | The rules Production stands on are proved by tests. The General contractor decides his own work order and proposes a work day. Work-order, readiness and work-day notices reach the right people. |
| Branch | `claude/a36a-production`, from main `b6d2290`, with main merged in |
| Files | `server/authorize.ts`, `server/work-orders.ts`, `server/readiness.ts`, `server/notifications.ts`, `server/work-day-proposals.ts` (new), `server/payments.ts` (wiring), `server/lien.ts` (`assertWorkDayInWindow` exported), `server/export.ts`, `server/index-delete.ts`, `app/shell/notice-labels.ts`, `public/words/*.json`, `tests/integration/a36a-production.test.ts`, `tests/integration/a15-sweeps.test.ts` (a proposal seeded so its sweeps reach the new routes), `tests/unit/city-no-real-rows.test.ts` (allow-list line), and migrations `db/migrations/104_gc_work_order_guards.sql` and `105_work_day_proposal.sql`. |
| Migrations | **104** (`104_gc_work_order_guards.sql`: the crew-record and work-order-acceptance guards for the General contractor) and **105** (`105_work_day_proposal.sql`). This lane's block is 100 to 109. |
| Effort, wall clock, provider wait, user wait | Not measured |
| Cost | $0: no paid service, purchase or paid tier, no package added. |
| Legal audit | None needed: no customer document, rule pack, clock value or paperwork wording changes. |

## Process
Tier L, coordinator lane:
- **Plan gate, with the advisor, in two rounds of reads.** It settled "ask to move", the count rule, the notice recipients and the pre-start amount.
- **The proof ticket:** 17 tests. One written rule did not hold: the General contractor deciding his own work order.
- **E2:** his `workorder.decide`, and the notices. A reviewer asked for database-guard tests, which a fixer added.
- **E3:** the work-day proposal. A fixer added the day window at propose time, the one-General-contractor case and the City allow-list line. A reviewer then found one should-fix (one work day per accepted proposal) and two nits, all fixed.

## Checks
See the change note, [2026-12-12-a36a-engine.md](../changes/2026-12-12-a36a-engine.md), "Checks".

**Defects found and fixed before the push:**
- the General contractor refused on his own work order;
- the notice text showing "{1}";
- a proposal that could name a day the work-day route would refuse;
- two accepted proposals linked to one work day;
- replays that did not compare the proposer or the reason.

## Exit lines
None of the rev 17 exit lines is touched.

## Open items
In the change note:
- for Carson: the pre-start amount (plan :1709 against A15), the ask-to-move reading, and the readiness notice's recipients;
- the Payments screen's accept and return controls;
- `workorder.decide` outside the access table;
- smaller notice points.
