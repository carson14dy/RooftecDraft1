# Brief: A33d1, the agreement screen, clock cards and delivery log

Project: Rooftec
Tier guess: L (cancellation clocks, the order hold and its override, refunds, roles)
Skill stack (DYT Brain, Skill stacks): Feature build

## Goal
The new agreement page (`app/pages/project/agreement/`, on the test address `projects/:id/agreement-next`) draws the executed job's cards on live data: Order hold with the Owner override, Cancellation windows with Hold facts, Customer's cancellation (record, refund line, storm target), the released-hold signers, and the Sending and delivery log with its controls. After this the new page holds every action of the old screen; A33d2 switches the route.

## Why
Plan A33 (grep "**A33 · " in docs/plan/rooftec-app-plan.md): tests "the override is offered only after both windows end", "`s31-holiday-clocks`, FX15 unchanged", "Jaran reads the tab without the contract amount and has no action on it"; dated lines on question 53 (override after both windows), C2 (refund on the tenth business day, provisional; storm target "not set" until its constant is signed), the unreadable postmark honoured. Card ownership: docs/changes/2026-12-13-A33c.md (first dated line). Pattern: A33c2 on this same page (docs/briefs/a33c2-agreement-screen.md, docs/tasks/A33c.md) and A34d1 (docs/briefs/a34d1-payments-cards.md).

## Scope
- In:
  1. The executed job's regions of `app/ui/generated/_pages/Project-Agreement.tsx` (keys and lines: the coordinator's recon maps `recon-a33-design.md`, `recon-a33-states.md`, `recon-a33-old.md` in the session scratchpad; state mapping from `app/ui/legacy/Project-Agreement.logic.ts` `pgHold()` l.90-94, `pg41()` l.190): `pgOn`/`pgX*` Order hold and Cancellation windows (lanes, `pgNowFrac`, `pgDays`, CLK chips, Hold facts), `pgOvr*` and PG-56 (`POST /api/agreements/:id/release-hold`, override only when the server says both windows ended, `server/agreements.ts:1585-1602`), `pgCan*`/`pg41Can*` and PG-57 (`POST /api/agreements/:id/cancellation`, `server/agreements.ts:1627`, with sent/arrived/how/note/file and the unreadable postmark), the refund line labelled provisional and the storm target "not set" as the read gives them, `pgMoveLost` only if a route exists (else hidden and listed), `pgRelMain`, and the delivery log `pgDel*`, `pgSendOn` (`POST /api/deliveries`), approve/hand-off/outcome (`/api/deliveries/:id/*`), executed copies (`/api/agreements/:id/executed-copies`), link revoke (`/api/links/:id/revoke`) as the old `DeliveriesLog.tsx` and `SendForm.tsx` do; the deliveries read is `GET /api/projects/:id/deliveries` (`server/deliveries.ts:831`).
  2. Fixed job sentences: the regions this part turns on hold design sample facts (`Project-Agreement.tsx` ~l.404 "Oral notice recorded; acknowledgments 2 of 2", l.581-612 the P-1039 execution text and "quote v3" inside `pgOn`'s `pgAll` card, l.1072-1081 "No cancellation recorded. Both cancellation windows have ended.", the PG-55 "2 of 2" line). Re-pin each as a hole filled live (the A33c2 method: `design/canvas/v1/Project-Agreement.dc.html`, `repin-keys.ts`, `SHA256SUMS`, the goldens manifest, `npm run port`; design logic returns the old text, sample render unchanged), or keep its region off when the sentence is not true for the job. Never show a sentence false for the live job.
  3. Old-screen rules kept: a notice with a blank date is never handed over (D07; find where the old screen or server enforces it; if nowhere, the page offers no hand-over of a notice with blank dates and the gap is listed); the practice signing page is linked from nowhere; the General contractor reads the clocks and hold with no amount and no action; Sales see the hold and clock lines as the design's Sales states draw them.
  4. Tests: extend `tests/unit/a33c-agreement-bag.test.ts` (or a new `a33d-agreement-bag.test.ts`) for every state: held, releasable (both windows ended), released by override, released normally, cancelled (timely, late, unreadable postmark), refund line provisional, storm target not set, the override absent until both windows end, GC no amount and no action; `save.ts` bodies for PG-56, PG-57, send, approve, hand-off, outcome, executed copies, revoke; extend `tests/e2e/a33c-agreement.spec.ts` (or a new `a33d-agreement.spec.ts`) with an executed job: the clocks draw, the override is absent while a window runs, a cancellation is recorded, a delivery is sent and handed off. `fixtures/golden/s31-holiday-clocks.json` and FX15 unchanged.
- Out: the route switch, retiring old files, re-pointing old tests (A33d2); migrations; CLK-7; constants (the storm refund constant stays unset).

## Context pointers
- Old behaviour: `app/components/agreement/{ClockPanel,HoldActions,CancellationForm,DeliveriesLog,SendForm}.tsx`, `app/components/agreement/view.ts` (kept; the Quote page imports it: the new page may import its pure helpers).
- Server: `server/agreements.ts` (read 904, release-hold 1585, order-gate 1621, cancellation 1627), `server/deliveries.ts` (639 executed copies, 831 read).
- Domain clocks: `packages/domain/src/` (clocks, delivery.ts:398-408 FX15).

## Constraints
- No new dependencies. Synthetic data only. Hand-written files at most 30. Every clock and rate from constants.md; nothing invented.
- Local database PostgreSQL 16 + PostGIS: `postgres://rooftec:rooftec-dev@127.0.0.1:5432/rooftec` (e2e) and `.../rooftec_test` (integration); e2e env as A33c2.
- Report cap 15 lines.

## Acceptance checks
- [ ] `npm run typecheck`, `npm test`, `npm run words:check`, `npm run port:check`, `npm run port:verify-canvas`, `npm run secrets:check`, `npm run build` exit 0
- [ ] The new and extended unit tests pass; `packages/domain/test/clocks.test.ts` (s31) passes unchanged
- [ ] The agreement e2e specs pass locally (or CI end-to-end green), and the old `t13-agreement.spec.ts` still passes
- [ ] On an executed job at `/agreement-next`: the override control is absent until both windows end; a cancellation records with the refund line marked provisional; the GC sees no amount and no button

## Open questions
- `pgMoveLost` (Move to Lost & Dead) if no route exists.
- The storm refund target constant (unset; Carson's).
