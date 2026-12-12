---
publish: false
type: session
project: Rooftec
date: 2026-12-12
tier: L
status: parked
---
# 2026-12-12 A34d2 Payments route switch

**Who:** Explore, builder, reviewer (three rounds), fixer (rounds 1 and 3 plus the done-gate fixes), checker-style local runs. Advisor gates: plan and done.

**What:** `projects/:id/payments` now serves the new page (the former project-payments-next module, renamed over the old screen). The old screen's components are deleted: DocumentsCard, LienCard, MoneyStates, RefundCard, ScheduleCard, WaitingCard. EventsCard and PaymentsEntry stay for the rows they still back.
- Resume ("Try the waiting entries again") is page-owned.
- The follow-ups of a handed electronic hand-over are page-owned (Mark sent now, It was sent earlier, Mark failed, Revoke the link), Owner/Admin only.
- A queued electronic hand-over, whose Send buttons are gone, gets a page-owned "Hand off" (Owner/Admin). It re-checks on the server and shows the link once or the reason it was stopped.
- "Hand over in person" is hidden on a cancelled agreement by the key-only re-pin `pgHo.on`.
- Decisions from the summary (proposer: unchecked):
  - Resume and money-delivery follow-ups rebuilt page-owned.
  - Hand off for queued electronic rows.
  - Gaps without a design key recorded as open items, not built.
  - A34 is not "screen done": legacy logic and open items remain.

**When:** Brief dated 2026-12-12. PR 169, draft, in review. Branch claude/a34d2-payments-switch. Commits from `git log --oneline -5`: 10a31b7 (done-gate fixes), b3b0353 (task record with post-merge checks), a0bc4ba (main merged), a6ef437 (round 3 fixes).

**Where:** repo RooftecDraft1. app/routes.ts, app/routes/project-payments.tsx, app/components/payments/; tests tests/unit/a34d2-repointed.test.ts, tests/unit/a34d2-followups.test.ts, tests/unit/a34d2-payments-gaps.test.ts, and the test files named in the record. Deleted unit files: t14-payments-documents, t14-payments-schedule, t14-payments-states, t14-payments-waiting-lien, t14-review-f20-f22, t14-review-f21-f23 (and t14-payments.spec, t14-review-f31.spec, design-cream-payments.spec in e2e). Record: docs/tasks/A34d2.md, which holds the test mapping (each old test: RE-POINTED, RETIRED, KEEP, or GAP).

**Why:** Plan A34: switch the Payments route to the new page and retire the old screen.

**How:**
- Test mapping written before the route switch and kept in the record. After ticket 2b, no test imports the old page or the retired components. GAP tests that stay: t14-payments-events (imports EventsCard) and client-bundle (string checks, changed to the new module).
- Checks after round 3 (measured, 2026-12-12): typecheck clean; `npm test` 272 files passed, 1 skipped, 5,117 tests passed; page unit files 13 files, 219 passed; e2e a34c-payments 13 passed; whole e2e before round-1 fixes: 212 passed, 1 skipped, 1 failed (design-cream-shell:161, caused by the route move; fixed, rerun 7 passed); `words:check` 5,993 keys; `port:check`, `secrets:check`, `licenses:check`, build pass.
- After main was merged (a0bc4ba): `npm test` 281 files passed, 1 skipped, 5,272 passed; `words:check` 6,181 keys; `port:check` 131 files; build pass; whole e2e (`npx playwright test`, local PostgreSQL 16 + PostGIS 3.4) 230 passed, 1 skipped, 0 failed.
- Exit lines: plan A34 "re-pointed t14 behaviour" passed per the mapping. FX09 and the t14 named cases unchanged. "Screen done": not met.
- Verify again: `npm test`, then `npx playwright test`.
- Effort, wall clock, provider wait, user wait, cost: not measured.

## Decisions for Carson's yes
- Resume and money-delivery follow-ups rebuilt page-owned. Proposer: (unchecked).
- Hand off offered for queued electronic rows. Proposer: (unchecked).
- Gaps without a design key recorded as open items. Proposer: (unchecked).

## Next
- Open items (design keys needed; the page invents no markup):
  - Payer contact on the Record-payment sheet (sends `payerContactId: null`).
  - Refund reference (sends `reference: null`).
  - Refund-card tender: optional, as the old form and server have it.
  - Links to the quote and measurements on the pre-agreement card.
  - A link on a ledger row to its receipt.
  - The "Manual ledger: no card or bank provider ($0)" note.
  - Design keys for the page-owned controls (Resume, Mark sent now, Mark failed, Revoke, Hand off).
- PR 169 is in review and draft. Its done gate is the coordinator's call.
- Vault unreachable: no [[links]] added. Link to the A34d1 and A34c notes when filed.
