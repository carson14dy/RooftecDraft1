# Brief: A36a-2, the Production page's permit and site cards

Project: Rooftec
Tier: L (public data: the City's permit layer; the permit fee is money; "No permit needed" is Owner or Admin only)
Skill stack: Feature build, screen port

## Goal
The permit card and the site card on `/projects/:id/production` draw the job's real permit record and site review, and record them, on the generated `Project-Production` board.

A36a-1 left both drawn quiet: the permit card is hidden (`pgPermitCard` false), and the site card is empty with a notice button.

## Why
- **The plan.** A36a (`docs/plan/rooftec-app-plan.md:1706-1712`), part 2.
- **The parent brief.** `docs/briefs/a36a-production.md`.
- **Part 1.** `docs/briefs/a36a-1-production-screen.md` (A36a-1, PR 206; A36a-1c, PR 210).

## Recon (2026-12-13), main `bf7c9170`
- **Board.** Generated board `app/ui/generated/_pages/Project-Production.tsx`:
  - permit card :893-990;
  - PG77 record-permit sheet :1374-1765;
  - PGCA check-permits sheet :2557-2640;
  - site card :992-1055.
- **The page.** `app/pages/project/production/bag.ts`. The permit keys are QUIET defaults at :42-54. The site card is set at :403-407.
- **Reads.**
  - `GET /projects/:id/permit` (`server/production.ts:421`, `permit.read`): the head record, defaults and expiry. The fee and card fee come only with `permit.fee` (`permitView` :119).
  - The site review comes from the readiness read, `siteReviews` (`server/readiness.ts:264-275`, `readiness.read`). There is no other read, and none is added here. A role without `readiness.read` sees the site card as "not read".
- **Writes.**
  - `POST /projects/:id/permits` (`permit.record`; :350). It carries `expectedCurrentPermitId` (409 `permit_moved`), and owner, contractor, phone and email keys are refused. "No permit needed" is `owner_admin` only, with a reason of 1-500 characters.
  - `POST /projects/:id/permit-lookup` (`server/permit-lookup.ts:356`): a live City lookup by a person's press, with nothing saved. Then `/permit-lookup/use` (:373) saves one sealed result.
  - `POST /permit-checks` (:384), then `/permit-checks/use-all` (:443), for the PGCA sheet.
  - `POST /projects/:id/site-reviews` (:438, `sitereview.record`): only on the head install entry; a cancelled entry gives 409 `schedule_cancelled`.
- **Roles** (`docs/spec/permissions.md:55-61`, `:109-113`).
  - The permit number, type, status and dates go to the Owner, Admins, the Project manager, Sales and the General contractor.
  - The General contractor and the Owner or an Admin record the permit. The Project manager and Sales stop at Read.
  - The fee goes to the Owner, Admins, the General contractor, and Sales with "Sees internal costs"; never to the Project manager. The page prints only what the read returns.
  - No owner name, mailing address or contractor name appears on this page.
  - The site review is recorded by holders of `sitereview.record`: the Owner, Admins, the General contractor on a job he may write, and the Project manager.
- **Public data** (CLAUDE.md guardrail). Every City call starts with a person's press. Nothing runs on a timer. Phones and emails are never taken from a public source.

## Plan gate (2026-12-13; the advisor tool was unavailable, so the coordinator decided)
- **One screen pull request, no server change.** The reads and writes exist.
- **Controls.**
  - Each control is gated on its server fact, failing closed. Use `mayDoAction` (`app/pages/project/access.ts`) for the actions `/api/me/access` carries: `permit.record` under the permit-record area, and `schedule.manage` / `sitereview.record` under production. Otherwise follow the role.
  - A General contractor also needs `gcMayWrite`.
- **Guards.** Every write has a busy guard and an offline guard. A 409 reloads and shows the server's sentence. Idempotency keys are stable per open sheet.
- **Quiet parts.**
  - The permit's file attach stays a notice, unless an upload route the page can use already exists.
  - The CSS stays frozen and the generated board is never edited.
  - Any flag whose literal would claim something false stays off.
- **Tests.**
  - Unit tests of role views and saves.
  - End-to-end, local with `BETTER_AUTH_URL=http://127.0.0.1:3100`. The Owner records a permit as "Completed" with a finaled date, records "No permit needed" with a reason, and records a site review. The General contractor records a permit on his job. The Project manager and Sales read.
  - The City lookup is exercised through its stored or offline path. No live City call runs in tests.
- **Review and records.** Three review rounds. A change note, a task record (`docs/tasks/A36a-2-screen.md`) and a CURRENT_STATE line.

## Open for Carson (carried)
- The pre-start amount.
- The ask-to-move reading.
- The readiness notice's recipients.
