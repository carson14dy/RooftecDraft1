---
publish: false
type: session
project: Rooftec
date: 2026-12-13
tier: L
status: shipped
---
# 2026-12-13 A36a-1 screen, the Production page

**Who:** Explore, builders (3), fixers (3 rounds), reviewer (3 rounds), general-purpose (local end-to-end diagnosis), scribe. Advisor gates: plan gate (go, with conditions in the brief); done gate: see PR 206.
**What:** `/projects/:id/production` draws the readiness card and sign sheet, Schedule, Work days, Crew and work order on real data. Change-order and site cards wait for A36b and A36a-2. Scheduling controls follow the stored Production access as well as the count rule.
**When:** 2026-12-13, about 09:32 to 11:00 UTC. Commits: see `git log --oneline -5` on `claude/a36a-1-production-page` (head at writing: `7900041a`).
**Where:** repo `RooftecDraft1`, branch `claude/a36a-1-production-page`, PR 206. Files: `app/pages/project/production/`, `app/pages/project/access.ts`, the production route module, `app/shell/ProjectFrame.tsx`, `tests/e2e/a36a-1-production.spec.ts`, word files.
**Why:** The plan's A36a row (`docs/plan/rooftec-app-plan.md:1706-1712`) splits Production into cards. This is part 1, so each page stays under the size rule.
**How:** Typecheck clean. Unit tests 4,693 passed in 254 files. Words check 7,293 keys each language. Port check 131 files match. End-to-end 8 of 8 passed locally on PostgreSQL 16 with PostGIS. CI on ticket 1 green; final head: see PR 206. Database suite not run locally (no server change). Pictures of role views and Español: not made. Verify again: `npm run typecheck`, `npx vitest run tests/unit`, `npm run words:check`, `npm run port:check`.

## Decisions for Carson's yes
- Work-day accept and return wait for a Payments re-pin of the "until Carson accepts it" sentence, then a follow-up PR before A36a-2. Reason: the block names Carson. Proposed by: the reviewer (round 1 blocker), decided by the coordinator as an open item.
- Scheduling controls follow stored Production access, not only the count rule. Reason: not recorded in the coordinator's summary (unchecked). Proposed by: reviewer (round 2).

## Next
- (a) Owner accept or return of a work day (Payments re-pin, then wiring of `runWorkDayDecision`).
- (b) Cancel a schedule entry: notice only today.
- (c) Confirm sheet file and time fields refuse input.
- (d) Crew assign, readiness sign and work-order decide follow the role.
- (e) Typed "Dec 30" in early January rolls to next year.
- (f) `pgWdNone` stays off.
- (g) Carson's questions: pre-start amount (plan :1709 vs A15); "ask to move" reading; readiness notice recipients.
- (h) Delete old branches `claude/a37-closeout-page` and `claude/a36a-1-production-screen`.
- Vault unreachable this session: this note stays in `docs/brain-inbox/` until the vault is reachable.
