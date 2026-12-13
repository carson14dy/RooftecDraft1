# Brief: A33d2, the agreement route switch and the old screen's retirement

Project: Rooftec
Tier guess: L (a live agreement route, tests of the cancellation and signing rules)
Skill stack (DYT Brain, Skill stacks): Feature build

## Goal
`projects/:id/agreement` serves the new page (`app/pages/project/agreement/`), the test address `projects/:id/agreement-next` is removed, and the old screen (`app/routes/project-agreement.tsx`, the agreement components except `view.ts`, `app/components/ProjectTabs.tsx` and `PaymentsEntry.tsx`'s `PaymentsLine`) is retired, with no agreement action lost and every rule the old screen's tests held still tested against the new page. After this, A51 finds `/projects/:id/agreement` replaced.

## Why
Plan A33 (grep "**A33 · " in docs/plan/rooftec-app-plan.md): "Retires `project-agreement.tsx` and the agreement components"; tests "re-pointed `t13` behaviour", "the practice signing page is not reachable from any screen". Plan A34 retires `ProjectTabs.tsx`, held until A33d (docs/changes/2026-12-10-A34-screen.md lines 9, 76, 88; docs/briefs/a34d2-payments-switch.md). docs/plan/a51-inventory.md row `/projects/:id/agreement` lists every link and test on the address. Pattern: A34d2 (docs/briefs/a34d2-payments-switch.md, docs/tasks/A34d2.md, its mapping table).

## Scope
- In:
  1. Parity table first (in the task record): one row per old action to its new control: prepare and preview, signatures, acknowledgment, e-records consent, oral notice, execute, void, attach a signed copy (returns), company identity PATCH, release-hold (computed and override), cancellation, send (`POST /api/deliveries`), approve, hand-off, outcome, executed copies, link revoke. An old action with no new control is settled before the switch (port it, or a dated line saying why not) and never silently dropped.
  2. `app/routes.ts`: `projects/:id/agreement` to the new page's route module (rename `app/routes/project-agreement-next.tsx` to `app/routes/project-agreement.tsx`, office layout); the `agreement-next` route removed and every reference to it (tests, allow-lists in `tests/unit/port-isolation.test.ts`, `tests/e2e/addresses.ts`).
  3. Retire `app/components/agreement/{AgreementPanel,CancellationForm,ClockPanel,DeliveriesLog,ExecutePanel,HoldActions,IdentityForm,PrepareForm,SendForm,SignersPanel}.tsx`, `app/components/ProjectTabs.tsx`, and `PaymentsLine` (`app/components/payments/PaymentsEntry.tsx`; retire the file if nothing else uses it, and `canReadPayments` if only the old screen used it). Keep `app/components/agreement/view.ts` (the Quote page imports it) and its test.
  4. Links: add `Project-Agreement` to `REPLACED` in `app/shell/links.ts` and remove its `OLD_JOB_TAB` entry (`links.ts:97`), and the `SAME_ADDRESS` line in `tests/unit/nav-guard.test.ts` if any (A51 step 1 did the same for Payments); update docs/plan/a51-inventory.md's agreement rows to "replaced by A33d2".
  5. Tests: every unit test that imports a retired file (`agreement-view` stays; `t13-review-clock-screens.test.ts` (walks the agreement dir), `t13-review-f39.test.ts`, `t14-payments-deliveries-log.test.ts`, `t14-payments-entry.test.ts` (source-checks the route), `t14-review-f10.test.ts`, `words-screens.test.ts` (imports ProjectTabs), `client-bundle.test.ts` forbid/allow lists) is re-pointed to the new page (bag, save, executed, e2e) or retired with a one-line mapping in the task record naming the new test that holds the same rule. The e2e specs on the old route (`t13-agreement.spec.ts`, `t13-review-agreement.spec.ts`, `design-cream-4.spec.ts:343,349`, `design-cream-7.spec.ts:186`, `design-cream-review-R1.spec.ts:113`, `design-cream-shell.spec.ts:169`, and any other the a51 inventory lists) are re-pointed or retired the same way; `a33c-agreement.spec.ts` and `a33d-agreement.spec.ts` move to `/agreement`. `s31-holiday-clocks`, FX15 and the unit tests of domain rules stay unchanged.
  6. The pixel gate and canvas gate entries (`tests/visual/cases-a7b.ts:19`, `tests/e2e/canvas-gate/pages.ts:50`) keep working on `/projects/P-1039/agreement` (the sample build): check how A34d2 handled the same for payments.
- Out: server changes, migrations, new cards, the open items A33c and A33d1 list.

## Context pointers
- The new page: `app/pages/project/agreement/`, records docs/tasks/A33c.md, docs/tasks/A33d.md, docs/changes/2026-12-13-A33c.md, docs/changes/2026-12-13-A33d1.md.
- The coordinator's recon of the old screen: `recon-a33-old.md` in the session scratchpad.

## Constraints
- Release freeze (W2/R7): if a pilot job is between Agreement and Closeout when this lands, it waits for Carson's approval. The lane cannot see pilot state; this is the coordinator's merge condition and is stated in the PR body.
- No new dependencies. Synthetic data only. Report cap 15 lines.

## Acceptance checks
- [ ] `npm run typecheck`, `npm test`, `npm run words:check`, `npm run port:check`, `npm run secrets:check`, `npm run licenses:check`, `npm run build` exit 0
- [ ] Every re-pointed e2e spec passes locally (or CI end-to-end green)
- [ ] `grep -rn "components/agreement/\(AgreementPanel\|CancellationForm\|ClockPanel\|DeliveriesLog\|ExecutePanel\|HoldActions\|IdentityForm\|PrepareForm\|SendForm\|SignersPanel\)\|ProjectTabs\|agreement-next" app server tests` finds nothing
- [ ] The task record has the parity table and one mapping row per retired test file
- [ ] `tests/unit/nav-guard.test.ts` passes with `Project-Agreement` in `REPLACED`

## Open questions
- Any old action the parity table finds without a new control.
