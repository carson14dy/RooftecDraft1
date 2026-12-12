---
publish: false
type: session
project: Rooftec
date: 2026-12-12
tier: L
status: parked
---
# 2026-12-12 A36a engine, Production's server side

**Who:** coordinator (plan gate and advisor reviews, tier L). Agents: builder, fixer, reviewer, checker, scribe. Advisor gates: plan, with the advisor in two rounds of reads. Pull-request CI result: (unchecked).
**What:** Production's server side is proved by tests and extended in three places:
- the proof of the rules as they stand: the General contractor's count rule on schedule, permit, work-order and site-review writes; the readiness read by role; the sign-off rules; the permit gates; crew assignment and its end; another company's jobs answer 404;
- the General contractor decides his own work order (`workorder.decide`), on a job he may write under the count rule, for his own crew record (migration 104);
- notices: `work_order_published` goes to the assigned General contractor; `readiness_signed` goes to the Owner and Admins. Neither goes to the actor or carries an amount;
- the work-day proposal, "ask to move" (migration 105): the General contractor proposes one work day and withdraws it; the Owner or an Admin accepts it through the existing work-day path, or returns it with a reason. Notice `workday_proposed` goes to the Owner and Admins.
The screens (A36a-1, A36a-2) and the Production re-pin follow as their own pull requests.
**When:** 2026-12-12, branch `claude/a36a-production` from main `b6d2290`, with main merged in. Measured on `0f1e62d` (main `4c1e514` merged in). Commit history to be checked with `git log --oneline -5` in the app repo (unchecked at write time).
**Where:** repo RooftecDraft1, branch above. Files: `server/authorize.ts`, `server/work-orders.ts`, `server/readiness.ts`, `server/notifications.ts`, `server/work-day-proposals.ts` (new), `server/payments.ts`, `server/lien.ts` (`assertWorkDayInWindow` exported), `server/export.ts`, `server/index-delete.ts`, `app/shell/notice-labels.ts`, `public/words/*.json`, `tests/integration/a36a-production.test.ts`, `tests/integration/a15-sweeps.test.ts`, `tests/unit/city-no-real-rows.test.ts`, migrations `db/migrations/104_gc_work_order_guards.sql` and `db/migrations/105_work_day_proposal.sql`. Records: `docs/changes/2026-12-12-a36a-engine.md`, `docs/tasks/A36a-engine.md`, `docs/briefs/a36a-production.md`. Cost $0.
**Why:** the plan's Production rules (A36a, `docs/plan/rooftec-app-plan.md:1706-1712`) stand on tests, the General contractor can decide his own work order and propose a work day, and the right people hear about work orders, readiness and work-day proposals.
**How:** approach was the M loop inside the L gates: plan gate, a proof ticket of 17 tests, E2 (decide and notices), E3 (work-day proposal). A reviewer asked for database-guard tests, which a fixer added. Checks measured 2026-12-12 on local PostgreSQL 16 with PostGIS:
- `npm run typecheck`: pass;
- `npm test`: 5,369 tests pass (5 skipped, 1 todo);
- `words:check` (6,365 keys each), `port:check`, `secrets:check`, `constants:check`, `licenses:check`: pass;
- `npm run build`, then `client-bundle`: pass;
- `npm run test:integration`: 186 files, 2,565 tests pass; `a36a-production` holds 43 tests;
- `npm run test:e2e` on a fresh database: 234 passed, 1 skipped;
- FX11's 13 cases unchanged (`packages/domain/test/readiness.test.ts`, 35 tests).
Defects found and fixed before the push: the General contractor refused on his own work order; the notice text showed a literal "{1}"; a proposal could name a day the work-day route would refuse; two accepted proposals could link to one work day; replays did not compare the proposer or the reason.
Verify again: `npm run typecheck && npm test`; then `npm run test:integration` and `npm run test:e2e` with `TEST_DATABASE_URL`, `DATABASE_URL` and `BETTER_AUTH_SECRET` set, on a fresh database.

**Decisions (dated; coordinator lane, recommended options, 2026-12-12):**
- "Ask to move" is the General contractor's work-day proposal. It is the only asking flow in the design (PG-WD, "It counts once Carson accepts it"). Proposed by the coordinator.
- The General contractor's writes keep the count rule (`docs/plan/rooftec-app-plan.md:288`, Production "Full"). No new refusal. Proposed by the coordinator.
- The General contractor gets `workorder.decide`, since plan :288 gives him "accept or decline his own". Proposed by the coordinator.
- Notice recipients: `work_order_published` to the assigned General contractor; `workday_proposed` and `readiness_signed` to the Owner and Admin members, never the actor. The plan names none. Proposed by the coordinator.
- A proposed day must fall in the work-day window when proposed, not only when accepted. Proposed by the coordinator.
- The pre-start payment amount is unchanged: the Owner, Admins and any member with a stored Payments read see it; the others read the word. Proposed by the coordinator.

**Decisions for Carson's yes:**
- "Ask to move" reads as the General contractor's work-day proposal.
- The readiness notice goes to the Owner and Admins.
- The pre-start amount: plan :1709 and the code show it to the Owner and Admins, while `permissions.md:50` (A15) also gives the deposit amount to the Project manager, and to Sales on their own jobs. Kept as built until Carson decides.

**Next (open items):**
- Payments screen's accept and return controls for a proposed work day (design `Project-Payments.logic.ts:563-575`) belong to that screen; the route is in this change.
- A stored Production permission of none or read does not remove the General contractor's `workorder.decide`: it sits in no access-table area, like `crew.assign`. Adding it to the Production area would hand it to a Project manager or Sales member with a stored Full.
- A sole General contractor deciding under the count rule on an unassigned job gets no work-order notice (goes to the assigned General contractor only).
- The notice-choices screen may list "Work orders published on your jobs" to roles that hold `workorder.decide` but never receive it.
- Notices are not withdrawn when a proposal is withdrawn or decided; notices have no such support.
- Screens A36a-1 and A36a-2 and the Production re-pin: next pull requests.
- Pull-request CI on the branch head: (unchecked).

**How-tos learned:**
1. A git worktree whose `node_modules` symlinks to the main checkout resolves the workspace package `@rooftec/domain` from the main checkout's `packages/domain`. Keep the main checkout at the same main, or work in the primary checkout.
2. An A15 sweep needs a seeded record for every new `:id` route: add a TABLE map entry and a seed line in `tests/integration/a15-sweeps.test.ts`. Without the seed, the sweep fails with "a route with a path parameter the seed cannot fill".
3. The long-lived local e2e database accumulates City buildings, so `a42-canvass` "selection over 500" (and `a41-maps`) fail now and then on reruns. Use a fresh database.
4. A migration file renamed or edited after a local database applied it makes that database refuse to start. Recreate the local database.

**Record:** docs/tasks/A36a-engine.md; change note docs/changes/2026-12-12-a36a-engine.md. Vault unreachable at write time (`../dyt-brain` not present), so this note is parked in the repo inbox. Not committed.
