# Brief: A34d2, the Payments route switch and the old screen's retirement

Project: Rooftec. Tier: L (a live money route, tests of money rules).

## Goal
`projects/:id/payments` serves the new page (`app/pages/project/payments/`), the test address `projects/:id/payments-next` is removed, and the old screen (`app/routes/project-payments.tsx` and the payments components) is retired, with no money action lost and every rule the old screen's tests held still tested against the new page. After this, `Project-Payments` meets "screen done" (plan A34 "Done when"), except what the dated lines name.

## Why
Plan A34 (grep "**A34 · " in docs/plan/rooftec-app-plan.md, lines ~1686-1698: "Retires `project-payments.tsx`, the payments components and `ProjectTabs.tsx`"; Tests: "FX09, `t14-named-cases` unchanged; re-pointed `t14` behaviour"). Binding dated lines: docs/changes/2026-12-10-A34-screen.md (A34d split; A34d1 lines; "Resume … must be settled before the switch"). Depends on A34d1 (PR 162).

## Scope
- In:
  1. Resume on a waiting entry (old `WaitingCard.tsx`, `POST /inbound-events/:id/apply`, payment.manage): the one money action the new page lacks. Settled at the plan gate (see the dated line) before the switch.
  2. `app/routes.ts`: `projects/:id/payments` → the new page's route module (today `app/routes/project-payments-next.tsx`, renamed or replaced); the `payments-next` route removed; the office layout as the other new pages.
  3. Retire `app/routes/project-payments.tsx`, `DocumentsCard.tsx`, `EventsCard.tsx`, `LienCard.tsx`, `MoneyStates.tsx`, `RefundCard.tsx`, `ScheduleCard.tsx`, `WaitingCard.tsx`. Keep `payments-view.ts` (the new page imports it) and `PaymentsEntry.tsx`'s `PaymentsLine` (the agreement route imports it until A33d); `ProjectTabs.tsx` stays until A33d (dated line).
  4. Tests: every unit test that imports a retired file (`tests/unit/t14-payments-*.test.ts`, `t14-review-f10`, `f20-f22`, `f21-f23`, `f4-f17`, and the allow-lists in `client-bundle.test.ts`) is re-pointed to the new page (bag, save or e2e) or retired with a one-line mapping in the task record naming the new test that holds the same rule; pure-domain and `payments-view.ts` assertions stay. The e2e specs on the old route (`t14-payments.spec.ts`, `t14-review-f31.spec.ts`, `design-cream-payments.spec.ts`, and the payments parts of `design-cream-*`, `a49-settings`) are re-pointed or retired the same way; `a34c-payments.spec.ts` moves to `/payments`. `t14-named-cases` and FX09 fixtures stay unchanged.
  5. The canvas gate's page list (`tests/e2e/canvas-gate/pages.ts`) and any link to the old screen keep working.
- Out: server changes, migrations, `ProjectTabs.tsx` (A33d), the pay link (A38b), the open items A34d1 lists.

## Constraints
Release freeze (W2/R7): if a pilot job is between Agreement and Closeout when this lands, it waits for Carson's approval. No new dependencies. Synthetic data only. Local database as in A34d1's brief. Report cap 15 lines.

## Acceptance checks
`npm run typecheck`; `npm test`; `npm run words:check`; `npm run port:check`; `npm run secrets:check`; `npm run licenses:check`; `npm run build`; every re-pointed e2e spec; a grep showing no import of a retired file; the task record's mapping table, one row per retired test file.
