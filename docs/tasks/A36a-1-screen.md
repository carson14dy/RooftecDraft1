# Task record: A36a-1 screen, the Production page, part 1

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | A36a-1 of the app plan (`docs/plan/rooftec-app-plan.md:1706-1712`), the Production screen part 1: `/projects/:id/production` draws the generated Project-Production board on real data. Brief: [docs/briefs/a36a-1-production-screen.md](../briefs/a36a-1-production-screen.md), with its two plan-gate sections. |
| Approved | Carson DeYoung: working through the plan's tasks in order without stopping (2026-11-06); the coordinator queued it (2026-12-13). |
| Tier | L (readiness sign-off by role, the General contractor's count rule, the pre-start line by role). |
| Goal | The Production tab opens a live page: readiness and sign sheet, Schedule, Work days, Crew and work order. Change orders, the site card and the permit card wait for A36b and A36a-2. |
| Branch | `claude/a36a-1-production-page`. Builds on PR 204 (the reads) and A37's page pattern (PR 201). |
| PR | 206 |
| Files | `app/routes.ts` and the production route module; `app/pages/project/production/`; `app/pages/project/access.ts` (`mayDoAction`, `gcMayWrite`, moved here and shared with Closeout); `app/shell/ProjectFrame.tsx` (Production tab); the Quote page's change-order link; the end-to-end spec `tests/e2e/a36a-1-production.spec.ts`; the word files; `docs/changes/2026-12-13-a36a-1-production-screen.md`; this record. |
| Migration | None |
| Server | None changed. Reads from PR 204 are used. |
| Effort | Not measured |
| Wall clock | About 09:32 to 11:00 UTC on 2026-12-13. |
| Provider wait, user wait | Not measured |
| Cost | $0 |

## Agents and gates
- Explore (recon, and reads recon), builders (3 tickets), fixers (3 rounds), reviewer (3 rounds), general-purpose (local end-to-end diagnosis), scribe.
- Advisor gates: plan gate, go, with conditions written into the brief. Done gate: see PR 206.

## Review
- Round 1: one BLOCKER. The Owner cannot accept or return a proposed work day. Decided as an open item: the design puts accept and return on the Payments board, whose block carries a literal naming Carson, so it needs a re-pin first. Follow-up PR before A36a-2. One SHOULD-FIX (the returned-day line follows the newest proposal) fixed; two NITs fixed.
- Round 2: two SHOULD-FIX fixed: the Owner's "Accept or return on Payments" link is hidden because Payments cannot accept yet (a plain notice instead); scheduling controls follow the stored Production access.
- Round 3: pass. One SHOULD-FIX fixed (the work-day example is today, since the server takes no future day). Six unused words removed.

## Checks
Measured:
- Typecheck: clean.
- `npx vitest run tests/unit`: 254 files, 4,693 tests passed.
- `npm run words:check`: 7,293 keys in each language.
- `npm run port:check`: 131 generated files match.
- End-to-end `tests/e2e/a36a-1-production.spec.ts`: 8 of 8 passed locally on PostgreSQL 16 with PostGIS. `BETTER_AUTH_URL=http://127.0.0.1:3100` is what makes local end-to-end runs work; CI sets it.
- CI on ticket 1 (`eb43d592`): pixel gate, canvas checks and end-to-end green.
- CI on the final head: see PR 206.
- Full database suite: not run locally (no server change); CI decides.
- Pixel gate: the existing sample-build Production cases pass. Screen pictures of role views, loading, unavailable, offline and Español are not made (open item).

## Exit lines
None touched.

## Open items
- (a) The Owner's accept or return of a work day: a Payments re-pin of the "until Carson accepts it" sentence, then wiring. `runWorkDayDecision` exists in `save.ts` and is tested, but not wired.
  - Done 2026-12-13 by A36a-1c (`claude/a36a-1c-workday-decision`, commits `3373eaf8` and `1cee9f9a`): the Owner or an Admin accepts or returns the proposal on Payments, and Production links there ([record](A36a-1c-workday-decision.md)).
- (b) Cancelling a schedule entry is a notice; the board has no route-backed cancel flow.
- (c) The confirm sheet's file attach and time field refuse input (no server field).
- (d) `crew.assign`, `readiness.sign` and `workorder.decide` follow the role; no access area exposes them.
- (e) A typed day such as "Dec 30" in early January rolls to next year (shared `parseDay`).
- (f) `pgWdNone` stays off (days recorded on Payments are not in the read).
- (g) Carson's carried questions: the pre-start amount (plan :1709 vs A15); whether "ask to move" means the General contractor's work-day proposal; who receives the readiness notice.
- (h) Old branches with model-name trailers (`claude/a37-closeout-page`, `claude/a36a-1-production-screen`) for Carson to delete.
