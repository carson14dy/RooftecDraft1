# Brief: A26, Dashboard: Approvals and Paperwork dates; the clock banner; the Owner lands on the Dashboard

Project: Rooftec
Tier guess: L (legal clocks, approval roles, totals routes)
Skill stack (DYT Brain, Skill stacks): Feature build, screen port

## Goal
- **The Dashboard's Approvals card** shows, for the person looking:
  - quote versions waiting for approval (Owner, Admin, Project manager);
  - change orders waiting (Owner, Admin only);
  - work orders and readiness sign-offs waiting;
  - and, for a preparer, their own drafts and the items returned to them.
- **The Paperwork dates card** shows across jobs, soonest first: the SD and FTC cancellation windows, refund due dates, quote valid-until dates and lien deadlines. Every date equals the domain clock functions.
- **The clock banner** names the nearest running legal clock, re-pinned so no design text shows live.
- **The Owner, Admin, Project manager and General contractor land on `/`** (the Dashboard) instead of `/pipeline`.

## Why
This is the last Dashboard task before "screen done", which needs A41 and A44b for the two waiting cards. It also retires the old `/pipeline` landing.

## Scope
- In:
  - **`server/approvals.ts`:** `GET /api/home/approvals`, from the existing sources.
    - Quotes waiting: `estimate_version` drafts on root versions, approved via `server/quotes.ts:974`, `estimate.approve`.
    - Change orders: `amends_id is not null`, `server/change-orders.ts`; the Owner and Admin only (`changeorder.approve`).
    - Work orders: `server/work-orders.ts`, `workorder.decide`.
    - Readiness: `server/readiness.ts`.
    - Returned versions (`quotes.ts:1057`) go back to their preparer.
    - Each group appears only for a role that may act on it. Job scope and A15 amounts apply. Nothing is summed.
  - **`server/paperwork-dates.ts`:** `GET /api/home/paperwork`, reusing:
    - `server/clocks.ts` (`computeAgreementClocks` :89, `computeRefundClock` :177);
    - `packages/domain/src/clocks.ts`;
    - `packages/domain/src/lien.ts:111` (`lienDeadline`) or `server/lien.ts`;
    - `estimate_version.valid_until`.
    - Unknown dates stay unknown (CLK-10 unset → unknown).
    - It is tested against `fixtures/golden/s31-holiday-clocks.json` and `docs/spec/acceptance-pack.md:163`.
  - **Totals routes:** check A16a's rule for `/reports` and `/dashboard` (`server/visibility.ts:62`, `totals(handler)`, swept by `tests/integration/a16a-visibility.test.ts`). The new routes hold no money, so they sit under `/home` like A25a's. Record which totals routes exist and are wrapped.
  - **Approval notices:** the kinds `quote_waiting_approval` and `change_order_waiting` exist (`server/notifications.ts:79,87`). Check they are posted when an item starts waiting and cleared when decided; add whatever is missing.
  - **Page** (`app/pages/dashboard/`): fill `pgAp` (title, sub, groups) and `pgDates` (empty, rows) from the generated `Artboard-brj7.tsx:751-757, 818-832`, plus the clock banner (`pgClockBanner`, :153-164).
  - **Clock banner re-pin** (A25a's conditions, and A25b's child-selector precedent `.sv-agnow > span`):
    - The literal runs " Mon 2:10 pm · " and " Tue 11:59 pm" (`design/canvas/v1/Artboard-brj7.dc.html:1329`) become whole-text-node holes.
    - Only if `.sv-leg span` can become a child selector with 0 pixel change across all 50 Dashboard cases.
    - Otherwise the banner stays off and remains an open item.
  - **Landing:** `app/paper/landing.ts:6` sends the Owner, Admin, Project manager and General contractor to `/`. Sales stay on `/map` and Crew on `/crew`. `app/paper/SignInPage.tsx:38` follows. The end-to-end specs that expect `/pipeline` after sign-in are re-pointed: t6-property :38, t9-export :37, a25a :77, a25b :118/191/234, design-cream-review-R1 :227, R2 :248, the a27a and a27b specs, and design-cream-review-R3 F1.
  - **Tests:**
    - `tests/integration/a26-dashboard.test.ts`: approvals per role, returned to the preparer, change orders for the Owner and Admin only, paperwork dates equal the domain results on the s31 case, another company never appears.
    - The A15 and A16a sweeps.
    - Bag unit tests and parity.
    - An end-to-end test as the Owner.
- Out:
  - The Team Hub card (A44b) and the leads map card (A41).
  - Reports.
  - Any change to clock rules or constants.

## Context pointers
- Plan: "A26 ·" in `docs/plan/rooftec-app-plan.md`.
- Pattern: A25a and A25b.
  - `app/pages/dashboard/{bag.ts,cards.ts,schedule.ts,productivity.ts,Dashboard.tsx}` and `server/dashboard-cards.ts`.
  - The records `docs/tasks/A25a.md`, `A25b.md` and change notes.
- Legacy shapes: `app/ui/legacy/Artboard-brj7.logic.ts` :266 (`pgAp`), :282 (paperwork dates), :316 (`pgClockBanner`).
- Permissions: `docs/spec/permissions.md` (approvals, :61-62); `server/authorize.ts` (`estimate.approve`, `changeorder.approve`, `workorder.decide`).

## Constraints
- **Clocks** come only from the domain functions and `docs/spec/constants.md`. A legal date is never shown when unknown; it shows "unknown" with its reason.
- **Unknown is not zero.** No summed money; per-job amounts follow A15.
- **No new dependencies.** A migration only if unavoidable, numbered within this lane's block 064–069.
- **Docs:** `docs/changes/2026-12-10-a26-dashboard.md` and `docs/tasks/A26.md`.

## Acceptance checks
- [ ] typecheck, `npm test`, words, port:check, port:verify-canvas, secrets, constants, licences, and build + `draft:check:prod` exit 0.
- [ ] `tests/integration/a26-dashboard.test.ts`, the domain clock tests on s31, and the A15 and A16a sweeps pass.
- [ ] Signed in as the Owner, sign-in lands on `/`. The Approvals and Paperwork cards show the seeded items and dates, with no design sample text (end-to-end).
- [ ] The pixel gate and canvas checks are green on the same head. The full database and end-to-end suites pass in CI.

## Open questions
- None blocking. Readings to record: which work-order and readiness states count as "waiting"; the General contractor's landing page.
