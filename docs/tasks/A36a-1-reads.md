# Task record: A36a-1 reads, a job's schedule entries and work-order versions (server side)

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | A36a-1 of the app plan (`docs/plan/rooftec-app-plan.md` :1706-1712), "Pull requests" item 0 of the brief (`docs/briefs/a36a-1-production-screen.md` on `claude/a36a-1-reads`): the two read routes the Production screen needs, before the screen is built. Tier L (roles). |
| Approved | Carson DeYoung: working through the plan's tasks in order without stopping (2026-11-06); the coordinator queued it (2026-12-13). |
| Goal | A job's install and delivery schedule entries, and its work-order versions with their decisions, can be read by the roles the Production area allows, and no amount is in either body. |
| Branch | `claude/a36a-1-reads` (pull request 204). The brief was rebuilt from `claude/a36a-1-production-screen` as a clean commit `bca34e4d`, with the reads pull request's plan gate appended. |
| Files | `server/production.ts` (the schedule-entries route, `GET /projects/:id/schedule-entries`), `server/work-orders.ts` (the work-orders route, `GET /projects/:id/work-orders`), `tests/integration/a36a-1-reads.test.ts` (16 tests), `docs/briefs/a36a-1-production-screen.md`. No file under `app/`, `server/` screens, or `tests/` other than the new test file was touched by the reads. |
| Migration | None |
| Permission | None changed. The reads use `permit.read`, the Production area's read action (Owner, Admins, Sales, Project manager, General contractor; Crew has none). |
| Effort, wall clock, provider wait, user wait | Wall clock about 08:08 to 08:30 UTC, 2026-12-13. Effort, provider wait and user wait: not measured |
| Cost | $0 |

## Behavior
- **Schedule entries.** Every install and delivery entry of the job's chain, newest first, with `isHead`, `createdByName`, `status`, `rescheduleReason`, `moveGroup`, `confirmationNote`, `createdBy` and `createdAt`; the body also gives `heads: { install, delivery }`.
- **Work-order versions.** Every version, newest first, with `id`, `number`, `content`, `fixedLines`, `createdAt`, `isHead` and its decisions; the body also gives `headId`.
- **Access.** Another company's job returns 404. A deleted job returns 404 for anyone but the Owner or an Admin. An unassigned General contractor in a two-General-contractor company reads both (the count rule binds writes; the readiness read does the same). The work-day-proposals read refuses him; that difference is open item (d).
- **Stored "none" alone.** A stored Production "none" does not by itself close `permit.read`, because the permit-record cell also grants it. Storing both closes it.
- **Crew decision redaction (decision, not yet Carson's yes).** In the list read, a crew decision's typed name and reason go only to the Owner, Admins and the General contractor (holders of `crew.rate`). The Project manager and Sales get `null` with `reasonHidden: true`, because the reason is crew-typed free text that could quote a pay rate. The crew's own read and the POST responses are unchanged. Proposed by the reviewer; adopted by the coordinator on 2026-12-13.
- **No money.** Neither body carries an amount. The tests scan both bodies for money-like keys and for "$".

## Checks
- **Red first.** 13 of the 16 tests failed with 404 "No such API route" before the routes existed; 3 more failed before the redaction (round 1 of review).
- **Local, PostgreSQL 16.16 with PostGIS 3.4.2:** `tests/integration/a36a-1-reads.test.ts` passes (17 after round 3). Also passing: `a36a-production` (48), `t15-production-sql` (31), `t15-crew-workorder-api` (21), `t14-schedule` (13), `a35a-schedule-bodies` (10).
- **Typecheck:** clean.
- **`npm test`:** 5664 passed at the first commit (`d070eef2`).
- **Round 3 additions:** `crewMemberName` on entries and decisions (one join, no N+1); `createdBy`, `createdByName` and `contractVersionId` on versions; `createdBy` and `createdByName` on decisions. Red first (3 failing), then the four production files pass locally (117 tests).
- **Local full database suite on `10eaa551`** (PostgreSQL 16.16 + PostGIS 3.4.2, fresh database): 2,662 passed, 2 failed, both failing the same way on main in this local superuser setup (`a28-job-files`, `t14-work-day`). End-to-end: not run locally (this PR changes no screen).
- **CI on `c1f61c48`** (main merged in, the CURRENT_STATE conflict kept both lines): all green, including Integration on PostgreSQL 18 + PostGIS (3 shards), the pixel gate, canvas checks and end-to-end.
- **Review:** round 1, one SHOULD-FIX (the decision reason redaction), fixed in `10eaa551`. Round 2: pass. Round 3: two SHOULD-FIX (no crew member name; no publisher, recorder or contract version on work orders), fixed in `4301c761`; the re-check passed.
- **Verify again:** `npx vitest run tests/integration/a36a-1-reads.test.ts` against a PostgreSQL with PostGIS (`TEST_DATABASE_URL` set).

## Open items
(a) Carson confirms the redaction decision above.
(b) `confirmationNote` is free text written by the Owner or an Admin. It reaches Sales and the Project manager, as the readiness read already does.
(c) An unassigned General contractor reads decline reasons.
(d) The work-day-proposals read refuses an unassigned General contractor, while these reads and readiness do not.
(e) Same-transaction schedule entries tie on a random id for display order.
(f) Carson's carried questions: the pre-start amount (plan :1709 against A15), the ask-to-move reading, and the readiness notice's recipients.
(g) `crewMemberName` is the crew member's current name; a later rename changes old rows.
(h) Work-order content carries no customer name or phone field; it holds the property address and the publisher's typed notes, which every Production reader sees, as in the crew's view.
(i) The old branches `claude/a37-closeout-page` and `claude/a36a-1-production-screen` carry model-name trailers; the proxy refuses ref deletion here, so Carson deletes them.

## Exit lines
None of the rev 17 exit lines is touched.
