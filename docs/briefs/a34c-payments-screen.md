# Brief: A34c, the payments screen, first part

Project: Rooftec. Tier: L (money screen, roles).

## Goal
`app/pages/project/payments/` renders the generated Payments page on live data for the schedule, ledger, payment and receipt, invoices and credit memos, documents, hand-over and the role states, with every value from the server read and no sample data, tested per role. Not routed yet (A34d switches the route).

## Why
Plan A34 (grep "**A34 · " in docs/plan/rooftec-app-plan.md; "screen done" at plan ~1124). Binding dated lines: docs/changes/2026-12-10-A34-screen.md (read first). Pattern to copy: A31a quote screen (`app/pages/project/quote/`, `docs/briefs/a31a-quote-screen.md`, `docs/tasks/A31a-screen.md`) and A35a materials (`app/pages/project/materials/`, `docs/briefs/a35a-materials-screen.md`, `docs/tasks/A35a.md`).

## Scope
- In:
  1. `app/pages/project/payments/`: `Payments.tsx` mounting `Page, PageAfter` from `app/ui/generated/_pages/Project-Payments.tsx`; `bag.ts` (pure: every `v.*` value the generated page reads for this part's cards, from the payments read `GET /projects/:id/payments` (`server/payments.ts:~275`) and the role); `data.ts`, `words.ts`, `repin-keys.ts` as the pattern does; actions for record a payment, invoice, credit memo, schedule save, hand-over, using the existing routes. The cards of A34d (refund/follow-up, commission, lien, waiting, send controls) show the design's first-use or hidden state, never sample data.
  2. Role states: General contractor's line ("Payments are Owner only.", `pgGc`), Sales' schedule (`pgSalesSch`), no access (`pg-deny`), first-use (`pgFirst`). A non-owner gets the word and no ledger; Sales the schedule and contract amount on own job; Project manager schedule amounts on every job; General contractor no amount (A34a's role lines).
  3. `pgCanPay` stays false (payment service off); no card field or pay button renders.
  4. A test route (e.g. under the sample build or `/__test/payments/:id`, following how A35a/A31a gated or how the visual tests mount pages) so the pixel gate and canvas checks can judge the page; A34d removes it. If a cleaner pattern exists in the repo, use it and say so.
  5. Unknown never shows as $0.00; the bag imports no sample data (client-bundle sentinel test stays green); fixtures synthetic.
  6. Tests: unit tests for `bag.ts` per role and state; e2e or component tests following A31a/A35a; words in both files (`npm run words:check`); keep every old t14 test (the old route still serves them).
- Out: A34d's cards, the route switch, retiring old files, server changes (the send-controls PR is separate), migrations.

## Constraints
No new dependencies. No real customer data. Rebuild, then run `npm run visual` and `npm run canvas-gate -- --grep Project-Payments` locally if the pinned image is not available (CI judges); record results. Report cap 15 lines.

## Acceptance checks
`npm run typecheck`; `npm test`; `npm run words:check`; `npm run port:check`; `npm run secrets:check`; the new unit/e2e tests; `npm run build`.
