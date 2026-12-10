# Brief: A22 engine, the Calendar and bookings on the server

Project: Rooftec
Tier: L. New schema, a new role rule, and the feed carries legal and money clock dates.
Skill stack: Feature build

## Goal
The server keeps one Calendar feed. It holds the visits, installs and deliveries, office events and closeout events, plus the legal and money dates as all-day chips, and each role sees only its share. Booking requests can be accepted, declined, rescheduled and matched to a job. The booking control copies the booking contact held in Settings, and it is refused with a reason when none is set.

## Why
Plan A22 (`docs/plan/rooftec-app-plan.md`, "A22 · Tools: Calendar and bookings"). The screen half (`app/pages/tools/` Calendar tab, the mini popup, the rail) waits for the A21 screen, which waits for A49 (Settings). The engine can land now, so the screen only has to draw it.

## Scope
- In:
  - migration `db/migrations/090_calendar_bookings.sql`;
  - `server/tools/calendar.ts` and its routes;
  - the new actions in `server/authorize.ts`;
  - the booking notice kinds in `server/notifications.ts`;
  - database tests `tests/integration/a22-calendar.test.ts`;
  - the lists every new table must join (export, index purge, the schema tests);
  - task record, change note, CURRENT_STATE.
- Out:
  - every screen (`app/pages/tools/`, the mini popup, the shell rail);
  - the Tools default picture;
  - the Settings pane that types the booking contact (A49 renders it; this task stores it and gives an Owner/Admin write route);
  - any public intake route (question 17: no website, so booking requests are only seeded in tests);
  - any change to how a clock is computed.

## Design (recommended readings, each recorded as a dated line in the change note)
1. **One record per thing.**
   - Installs and deliveries stay in A10's `schedule_entry` chain, and the Calendar writes them through the existing `POST /api/projects/:id/schedule-entries` route (`schedule.manage`). No second install table.
   - Visits are A2's `appointment` rows that are not cancelled, plus accepted booking requests.
   - Only closeout events and office events are new rows (`calendar_event`).
2. **Clock chips are read, never computed.**
   - The legal chips come from `deadline_clock` rows (sd_signing, ftc, hold, refund): `due_local_day`, or `undated` with its `unknown_reason`.
   - The money chips come from the payment schedule's `due_on` dates (016).
   - The lien "File before this date" chip is included only if an existing server reader returns it. No arithmetic is done here.
   - A chip carries a label, a day, the job number and its source id, and never an amount, for every role.
3. **Who sees and does what.** The Tools area's read is the feed.
   - Crew has no Tools at all.
   - The General contractor reads every event and chip. He may add or change install and delivery events (the schedule route), and closeout events (`closeout.manage`). Office events and booking decisions are refused to him, and a booking request is read-only for him.
   - Sales and the Project manager add office events and decide bookings.
   - Each chip family needs the action that reads its source on the job page. A role without it gets no chip of that family, and the family is not reported as empty.
4. **Booking request.**
   - States: pending, accepted, declined. A reschedule moves the requested time and records the earlier one and a reason, and the request stays pending until it is accepted.
   - Match links the request to a job the caller may read.
   - Each change is optimistic on `revision`. Decisions are append-safe, with who and when.
   - Notices: a new request notifies the people who decide bookings. A decision notifies the other deciders.
5. **Availability.** Weekly windows when the company takes bookings, set by the Owner or an Admin. Without rows it falls back to the company's business hours (041). An accept or reschedule outside the windows is allowed, with `outsideAvailability: true`, a warning and never a block.
6. **Booking contact.**
   - `company_booking_value` follows the 063 support-contact pattern (booking_email, booking_phone; append-only; Owner/Admin writes).
   - `GET /api/tools/booking-contact` returns the text to copy, for the people who decide bookings.
   - With neither value set it answers 409 `booking_contact_missing`, with a sentence saying where to set it.

## Context pointers
- Pattern: `db/migrations/071_tool_notes_tasks.sql`, `server/tools/common.ts`, `server/tools/notes.ts`, `server/tools/tasks.ts`, `tests/integration/a21-notes-tasks.test.ts`, `tests/integration/helpers.ts:128`.
- Clocks: `db/migrations/013_agreements.sql:925` (`deadline_clock`), `server/clocks.ts`, `packages/domain/src/clocks.ts`.
- Schedule: `db/migrations/029_production.sql:20`, `server/production.ts:211`.
- Visits: `db/migrations/002_leads_projects.sql:207`.
- Money dates: `db/migrations/016_payment_schedule.sql:163`.
- Notices: `server/notifications.ts:67` (`NOTICE_KINDS`), `:176` (`notify`).
- Support contact pattern: `db/migrations/063_support.sql:36`, `server/support.ts:67`.
- Roles and actions: `server/authorize.ts` (`ACTIONS`, `AREA_ACTIONS`, `EXTRAS`), `packages/domain/src/access.ts:125`.
- Business hours: `db/migrations/041_inquiries_business_hours.sql`.

## Constraints
- Migration block 090 to 099 only.
- No new dependency.
- Money never leaks: no amount in any feed row.
- Unknown is not zero: an unknown clock day is `undated`, never placed on a guessed day.
- No phone number or email in a fixture beyond invented example values.

## Acceptance checks
- [ ] `npm run typecheck` exits 0
- [ ] `npm test` exits 0
- [ ] `TEST_DATABASE_URL=… npm run test:integration` passes, including the new `a22-calendar.test.ts`, which covers:
  - the feed per role: Owner, Project manager, Sales and General contractor read it, and Crew gets 403;
  - the General contractor may add and change closeout events and write installs and deliveries, and is refused office events and every booking decision;
  - chips show the seeded clock days, never an amount, and an unknown clock is `undated`;
  - booking accept, decline, reschedule and match on seeded requests, with the revision conflict and the notices;
  - the booking contact is copied, and is refused with `booking_contact_missing` when none is set.
- [ ] `npm run secrets:check` and `npm run licenses:check` exit 0
- [ ] CI is green on the PR head

## Open questions
- None block the build. Every reading above is the recommended one, and each is recorded in the change note for Carson to overrule.
