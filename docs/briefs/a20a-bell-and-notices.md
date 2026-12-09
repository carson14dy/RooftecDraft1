# Brief: A20a, Bell and notices

Project: Rooftec
Tier guess: L (roles: what each role may see in a notice; a migration)
Skill stack (DYT Brain, Skill stacks): Feature build

## Goal
The shell's bell shows real notices for the events that exist today (a backup that failed or is late, a quote version sent for approval, approved or returned), each person sees only the notices their role may read, and each person can mark notices read and choose which kinds they get.

## Why
The bell is drawn today from the design's sample logic (`app/shell/popups/live.ts` leaves it empty in the office layout). Later tasks (A20b search, A21 to A23 tools, A25 dashboard, A31a quote, A38 payments) add their own notice kinds; they need one registry to add to and one table to write to, with the role rules enforced in one place.

## Scope
- In:
  - One migration numbered in this lane's block, `061_notifications.sql`: a `notification` table (company, recipient membership, kind, subject table and id, the event's time, read time, a short payload of display facts) and a per-person choice table (membership, kind, on/off), both on the house table pattern (company_id, forced row-level security with the tenant policy, audit trigger, revision where rows are edited, grants, the export in `server/export.ts`, the table list in `tests/integration/t9-export-restore.test.ts`).
  - `server/notifications.ts`: one registry of notice kinds (key, who may receive it by role and permission, how its text is built from the payload, never a customer amount or payment amount in the stored payload for a recipient who may not see it); a `notify()` writer that later tasks call in their own transaction; routes `GET /api/notifications` (the person's own, newest first, with an unread count), `POST /api/notifications/:id/read`, `POST /api/notifications/read-all`, `GET` and `PUT /api/notifications/choices`.
  - The kinds that exist today: backup failed or late (Owner/Admin; source `server/backups.ts` `backupNotice`), quote version sent for approval (to the approvers: Owner, Admin, Project manager), quote version approved or returned (to its preparer). Each writer is called where the event is saved (`server/quotes.ts` approve and return; the backup outcome). No background job: time-based states are worked out when the bell is read (plan, "no other background job is added").
  - The bell in the office layout reads the real list (`app/shell/popups/live.ts`, `app/shell/` hook), marks read, and shows its empty state when there are none.
- Out: notice kinds for features not built yet (each later task adds its own); "Review the commission on this job" (W52, plan says not built); email or text delivery of notices (costs money, question 42); push notifications.

## Context pointers
- Plan: `docs/plan/rooftec-app-plan.md` A20a (~line 1447), the Dashboard and shell rows of section 2 (~line 700-760), the line that no background job is added (~line 757).
- Roles and what each may see: `docs/spec/permissions.md`; `server/authorize.ts` (`can()`, `amounts.read`, the A14/A15 rules: the General contractor sees no customer amount; Sales see payment amounts only on their own jobs, never ledger keys); `server/job-scope.ts` (A15's own-job scope and `stripAmounts`).
- Existing notice source: `server/backups.ts` (`backupNotice`), `server/api.ts` (`/backups` route).
- Quote approval events: `server/quotes.ts` (approve, return).
- Shell: `app/shell/popups/live.ts`, `app/shell/popups/values.ts`, `app/shell/popups/Popups.tsx`, `app/shell/bag.ts`; the design's bell (P-06) in `design/canvas/v1/` (`_Shell.dc.html`).
- A15's route sweep: `tests/integration/a15-sweeps.test.ts` calls every registered route as every role and scans every answer for money keys; new routes must be reachable from its seed and leak nothing.
- Table pattern to follow: `db/migrations/041_inquiries_business_hours.sql`, `043_setting_values.sql`.

## Constraints
- No new dependencies. No paid service.
- Unknown is never zero; a notice never prints a customer amount, payment amount, margin, overhead, pay rate or commission to a role that may not see it (the General contractor gets job, delivery, upload and change-order notices with no customer amount; Sales get no payment amount).
- A15b's merged pull request and A16a (pull request 74, not merged yet) are not to be touched; if A16a's revenue-totals switch matters to a notice, read it through its own module once merged and note it.
- Pixel gate: bell pictures on the full and empty seeds must match the pinned design, or the difference is listed.
- Migrations take 061 to 069 only.
- The change note goes in `docs/changes/` once PR 77 has merged (format in `docs/changes/README.md`); until then, the task record `docs/tasks/A20a.md`.

## Acceptance checks
- [ ] `npm run typecheck` exits 0
- [ ] `npm test` exits 0 (new unit tests for the registry: every kind names its recipients and builds its text with no amount for a role without the right)
- [ ] `npm run test:integration` in CI: `tests/integration/a20a-notifications.test.ts` (per-role notices: no payment amount for Sales, no customer amount for the General contractor; quote approval notices reach the approvers and the preparer; mark read; choices turn a kind off; another company's notices never show) and A15's sweep still passes with the new routes
- [ ] `npm run secrets:check`, `npm run constants:check`, `npm run licenses:check` exit 0
- [ ] The bell in the office layout shows real notices and its empty state (pixel gate for the bell pictures)

## Open questions
- None blocking. Readings for Carson are recorded dated in the task record (e.g. which roles get the backup notice).
