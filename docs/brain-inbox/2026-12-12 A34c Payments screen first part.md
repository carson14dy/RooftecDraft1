---
publish: false
type: session
project: Rooftec
date: 2026-12-12
tier: L
status: shipped
---
# 2026-12-12 A34c Payments screen first part

**Who:** Explore, builder, fixer, reviewer (three rounds), checker-style local runs. Advisor gates: plan and done. Run by the coordinator's documents lane.

**What:** A34c, the Payments screen, first part, on live data at the test address `projects/:id/payments-next` (not routed yet). Covers the schedule, the ledger, payment and receipt, invoices and credit memos, documents, the hand-over and the role states. Not "screen done": the rest is A34d.
- PR 153 merged at dbe38de before its review rounds 2 and 3.
- PR 155 is the follow-up that carries rounds 2 and 3 (merged).

**When:** 2026-12-12. Commits: dbe38de (PR 153 head), a0bc4ba (main merged into the branch). Recent history from `git log --oneline -5` in the app repo: 10a31b7, b3b0353, a0bc4ba, a6ef437, c26640e.

**Where:** repo RooftecDraft1. Files: app/routes.ts, app/routes/project-payments.tsx, app/components/payments/, and the tests a34c-payments-bag, a34c-payments-data and tests/e2e/a34c-payments.spec.ts. Record: docs/tasks/A34-screen.md. Brief: docs/briefs/a34c-payments-screen.md.

**Why:** Plan A34 (Payments tab). The first part puts the schedule, ledger and hand-over on live data so the rest can follow in A34d.

**How:**
- Review round 1 (2026-12-12): no blocker; four should-fix and one nit, all fixed. Round 2: one should-fix (the contract drew twice for Sales on an own job), fixed. The per-role request test was checked by mutation: 3 of its 5 tests turned red. Round 3: funding "not chosen" for a value no table stores, and a dropped connection said "Nothing was saved". Both fixed.
- Checks after round 3: typecheck pass; the two unit files 30 passed; `words:check` 5797 keys; e2e `tests/e2e/a34c-payments.spec.ts` 4 passed on local PostgreSQL 16 with PostGIS 3.4.
- Checks after main was merged (a0bc4ba): typecheck clean; `npm test` 281 files passed, 1 skipped, 5,272 tests passed; `words:check` 6,181 keys; `port:check` 131 files; build pass; whole e2e suite 230 passed, 1 skipped, 0 failed.
- CI on PR 153 head dbe38de: Checks (Node 26), End-to-end, sample build smoke, pixel gate (2 of 2 shards) and canvas checks (4 of 4) passed. Database tests skipped by the change filter; covered by the local t14 run (34 files, 238 tests passed).
- Exit lines: plan A34 "re-pointed t14 behaviour" passed per the mapping. FX09 and the t14 named cases unchanged. "Screen done": not met.
- Verify again: `npm test`, then `npx playwright test tests/e2e/a34c-payments.spec.ts`.
- Lesson: a draft PR can be merged by the coordinator before the done gate. Open a draft with "not ready, do not merge" as its first line.
- Effort, wall clock, provider wait, user wait, cost: not measured.

## Decisions for Carson's yes
- Keep the Project manager's contract sum on the page as designed, with a dated line in the change note. Proposer: (unchecked; the record says the reviewer raised it).
- Ship PR 153 before rounds 2 and 3, with their fixes in PR 155. Proposer: (unchecked).

## Next
- A34d: the cards left held (A34d1) and the route switch (A34d2).
- Open items, from the record: GAP-2, -4, -8, -11 and the Manual ledger note (see the A34d2 note).
- An English-only toast in the kept old view is left for A34d.
- Vault unreachable: no [[links]] added. Link to the A34d1, A34d2 and A34-send notes when filed.
