# Brief: A22 engine, the Calendar and bookings on the server

Project: Rooftec
Tier: L. New schema, a new role rule, and the feed carries legal and money clock dates.
Skill stack: Feature build
Plan gate: passed 2026-12-10, round 2.

## Goal
The server keeps one Calendar feed, and each role sees only its share. It holds:
- the job schedule (read-only);
- the Calendar's own events: install, delivery, closeout, inspection and office;
- accepted booking requests, shown as visits;
- the legal and money dates as all-day chips.

Booking requests can be accepted, declined, rescheduled and matched to a job. The booking control copies the booking contact held in Settings, and it is refused with a reason when none is set.

## Why
Plan A22 (`docs/plan/rooftec-app-plan.md:1485`). The screen half (`app/pages/tools/` Calendar tab, the mini popup, the rail) waits for the A21 screen, which waits for A49. The engine lands now, so the screen only has to draw it.

## Scope
- In:
  - `db/migrations/090_calendar_bookings.sql`;
  - `server/tools/calendar.ts`, registered in `server/api.ts`;
  - the actions in `server/authorize.ts`;
  - two notice kinds in `server/notifications.ts`, with words in `public/words/en.json` and `es.json`;
  - the lists a new table joins (`server/export.ts`, `server/index-delete.ts`, purge in 074's pattern, the schema tests);
  - `tests/integration/a22-calendar.test.ts`;
  - the unit test updates the new actions need;
  - task record, change note, CURRENT_STATE.
- Out:
  - every screen and picture;
  - the Settings pane that types the booking contact (A49 draws it; this task stores it and gives an Owner/Admin write route);
  - any public intake route (question 17);
  - any change to how a clock is computed;
  - any write to `schedule_entry`, readiness or work days;
  - installment due dates and the lien day (A26's paperwork dates).

## Design (recommended readings; each is a dated line in the change note)
1. **Tables (090).**
   - `calendar_event`:
     - fields: company, optional job, kind (install, delivery, closeout, inspection, office), title, start and end as all-day dates or times, state (tentative, confirmed, cancelled; cancelled needs a reason), optional crew member, notes;
     - created by, revision, and an idempotency key with its request hash, in 071's pattern;
     - row-level security, audit, and the A21 grant pattern.
   - `booking_request`: requested start and end, event type (inspection or estimate review), address line, notes, state (pending, accepted, declined), the decline reason (required), the earlier requested start and the reschedule reason, the matched job, who decided and when, and revision. It is its own table, not an `inquiry` row, because the inquiry holds no time (041).
   - `booking_availability`: one row per company with the design's fields, all nullable and never seeded: the weekly windows (seven days of open and close, or closed), notice hours, the daily cap, and the event-type switches. An empty value falls back to the company's business hours (041).
   - `company_booking_value`: in the 063 support-contact pattern, with booking_email and booking_phone, append-only, Owner/Admin writes. It starts unset and nothing seeds it.
   - Purge: the job links on `calendar_event` and `booking_request` follow `074_index_purge.sql`, whether that means delete or null, as 074 does for similar rows.
2. **Actions.**
   - `calendar.read` is under the Tools area's read. `calendar.write` is under its full.
   - Two narrow extras sit on top of `calendar.write`, and both are needed:
     - `calendar.office` lets a member write inspection and office events: the Project manager and Sales;
     - `booking.decide` lets a member accept, decline, reschedule and match: the Project manager and Sales, the same people as `lead.create`.
   - The General contractor holds `calendar.write` without the extras. So he adds and changes install, delivery and closeout events only, and a booking is read-only for him. On a linked job he also passes the job-scope rule (`server/job-scope.ts:136`).
   - Sales may write install events. The plan limits only the General contractor.
   - `booking.settings` covers availability and the booking contact write. It is Owner/Admin only, in no area and no extra.
   - A stored Tools level of Read closes every write, as it does for A21. Crew has none of these.
3. **The feed.** `GET /api/tools/calendar?from=&to=` covers at most 62 days and returns `events`, `chips` and `undated`.
   - Events are:
     - the head `schedule_entry` rows that are not cancelled (`source: "schedule"`, read-only, with `crewOverlap` set on a confirmed install whose crew has another confirmed install on an overlapping day; W9, a warning, never a block);
     - `calendar_event` rows (`source: "calendar"`);
     - `appointment` rows that are not cancelled (`source: "visit"`);
     - accepted booking requests (`source: "booking"`; no appointment row is made, so a visit is never shown twice).
   - A job can have both a schedule install and a Calendar install. Both are shown, each with its source, and neither changes the other.
   - Soft-deleted jobs are left out through the job-scope visibility rule (`server/job-scope.ts:99`).
4. **Chips.**
   - Read from `deadline_clock`: sd_signing, ftc and hold are legal; refund is money. Each is on its `due_local_day`. An unknown one goes in `undated` with its `unknown_reason`.
   - A voided agreement's SD, FTC and hold chips are left out.
   - A chip is a label, a day, the job number and the source id, with no amount for any role. Every Tools reader gets them, because plan 1.4a gives the General contractor clock dates.
   - Nothing is computed.
5. **Bookings.**
   - `GET /api/tools/bookings` lists the requests to every Tools reader. After review (2026-12-10), the address and notes go only to `booking.decide` holders, and the job fields go only to members with `project.read`.
   - Accept, decline (a reason is required), reschedule (a new time and a reason, the earlier time kept, the state stays pending) and match (a job the caller may read). Each is optimistic on `revision` and needs `booking.decide`.
   - An accept or reschedule outside the availability windows is allowed, with `outsideAvailability: true`.
6. **Booking contact.**
   - `GET /api/tools/booking-contact` returns `{ text, email, phone }` to the people with `booking.decide`.
   - With neither value set it answers 409 `booking_contact_missing`: "No booking contact is set. The Owner or an Admin sets it in Settings."
   - `PUT` is Owner/Admin only.
7. **Notices.** Registered like `support_message` (`server/notifications.ts:98-108`):
   - `booking_request`: a new request, sent to the people who hold `booking.decide`;
   - `booking_decided`: sent to the other holders.

   No intake exists, so a test helper records a request through one server function (`recordBookingRequest`) that also sends its notice.

## Context pointers
- Pattern: `db/migrations/071_tool_notes_tasks.sql`, `server/tools/common.ts`, `server/tools/notes.ts`, `server/tools/tasks.ts`, `tests/integration/a21-notes-tasks.test.ts`, `tests/integration/helpers.ts:128`.
- Clocks: `db/migrations/013_agreements.sql:925`, `server/agreements.ts:338` (`clocksOf`), `:454` (voided).
- Schedule (read only): `db/migrations/029_production.sql:20`, `server/production.ts:56-58` (`ENTRY_COLS`, `ENTRY_HEAD`).
- Visits: `db/migrations/002_leads_projects.sql:207`.
- Job scope: `server/job-scope.ts:99` and `:136-146`.
- Notices: `server/notifications.ts:67`, `:98-108`, `:164-176`; `tests/unit/notifications.test.ts`, `tests/integration/a20c-support.test.ts`.
- Contact pattern: `db/migrations/063_support.sql:36`, `server/support.ts:60-70`.
- Actions: `server/authorize.ts:116-117`, `:148`, `EXTRAS`; `tests/unit/authorize.test.ts`, `tests/unit/access.test.ts`, `tests/integration/a14-roles.test.ts`.
- Design: `app/ui/legacy/Tools.logic.ts:63-92`, `:310-330`.
- Purge: `db/migrations/074_index_purge.sql`, `server/index-delete.ts:45`; export: `server/export.ts:245`.

## Constraints
- Migrations 090 to 099 only.
- No new dependency.
- No amount in any feed or booking row.
- An unknown day is never placed on a guessed day.
- Only invented example values in tests: no real phone or email.

## Acceptance checks
- [ ] `npm run typecheck` exits 0
- [ ] `npm test` exits 0
- [ ] `TEST_DATABASE_URL=… npm run test:integration` passes, including `a22-calendar.test.ts`, which covers:
  - the feed per role: the Owner, the Project manager, Sales and the General contractor read it, and Crew gets 403;
  - the General contractor adds and changes install, delivery and closeout events, and is refused inspection and office events and every booking decision;
  - Sales with a stored Tools level of Read are refused event writes and booking decisions;
  - a Calendar install leaves `schedule_entry` untouched, and both installs show in the feed;
  - the chips show the seeded clock days and never an amount, an unknown clock is in `undated`, and a voided agreement and a soft-deleted job give no chips;
  - accept, decline (the reason is required), reschedule and match on seeded requests, with the revision conflict, `outsideAvailability`, and both notices reaching the right bells;
  - the booking contact is copied when set, and refused with `booking_contact_missing` when not;
  - `crewOverlap` on two confirmed installs of one crew;
- [ ] `npm run secrets:check`, `npm run licenses:check` and `npm run constants:check` exit 0
- [ ] CI is green on the PR head

## Open items for Carson (not blocking)
- The General contractor holds `schedule.manage` at the server, but the `schedule_entry` guard admits only the Owner or an Admin. Should a Calendar install write the production chain? That is A36a's or Carson's call.
- "File as lead" from a booking (the design's button) waits for the screen task, through A19's inquiry route.
- Installment due dates and the lien day go on the Calendar only through A26's paperwork dates.
