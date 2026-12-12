---
publish: false
type: session
project: Rooftec
date: 2026-12-12
tier: L
status: shipped
---
# 2026-12-12 A34 send controls server

**Who:** Explore, builder, reviewer (three rounds), fixer (two rounds), checker-style local runs. Advisor gates: plan and done.

**What:** The server half of A34's "Send by email" and "Send by text" on an invoice, a receipt and a credit memo. No screen yet (A34d places the controls).
- The payments read offers a send only to the Owner or an Admin, and only with consent, no stop, no opt-out, no do-not-contact, not a Spanish sale and not a settled invoice.
- A send records the hand-over with the paper's link and opens the sender's own app. Nothing is sent by the app.
- One builder of the sms: and mailto: links, and an allow-list of safe recipients. Every electronic hand-over is checked; an unsafe address is refused 409 `unsafe_recipient` before any link exists.
- Decisions from the coordinator's summary (proposer: unchecked):
  - The send key is present only when allowed (Owner/Admin, consent, no stop, opt-out or do-not-contact, not Spanish, invoice not settled).
  - The safe-address allow-list guards every electronic hand-over, and apostrophes are allowed.
  - Nothing is sent by itself.

**When:** Brief dated 2026-12-10; checks run 2026-12-12. PR 158 merged. Branch claude/a34-send-controls. Commits from the review rounds: 2eb9253 (round 1), 2bc80ca (round 2), b552027 (the address rule guards every hand-over; full database suite run on it). Change note: docs/changes/2026-12-10-A34-send.md.

**Where:** repo RooftecDraft1. Files: packages/domain/src/handoff-address.ts and packages/domain/test/handoff-address.test.ts; database tests a34a-payments-rules, a38a*, t13-public-link, t13-fx15-communications, t14*, a15-sweeps. No migration. Record: docs/tasks/A34-send.md. Brief: docs/briefs/a34-send-controls.md.

**Why:** Plan A34, the send-control line: the right address or number and the document's link, a recorded hand-over, nothing sent by itself, and no control for a customer marked do-not-contact.

**How:**
- Round 1: an unsafe mailto recipient, and no email hand-over test. Fixed in 2eb9253.
- Round 2: the apostrophe in the local part, and the agreement-wide scope of the address rule. Fixed in 2bc80ca.
- Round 3 (whole diff): pass. Nits only: the 409 wording "queue the send again" where a new delivery is needed; the allow-list refuses some rare valid characters (fails closed, so the customer gets the paper in person).
- Checks (measured, 2026-12-12): `npm run typecheck` clean. `handoff-address.test.ts` 32 passed. Database tests (`a34a-payments-rules`, `a38a*`, `t13-public-link`, `t13-fx15-communications`) 76 passed. `npm test` 258 files passed, 1 skipped; 4,776 passed, 5 skipped, 1 todo. `secrets:check` clean (2,296 files). `words:check` ok. Whole database suite (`npm run test:integration`) on b552027: 175 files, 2,407 tests passed.
- Local database PostgreSQL 16 with PostGIS 3.4; CI runs PostgreSQL 18.
- Exit line: the send-control test passed for the server half. The screen half is A34d.
- Verify again: `npx vitest run packages/domain/test/handoff-address.test.ts` and `npm run test:integration`.
- Effort, wall clock, provider wait, user wait, cost: not measured.

## Decisions for Carson's yes
- Send key shown only when allowed (Owner/Admin, consent, no stop/opt-out/do-not-contact, not Spanish, invoice not settled). Proposer: (unchecked).
- Safe-address allow-list guards every electronic hand-over, apostrophes allowed. Proposer: (unchecked).
- Nothing is sent by itself; the app hands over and the sender's own app sends. Proposer: (unchecked).

## Next
- Open for Carson: the 8 a.m. to 9 p.m. texting hours (D11) have no signed constant, so Send by text checks no hour. Line is in docs/plan/open-items.md.
- Internationalised (non-ASCII) email domains are refused until a later task converts them.
- A34d places the controls on the screen.
- Vault unreachable: no [[links]] added. Link to the A34c and A34d1 notes when filed.
