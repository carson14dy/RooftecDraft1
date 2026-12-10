# Brief: A23 engine, Activity and Website on the server

Project: Rooftec
Tier: L. The feed reads the audit trail and must keep customer amounts from the roles that may not see them, and a revenue line follows the A16a switch.
Skill stack: Feature build

## Goal
The server answers three things:
- the Activity tab: one feed shaped from the audit trail, each row filtered by role, with amounts only for those allowed;
- the needs-attention queue: stuck photo uploads and failed hand-overs, which is the error queue the earlier plan asked for;
- the Website tab: the inquiry list and counts, visit figures from a small daily-count table (empty on the live app, so its first-use state), and a revenue line that appears only with the revenue switch on.

## Why
Plan A23 (`docs/plan/rooftec-app-plan.md`, "A23 · Tools: Activity and Website", about line 1492), engine only. Its screen, the rail badges and the retirement of the old pages wait for the A21 screen. No website exists (question 17), so nothing writes a visit figure or an inquiry from outside.

## Scope
- In:
  - `db/migrations/091_website_visit_day.sql`;
  - `server/tools/activity.ts` and `server/tools/website.ts`, registered in `server/api.ts`;
  - the actions `activity.read` and `website.read` in `server/authorize.ts`;
  - the export and purge lists, and the guard and matrix tests;
  - `tests/integration/a23-activity-website.test.ts`;
  - task record, change note, CURRENT_STATE.
- Out:
  - screens, rail badges, pictures, the canvas checks, and retiring the old "planned" pages (the screen task);
  - the "full seed" with the design's visit figures (the sample build, a screen-task item);
  - mentions (A21 held mention notices back);
  - any intake route (question 17).

## Design (recommended readings; each is a dated line in the change note)
1. **Actions.**
   - `activity.read` and `website.read` sit under the Tools area's read: the Owner, the Project manager, Sales and the General contractor. Crew has neither.
   - The Money filter and every amount need `payment.read`, which today means the Owner or an Admin.
   - The Audit filter needs `audit.read`, the existing action, which also means the Owner or an Admin (confirm with `can()` in a test).
   - Filing and dismissing an inquiry stay A19's routes (`lead.create`). Website is read-only for the General contractor.
