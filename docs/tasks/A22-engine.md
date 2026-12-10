# Task record: A22 engine, the Calendar and bookings on the server

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | A22 of the app plan (4.1, `docs/plan/rooftec-app-plan.md`, "A22 · Tools: Calendar and bookings"), engine only, tier L (a new schema, a role rule, and legal and money clock dates in a feed) |
| Approved | The coordinator, 2026-12-10, under Carson DeYoung's standing approval of working through the plan's tasks in order (2026-11-06) and his approval of adding lanes. Brief `docs/briefs/a22-calendar-engine.md`; the advisor plan gate was passed in round 2 |
| Goal | The brief's acceptance checks: the feed per role; the General contractor limited to install, delivery and closeout events; booking accept, decline, reschedule and match on seeded requests; the booking contact copied, or refused when unset; the chips read from the existing clocks, with no amount |
| Branch | `claude/a22-calendar-engine`, pull request 98 |
| Effort | Recon 2 rounds, plan gate 2 rounds, 1 build, 1 check after merging main, 1 review (0 blockers, 2 should-fix, 5 nits), 1 fix round |
| Wall clock | 2026-12-10, from about 00:30 UTC (branch made) |
| Provider wait, user wait | Not measured; user wait 0 (no question was put to Carson) |
| Cost | $0: no paid service, purchase or package. A local PostgreSQL 16 with PostGIS from the Ubuntu archive, in the session's container only. Model usage is Carson's own |
| Exit lines | F.8 ($0 new spend): passed. B1.5 (unauthorized access is denied server-side): not run as an exit line. The A22 tests cover the Crew refusal, the General contractor's limits and a stored Tools Read for this task's routes. No other rev 17 exit line is touched |
| Legal audit | None. The chips show the clocks' recorded days, and no clock is computed |

## What was built

- **Migration 090** `db/migrations/090_calendar_bookings.sql`: `calendar_event`, `booking_request`, `booking_availability` and `company_booking_value`, each with forced row-level security, audit and column-limited grants. The Owner/Admin guards on availability and the booking contact. `index_purge_project` is redefined as 074's body plus the A22 statements.
- **Routes** `server/tools/calendar.ts` under `/api/tools/`:
  - the feed (at most 62 days: schedule, Calendar events, visits, accepted bookings, chips, undated);
  - events (create, change, cancel with a reason);
  - bookings (list, accept, decline, reschedule, match);
  - availability;
  - the booking contact.
- **Access and notices:** five actions in `server/authorize.ts`; two notice kinds in `server/notifications.ts`, with their words; the export and purge lists.
- **Tests:** `tests/integration/a22-calendar.test.ts`, plus the matrix and sweep updates.

## Checks

| Check | Result |
|---|---|
| `npm run typecheck` | Passed (`84179d1`, after merging main) |
| `npm test` | 201 files: 3,426 passed, 5 skipped, 1 to do (`84179d1`) |
| `npx vitest run --config vitest.integration.config.ts` on 10 files (a22-calendar, t9-export-restore, a15-sweeps, migrations, a47-purge, t15-schema, a14-roles, a20c-support, a20a-notifications, a49-settings) | 198 passed (`84179d1`; local PostgreSQL 16 + PostGIS 3.4; CI runs PostgreSQL 18) |
| `secrets:check`, `licenses:check`, `constants:check` | Passed: 1,860 files clean; 182 production packages, no copyleft; constants match v0.6 |
| Fix round (`0b270b2`): `npm run typecheck`; `tests/unit/notifications.test.ts`; integration a22-calendar, a20a-notifications, a20c-support | Clean; 7 passed; 46 passed (a22-calendar 24 of 24). The reviewer's re-check of the six findings passed with no new findings |
| Hold chip day | Same rule as the Agreement page: the hold instant's day in the agreement's time zone (`server/agreements.ts:469`) |
| CI on the final head | Recorded in pull request 98 (CI runs after this record is pushed) |

## Open questions for Carson

See the change note, `docs/changes/2026-12-10-A22-engine.md`, "Open items for Carson". None blocks this task.
