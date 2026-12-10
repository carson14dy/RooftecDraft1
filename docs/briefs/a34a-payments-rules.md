# Brief: A34a, the payments rules (engine only)

Project: Rooftec. Tier: L (money, roles).

## Goal
The payments engine sends amount-free payment notices, reports the reminder schedule as "not set" until its constants are signed, proves the commission answer and lock, holds the money-paper send controls until A38, and proves the payment service is absent from the client bundle.

## Why
Plan A34 (grep "**A34 · " in docs/plan/rooftec-app-plan.md). Binding dated lines: docs/changes/2026-12-10-A34a.md (read first).

## Scope
- In:
  1. Notices: add payment notice kinds to the registry in `server/notifications.ts:76` (e.g. a payment recorded, an invoice issued, a reminder draft waiting), raised where those events happen (`server/payments.ts`, `server/payment-ledger.ts`), addressed to the Owner/Admin (and to whom the plan says, if it names others), payload with display facts only (job number, installment name), never an amount. Words in `public/words/en.json` and `es.json` (follow existing notice kinds). Role test: no amount key or dollar figure in any notice payload or rendered sentence for any role (plan 4.1).
  2. Reminders: a pure domain function for the next reminder day that returns unknown ("not set") while the cadence constants are absent; expose it on the payments read for Owner/Admin. No automatic draft. Unit test.
  3. Commission: tests that the seller's answer holds only the allowed keys (installment, leadType, rate, amount, state, and the ids/flags the view needs — no profit, cost, received amount, clearing date); unknown amount reads "unknown: this job's costs are not complete" and cannot be approved; the Project manager and General contractor are refused even with a stored grant (exercise the permission store as A32's test did). Fix the code only if a test fails.
  4. Bundle: extend `tests/unit/client-bundle.test.ts` so the production client bundle holds no card field, pay button text, or payment-service host/SDK name (e.g. "squareup", "square.js", "card-number", "Pay now"); keep the check honest (it must fail if such a string is added).
  5. Send controls: absent from the payments read; add one `docs/plan/open-items.md` line (held until A38's money-paper link kind).
- Out: printing papers (A34b), screens, migrations (none needed: notice kinds are not DB-constrained), constants, golden fixtures.

## Constraints
No new dependencies. Local DB for integration tests: `TEST_DATABASE_URL=postgres://rooftec:rooftec-dev@127.0.0.1:5432/rooftec` with `--config vitest.integration.config.ts`. Report cap 15 lines.

## Acceptance checks
`npm run typecheck`; `npm test`; `npm run words:check`; `npm run secrets:check`; integration files you add or touch plus t14*, t15-money*, a15-sweeps, notifications tests.