2. **The Activity feed** (`GET /api/tools/activity?filter=&before=&limit=`):
   - It reads `audit_event` newest first, through a registry in `activity.ts` that maps a table and an action (and, where needed, a state change in `after`) to a row: `{ id, kind, title, jobNumber, projectId, at, actorName, amountCents? }`.
   - Kinds follow the design (`app/ui/legacy/Tools.logic.ts:180-232`, `:393`): `cust` (documents sent or handed over), `team` (step moves, schedule, photos synced), `appr` (quote and change-order approvals), `paper` (agreement executed, voided, cancellation), `money` (payment recorded or settled).
   - An event with no registry entry appears only under the Audit filter.
   - No raw `before` or `after` json leaves the server except under the Audit filter, for the Owner or an Admin.
   - Filters (the design's names): `all`, `customers`, `team`, `approvals`, `paperwork`, `money` (`payment.read` only, otherwise 403), `needs`, `audit` (`audit.read` only, otherwise 403).
   - A `money` row's title is "Payment recorded · P-…" with no amount for everyone but `payment.read` holders. Those holders see the amount and the design's owner title.
   - Who sees which rows:
     - the General contractor sees `team` rows, and `cust` rows on jobs he may read; never a `money` row (plan 1.4a);
     - Sales see `money` rows only on their own jobs (the A15 own-job rule, `server/job-scope.ts`);
     - every row tied to a job needs `project.read`, and a job outside the reader's scope is left out (reuse the job-scope helpers, as `server/tools/calendar.ts` does with `seesJobs`);
     - soft-deleted jobs are left out.
   - Paged by `before` (the audit id) and `limit` (at most 100). The `(company_id, at desc)` index exists.
3. **The needs-attention queue** (`filter=needs`, also `GET /api/tools/needs-attention`):
   - photos still `pending` (`005_photos.sql`), grouped by the member and the job, with the oldest wait;
   - hand-overs or deliveries in a failed state (`server/deliveries.ts`; the builder finds the real states);
   - failed backup runs, for the Owner or an Admin only.
   - The Owner or an Admin sees every item, and anyone else sees only their own. No threshold is invented: a pending photo is listed from the moment it is pending, with its age.
4. **Website** (`GET /api/tools/website?range=today|7d|30d`):
   - The inquiry counts by source and state (open, filed, dismissed) and the inquiry list, from 041 through A19's reader or the same query. The list carries no amount.
   - Visit figures come from `website_visit_day`: one row per company and day, with visitors, visits, views, bounce rate, average duration in seconds, and a source note. All are nullable, nothing writes the table on the live app, and no route writes it in this task.
   - With no rows, the answer is `{ firstUse: true }` and no figures. It names no outside site.
   - The revenue line: a `revenueTotal…` key (so `server/visibility.ts` `COMPANY_TOTAL_KEY` covers it) is present only when `revenueTotalsOn(role)` is true, and absent otherwise, never zero.
     - Its value is the executed contract amounts of jobs filed from `website_form` or `booking_request` inquiries, from the same source the A16a totals use.
     - If any of those amounts is unknown, the value is `unknown` with a reason (invariant 6).
     - If the source cannot be traced, the value is `unknown` with the reason, and the change note says so.
5. **Migration 091.** `website_visit_day`: forced row-level security, audit, and the A21/A22 grant pattern (the app role only selects). It joins the export and the table guard. It has no job link, so the purge is not touched.

## Context pointers
- Audit trail: `db/migrations/001_tenancy_auth_audit.sql:127-142`, `:265-286`; `db/migrations/013_agreements.sql:100-128` (`audit_row`); readers at `server/api.ts:304-309`, `server/export.ts:291`, `server/dashboard-cards.ts:103`.
- Design: `app/ui/legacy/Tools.logic.ts:180-232` (rows, the visibility rule `ok`), `:219-227` (needs attention), `:393` (filters), `:425-454` (website).
- Money: `server/visibility.ts:29`, `:50-58`; `server/job-scope.ts:116`, `:149`, `:158`; `server/authorize.ts` (`AMOUNT_BEARING`).
- Inquiries: `server/inquiries.ts:37-53`; `db/migrations/041_inquiries_business_hours.sql`.
- Photos: `db/migrations/005_photos.sql:12`, `:59`. Hand-overs: `server/deliveries.ts:540-588`.
- Pattern: `server/tools/calendar.ts` (`seesJobs`, `registerCalendarRoutes`), `db/migrations/090_calendar_bookings.sql`, `tests/integration/a22-calendar.test.ts`.
- Lists to update: `server/export.ts`, `tests/integration/table-guard.test.ts`, `tests/unit/authorize.test.ts`, `tests/unit/access.test.ts`, `tests/integration/t9-export-restore.test.ts`, `tests/integration/a15-sweeps.test.ts`.

## Constraints
- Migrations 091 to 099 only.
- No new dependency.
- No amount for any role without `payment.read`, in any row, title or text.
- Unknown is not zero.
- Only invented example values in tests.

## Acceptance checks
- [ ] `npm run typecheck` exits 0
- [ ] `npm test` exits 0
- [ ] `TEST_DATABASE_URL=… npm run test:integration` passes, including `a23-activity-website.test.ts`, which covers:
  - Sales see "Payment recorded · P-…" with no amount anywhere in the JSON, on their own job, and no money row on a job that is not theirs; the Owner sees the amount;
  - the General contractor gets no money row and a 403 on the Money and Audit filters; Crew gets 403 everywhere;
  - an unmapped audit event appears only under Audit;
  - a soft-deleted job's rows are left out;
  - a member without `project.read` gets no job rows;
  - needs-attention lists a pending photo for its member and for the Owner, and not for another member;
  - Website: the first-use state with no visit rows; the counts and list from seeded inquiries; the General contractor reads them, and filing stays refused to him (A19's route);
  - the revenue key is absent with the switch off, the Owner included, and present with it on;
- [ ] `npm run secrets:check`, `npm run licenses:check` and `npm run constants:check` exit 0
- [ ] CI is green on the PR head

## Open questions
- None block the build. Each reading above is the recommended one, recorded in the change note for Carson to overrule.
