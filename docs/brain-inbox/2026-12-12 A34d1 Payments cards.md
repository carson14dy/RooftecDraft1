---
publish: false
type: session
project: Rooftec
date: 2026-12-12
tier: L
status: shipped
---
# 2026-12-12 A34d1 Payments cards

**Who:** Explore, builder, reviewer (three rounds), fixer (two rounds), checker-style local runs. Advisor gates: plan (2026-12-12) and done.

**What:** The cards A34c left held, on live data at `/projects/:id/payments-next`. Not "screen done": A34d2 switches the route and retires the old screen.
- Ledger row follow-ups: settle, fail, release, refund, reverse.
- The Refund card; lien work days (add and correct); the read-only Commission card.
- Payment reminders as draft hand-overs.
- Send by email and Send by text on an invoice, a receipt and a credit memo, with the send controls placed.
- Decisions from the summary (proposer: plan gate for the first; others unchecked):
  - Build only what a server route backs. Claim details, the lien proposed day and reminder skip stay held and hidden.
  - Key-only re-pins (pixels unchanged) for the profit line.
  - Per-channel send keys.
  - Reverse takes a reason.
  - Repeat sends are decided by the deliveries read.
- Found by tests (from the summary; not in the record): a dollar-sign bug in the commission card.

**When:** Brief dated 2026-12-12; PR 162 merged. Branch claude/a34d-payments-cards. Migration: none. Record: docs/tasks/A34d1.md. Brief: docs/briefs/a34d1-payments-cards.md.

**Where:** repo RooftecDraft1. Page and components under app/ for Project-Payments; unit tests a34c-payments-*, a34d-payments-*, client-bundle; tests/e2e/a34c-payments.spec.ts; the design file Project-Payments.dc.html (key-only re-pin 0988a0b1a163156c to 95b6e4cace79d45a, pixels unchanged).

**Why:** Plan A34, the remaining Payments cards, so the old screen can be retired in A34d2.

**How:**
- Review round 1: two should-fix, fixed. Round 2: the Owner commission card's fixed "profit unknown" text, work-day kinds, reminders counted per recipient; fixed. Round 3 (whole PR): no role leak; four should-fix in the send controls' retries (suppressed rows called handed, a second recipient skipped, the key kept after a refusal, unclicked links cleared). Fixed. A partial send keeps its key, so no one is handed the paper twice.
- Re-check of the done-gate fixes and the re-pin: one should-fix (the profit line's key), fixed.
- Checks (measured, 2026-12-12): typecheck clean. Page unit tests 141 passed after round 3. `npm test` 272 files passed, 1 skipped; 5,129 tests passed after the done-gate fixes and main merged. e2e `tests/e2e/a34c-payments.spec.ts` 8 passed on local PostgreSQL 16 with PostGIS 3.4. `npm run build` pass. `port:check` 131 files match. `words:check` 5,935 keys in both languages. `secrets:check` clean.
- Exit lines: send-control test passed on the page (unit and e2e) and on the server (PR 158). Client-bundle test on the payment-service-off state passed. "Screen done": not met (A34d2). Payments tab against a Spanish picture: not run.
- Verify again: `npm test` and `npx playwright test tests/e2e/a34c-payments.spec.ts`.
- Effort, wall clock, provider wait, user wait, cost: not measured.

## Decisions for Carson's yes
- Build only what a server route backs; hold claim details, the lien proposed day and reminder skip hidden. Proposer: plan gate (advisor).
- Key-only re-pins for the profit line (pixels unchanged). Proposer: (unchecked).
- Per-channel send keys; Reverse takes a reason; repeat sends decided by the deliveries read. Proposer: (unchecked).

## Next
- Open for Carson: claim details need a table (insurer, claim number, deductible, payer, date of loss, adjuster) and a yes on the fields; held hidden.
- The reminder cadence (7, 21, 45 days, three at most) is unsigned; the next day reads "not set"; reminder skip and reminder text have no route.
- The Commission card's "Open Costs" link goes to Materials until a Costs address exists.
- The Waiting card's Resume: no action key in the first build. Built later, page-owned, in A34d2.
- Approve on the Owner's Commission card is never enabled on this page; where the Owner approves commission was not checked.
- Vault unreachable: no [[links]] added. Link to the A34c and A34d2 notes when filed.
