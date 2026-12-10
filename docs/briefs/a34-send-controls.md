# Brief: A34, the money-paper send controls (server)

Project: Rooftec. Tier: L (money papers, contact rules, roles).

## Goal
The payments read offers "Send by email" and "Send by text" for an invoice, a receipt and a credit memo only when the send may be used, and a send records the hand-over with the paper's link and the right address or number, sending nothing by itself.

## Why
Plan A34 (grep "**A34 · " in docs/plan/rooftec-app-plan.md). Binding dated lines: docs/changes/2026-12-10-A34-send.md. A34a held the controls (`docs/changes/2026-12-10-A34a.md`); A38a built the link kinds (`docs/changes/2026-12-10-A38a.md`, migrations 111/112).

## Scope
- In:
  1. `server/payments.ts` read (`GET /projects/:id/payments`, ~:275): per payment document, a `send` entry `{ email?: {...}, text?: {...} }` present only under the dated line's conditions (reuse the existing contact-rule and consent checks of the agreement send in `server/deliveries.ts`; reuse A33a's Spanish hold; reuse A38a's settled-invoice rule). No amount added anywhere new.
  2. The send itself goes through the existing `POST /deliveries` path (money purposes and channels A38a allowed): confirm it creates the `documents` link and records the hand-over; add only what is missing.
  3. Move the mailto/sms builder from `app/components/agreement/DeliveriesLog.tsx:~105` into a shared module (e.g. `packages/domain/src/handoff-address.ts` if pure, or `app/lib/`), and point DeliveriesLog at it; unit test it.
  4. Tests: flip A34a's "no send key" assertion in `tests/integration/a34a-payments-rules.test.ts` into presence/absence tests per condition (Owner/Admin vs others; consent, stop, opt-out, do-not-contact; Spanish sale; settled invoice); a send records the hand-over with a link and sends nothing.
  5. `docs/plan/open-items.md`: reword A34a's send-control line (built here; the screen places them) and keep the D11 hours line, noting "Send by text" checks no hour meanwhile.
- Out: the screen, wording changes, migrations (A38a's are enough; if one is truly needed, use 113 and say why), constants.

## Constraints
No new dependencies. No real job, house or studio values in any commit. Local DB: `TEST_DATABASE_URL=postgres://rooftec:rooftec-dev@127.0.0.1:5432/rooftec` (`pg_ctlcluster 16 main start` if down); `--config vitest.integration.config.ts`. Report cap 15 lines.

## Acceptance checks
`npm run typecheck`; `npm test`; `npm run words:check`; `npm run secrets:check`; integration: a34a, a38a, t14*, t13-public-link, a15-sweeps.
