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

## Plan gate round 2 (2026-12-10): settled readings, which replace the Design items above where they differ
- **Permissions (probed with `can()`).**
  - `payment.read` and `audit.read` are held by the Owner or an Admin only.
  - `project.read` is held by the Owner, the Project manager, Sales and the General contractor.
  - `amounts.read` is held by the Owner and the Project manager.
  - `lead.create` is held by the Owner, the Project manager and Sales.
- **Who sees which rows.** Plan 1.4a wins over the design's `ok` rule (`Tools.logic.ts:215-218`), and the difference is listed for Carson. Every row tied to a job needs `project.read` and a job in the reader's scope.

  | Kind | Owner or Admin | Project manager | Sales | General contractor |
  |---|---|---|---|---|
  | team | all | all | all | all |
  | cust | all | jobs in scope | jobs in scope | jobs in scope |
  | appr, paper | all | jobs in scope | jobs in scope | none (1.4a gives him team and customer rows) |
  | money | all, with the amount | jobs in scope, no amount | own jobs only, no amount | jobs in scope, no amount |

  The design shows money rows only to the Owner and to Sales on their own jobs. Plan 1.4a says his "Payment recorded" row shows without the amount, so he sees it. The difference is an open item.
- **Registry**, one or two entries per kind. A row's job comes from `project_id` in the event's `after` or `before`. An event whose job cannot be resolved shows under Audit only, and an unmapped event likewise.
  - money: `payment_event` insert (`017_payment_ledger.sql:352`; `kind` settled, failed, reversal); the amount is a separate `amountCents` field for `payment.read` holders only.
  - appr: `estimate_version` update into `state = 'approved'` (`009:31`, `:183`, trigger `:413`). A change-order version is the same table (A9).
  - paper: `agreement` update into `executed`, `voided` or `cancelled` (`013:264-325`, trigger `:569`).
  - cust: `delivery` update into `sent` or `handed` (`014:62`, trigger `:434`; `packages/domain/src/delivery.ts:24`).
  - team: `project_step_entered` insert (`040:62-88`), `schedule_entry` insert (`029:120`).
  - The registry tables are filtered in SQL, and pages are taken by an audit-id cursor, so 150 unmapped events never hide a mapped one.
- **Words.** A row carries `{ code, params }`, never English text, with words in `en.json` and `es.json` as notices do. The amount is never inside a parameter shown as text.
- **The Audit filter** returns the existing `GET /audit` shape (`server/api.ts:304-309`): no `before` or `after`.
- **Needs attention: one route**, `filter=needs`.
  - Photos in `pending` (no threshold: constants.md has no photo-wait line), for their member and the Owner.
  - Deliveries with `status = 'failed'`, with `failed_reason`, for the member who made them and the Owner.
  - The latest `backup_run` with `status = 'failed'` or `second_copy = 'failed'` (`006_backup_runs.sql:6-23`; 034), for the Owner or an Admin only.
- **Revenue.**
  - No server function computes revenue from website leads. The gate ships, and its value is `{ revenueTotal: "unknown", reason }`. The definition is an open item for Carson (the design's line: "1 job won from a website lead this month").
  - The key is present only when `revenueTotalsOn(role)` is true and the role's Customer amounts level is not None (the design's `revOn`, `Tools.logic.ts:448`). So the General contractor never gets it, even with his switch on.
- **Inquiry address and notes** go only to `lead.create` holders. That is A22's rule for requester text, and it is open for Carson. The General contractor reads the counts, sources, states, times and job numbers.
- **Tickets, in sequence.**
  1. Migration 091, every shared-file edit (both actions, export, guard, matrix), `website.ts` and its tests.
  2. `activity.ts`, its registry, its words, and its tests.
- **No "go" awaited.** A23 came from the coordinator's queue under Carson's standing approval of 2026-11-06.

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
