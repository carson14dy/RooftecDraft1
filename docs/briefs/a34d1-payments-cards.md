# Brief: A34d1, the payments screen, second part (the remaining cards)

Project: Rooftec. Tier: L (money screen, roles, commission).

## Goal
The cards A34c left in their first-use or hidden state work on live data at `/projects/:id/payments-next`: the ledger row follow-ups (settle, fail, release, refund, reverse), the Refund card, the Commission card, the lien card's controls (work days and the proposed day), the payment reminders (PG-69: draft hand-overs for the Owner or an Admin), the claim details, and "Send by email" / "Send by text" on an invoice, a receipt and a credit memo. Every value from a server read, no sample data, tested per role.

## Why
Plan A34 (grep "**A34 · " in docs/plan/rooftec-app-plan.md, lines ~1686-1698: Questions 49 and 57, the Commission card W51-W55, the sixth round's role rules). Binding dated lines: docs/changes/2026-12-10-A34-screen.md (the A34c/A34d split and its "Left for A34d" line) and the A34d1 lines below it. Pattern: A34c itself (`app/pages/project/payments/`, `docs/briefs/a34c-payments-screen.md`).

## Scope
The plan gate (2026-12-12, dated lines in the change note) narrows this: claim details, the lien proposed day and reminder skip stay hidden (no route); the Commission card is read-only; restock opens the design's notice only; build in five tickets in the order the change note gives.

- In:
  1. `bag.ts`: set the A34d keys now held off (`pgFx`, `pgFollowSave`, `pgRefundSave`, `pgRf`, `pgCom*`, `pgComAlone`, `pgClaim*`, the lien card's work-day and proposed-day keys, `pgRm`, `pgRemHand`, `pgRemSkip`, `pgRemLabel`, each document row's `send`, `sendMail`, `sendText`, `email`, `text`) from the reads. The pay link (`pgPl`, `pgLinkSend`, `pgCanPay`) stays off (A38b).
  2. `save.ts`: the follow-ups through `POST /agreements/:id/payments` with the related-event body the old screen uses (`relatedPaymentBody`, `app/components/payments/EventsCard.tsx:67`); work days through `POST /agreements/:id/work-days` (`LienCard.tsx:36,68`); a reminder as a `payment_reminder` draft on `POST /deliveries`; a send as the existing delivery path (A34 send controls: it builds the mailto or sms link from the server's answer, opens the sender's own app, records the hand-over, sends nothing by itself). Every write carries an idempotency key; a lost reply says what it does not know (A34c's sentences).
  3. `data.ts`: the commission read `GET /projects/:id/commission` only for the roles that may read it (the seller on an own job, the Owner and an Admin; `commission.read`), never for others.
  4. The Commission card: one line per cleared payment, with reversing lines and the closeout adjustment; the seller's view holds the installment, lead type and rate, amount and state, and no profit figure, cost, received amount or clearing date; while the job's costs are not complete each amount reads "unknown: this job's costs are not complete" and cannot be approved.
  5. Send controls: present only where the payments read's `send` entry is present (the server decides consent, stops, opt-outs, do-not-contact, the Spanish hold and a settled invoice); absent otherwise.
  6. Tests: bag per role and state (commission seller vs Owner vs Project manager vs General contractor; costs incomplete; send present and absent; follow-ups only for the Owner or an Admin); save bodies; e2e on the test address for a follow-up, a work day, a reminder draft, and a send hand-over (opens nothing in the test, records the hand-over, no `sent` row); words in both files.
- Out: the route switch and retiring `project-payments.tsx` and the payments components (A34d2); `ProjectTabs.tsx` (A33d); server changes beyond a missing read field (say why if any); migrations; the pay link (A38b).

## Depends on
A34c (PR 153, follow-up PR 155) and the A34 send controls (branch `claude/a34-send-controls`). This branch starts from PR 155's head; it merges main once those land.

## Constraints
No new dependencies. Synthetic data only. Local database: PostgreSQL 16 + PostGIS 3.4 at `postgres://rooftec:rooftec-dev@127.0.0.1:5432/rooftec`; e2e needs `DATABASE_URL`, `BETTER_AUTH_URL=http://127.0.0.1:3100`, `BETTER_AUTH_SECRET` and `ROOFTEC_DB_LOGIN_SECRET`. Run heavy checks one at a time (memory). Report cap 15 lines.

## Acceptance checks
`npm run typecheck`; `npm test`; `npm run words:check`; `npm run port:check`; `npm run secrets:check`; `npx vitest run tests/unit/a34c-payments-*.test.ts tests/unit/a34d*.test.ts tests/unit/client-bundle.test.ts`; `tests/e2e/a34c-payments.spec.ts` and the new e2e; `npm run build`.
