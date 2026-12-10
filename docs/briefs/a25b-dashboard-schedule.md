# Brief: A25b, Dashboard: schedule and productivity

Project: Rooftec
Tier guess: L (counts differ by role; the brief re-pins a design file)
Skill stack (DYT Brain, Skill stacks): Feature build, screen port

## Goal
The Dashboard at `/` shows real data in three places:
- the schedule card (today) and the week agenda, both from A22's Calendar feed;
- the productivity card, with this month so far against all of last month, at the month's pace, for the person looking;
- the Team Hub card and the leads map card, in their first-use state.

No design sample time, name or count shows on the live page.

## Why
A25a left these cards in their first-use state. A26 (Approvals and Paperwork dates) builds on A25b.

## Scope
- In:
  - **Schedule.** The client reads `GET /api/tools/calendar?from=&to=` (A22, `server/tools/calendar.ts:419`), the same feed the Calendar uses, for today and for the week.
    - The bag maps events to the design's rows: time, title, job link, step.
    - It fills `pgSchedPn`, `pgStrip`, `pgDays`, `pgCalAria`, the day and week toggle and the agenda.
    - Events are read only on the Dashboard. The design's to-do tick and its actions stay off.
    - A person without `calendar.read`, or whose feed is refused, gets the denied or unavailable state, never an empty schedule shown as "Nothing scheduled".
  - **Productivity.** `GET /api/home/productivity` goes in `server/dashboard-cards.ts`, beside A25a's `/home/*` routes. It returns six counts for this month so far and for all of last month, in the company's time zone, plus the pace (day of month over days in this month). For Sales it also returns their own six counts. There is no money.
    - Leads filed: `project_step_entered` step `leads` entered in the period.
    - Inspections: `project_step_entered` step `inspection`.
    - Proposals sent: `estimate_version.issued_at` in the period.
    - Agreements signed: `agreement.executed_at` in the period.
    - Installs: `project_step_entered` step `install`.
    - Follow-up calls: `call_activity.at` in the period.
    - Sales' own figures:
      - jobs they sold or are accountable for (step rows, agreements);
      - `issued_by` (proposals);
      - `by_user_id` (calls).
  - **Who sees productivity.**
    - Owner, Admin and Project manager: company counts.
    - Sales: company counts and "Yours".
    - General contractor: company counts (plan :279, "Productivity without money").
    - Crew have no Dashboard.
  - **"Now 10:12" (open item A25b owns).** Re-pin `design/canvas/v1/Artboard-brj7.dc.html` under A25a's conditions:
    - The week agenda's marker text becomes a whole-text-node hole (`pgNowMark`).
    - The rule `.sv-agnow span` becomes `.sv-agnow > span`, so it styles the pill but not a hole's wrapper. Pixels are unchanged: the pill is the only direct-child span.
    - The design logic returns "Now 10:12" exactly.
    - The guard in `tests/unit/repin-text-nodes.test.ts` covers the new hole.
    - The live bag fills the marker from the company-local clock, after mount only.
  - **Clock banner (open item A25b owns): stays off (`pgClockBanner: null`) and passes to A26.** A26 builds the cross-job clocks (Paperwork dates) the banner shows. Its literal runs (" Mon 2:10 pm · ", " Tue 11:59 pm") sit under `.sv-leg span`, which would also need the same selector change. Record this as a dated line.
  - **Team Hub and leads map.** Team Hub keys stay empty, the design's first-use state; A44b wires it. The leads map stays as A25a left it; A41 wires it. The test asserts both.
  - **Tests.** `tests/integration/a25b-dashboard.test.ts`, `tests/unit/dashboard-bag.test.ts` and `dashboard-parity.test.ts` are extended. `tests/e2e/a25a-dashboard.spec.ts` gains the schedule and productivity cards.
- Out:
  - The Calendar screen itself (A22's page half).
  - Approvals and Paperwork dates (A26).
  - Team Hub data (A44b) and the leads map data (A41).
  - Revenue and summed money.

## Context pointers
- Plan: `docs/plan/rooftec-app-plan.md:1594-1599` (A25b); :279 (General contractor reads productivity without money); :730.
- Pattern: A25a. `app/pages/dashboard/{bag.ts,cards.ts,Dashboard.tsx}`, `server/dashboard-cards.ts`, `docs/changes/2026-12-09-a25a-dashboard.md`, `docs/tasks/A25a.md`.
- The bag's stubs: `app/pages/dashboard/bag.ts:192-210`.
- The generated page: `app/ui/generated/_pages/Artboard-brj7.tsx`:
  - schedule at :88-115;
  - week agenda and the "Now 10:12" literal at :384-392;
  - productivity at :476-499.
- Legacy logic, `app/ui/legacy/Artboard-brj7.logic.ts`:
  - week and items: :89, :108, :127-156, :304-313;
  - productivity: :169-176, :312, :317;
  - Team Hub: :165-168, :232-234, :330-334.
- A22 feed (`server/tools/calendar.ts`):
  - the feed: `feed()` :156;
  - the range cap: `rangeOf` :142-150, 62 days;
  - the response: :251;
  - the gate: :419, `calendar.read`;
  - job scoping: :102-103.
  - Test: `tests/integration/a22-calendar.test.ts`.
- Data:
  - `project_step_entered`: `db/migrations/040_job_numbers_steps.sql:62`, written by `server/steps.ts:26`.
  - `estimate_version.issued_at` and `issued_by`: `014_deliveries_links_quote_guard.sql:548`.
  - `agreement.executed_at`: `013_agreements.sql:276`.
  - `call_activity`: `002_leads_projects.sql:195`.
- Tests that pin today's values:
  - `tests/unit/dashboard-parity.test.ts:76-96`;
  - `tests/unit/dashboard-bag.test.ts:65-67, :163-189`;
  - the pixel case `dashboard-week-1440x900`.

## Constraints
- **No design text on the live page.** The re-pin meets A25a's conditions:
  - holes are whole text nodes, and no page-CSS rule reaches a hole's wrapper;
  - the design logic returns the old strings exactly;
  - only `Artboard-brj7.dc.html`'s pin hash changes;
  - a same-Chromium before and after screenshot diff of every Dashboard case comes before the first push;
  - the CI pixel gate and canvas checks are green on the same head.
- **Unknown is not zero.** A count the person may not read is withheld, not 0. An unavailable feed is not "Nothing scheduled". No money on these cards.
- **No dependencies, no migration.** No new dependencies. No migration is expected; this lane's block is 064–069.
- **Docs.** Change note `docs/changes/2026-12-10-a25b-dashboard.md`; record `docs/tasks/A25b.md`.

## Acceptance checks
- [ ] `npm run typecheck`, `npm test`, `words:check`, `port:check`, `port:verify-canvas`, `secrets:check`, `constants:check`, `licenses:check`, and `npm run build && npm run draft:check:prod` exit 0.
- [ ] `tests/integration/a25b-dashboard.test.ts`:
  - productivity counts on seeded synthetic rows, for this month and last month, in the company's time zone;
  - Sales' own figures;
  - the General contractor gets counts with no money;
  - another company never counts;
  - the A15 and A16a sweeps still pass.
- [ ] A unit test shows the schedule rows equal A22's feed events for the same range (the bag fed a feed body), with today's rows and the week's days.
- [ ] Signed in as the Owner, `/` shows today's schedule and the week from seeded calendar entries, and the productivity counts. No design sample name, time or count appears, and the week marker shows the real time after mount (end-to-end).
- [ ] The pixel gate and canvas checks are green on the same head. The full database and end-to-end suites pass in CI.

## Open questions
- None blocking. Readings to record with dates: what each productivity row counts; Sales' "own"; the clock banner passing to A26.

## Plan state (2026-12-10)
- **Plan gate:** passed (advisor, 2026-12-10) with the changes below. Tickets run in this order: (1) a spike on the "Now 10:12" re-pin; (2) the server productivity route; (3) the bag (schedule and productivity) with its parity test; (4) end-to-end.
- **Deviation:** the productivity route goes in `server/dashboard-cards.ts`, beside A25a's `/home/*` routes. The plan names `server/dashboard.ts`, which does not exist.
- **Spike rule:**
  - Changing a design CSS selector (`.sv-agnow span` to `.sv-agnow > span`) is a decision of its own, dated 2026-12-10, coordinator. It goes beyond A25a's hole conditions.
  - First confirm in the canvas render that the hole's wrapper sits inside `span.sv-tab`.
  - Then run the gate's own runner on `dashboard-week-1440x900` against the committed golden, as well as the before and after diff.
  - If any pixel differs, stop with no second attempt. The bag then emits no `isNow` row, and the marker becomes an open item.
- **Verify each productivity source read-only before building.** A row with no honest source shows as unavailable.
  - Step rows: decide whether `recordStep` writes again on re-entry. Count distinct jobs that entered the step in the period. Note whether older jobs have rows.
  - Exclude soft-deleted jobs.
  - Proposals sent and agreements signed: count root versions only (`amends_id is null`); change orders are not proposals. Check the agreement table the same way.
  - Follow-up calls: confirm `call_activity` holds follow-up calls, not only lead-encounter calls. Otherwise name the row's real meaning or mark it unavailable.
  - Sales' own: reuse `isOwnJob` (`server/job-scope.ts`), not a new predicate.
  - Month boundary: test a row at 11:30 pm company time on the last day of last month.
  - Field names stay clear of the A15 sweep's `AMOUNT_KEY`. Check whether A16a's `totals(handler)` rule applies to company-wide counts.
- **Schedule mapping rules (readings, 2026-12-10):**
  - The feed's clock `chips` show as all-day rows on their day.
  - `undated` events are left off the Dashboard; the Calendar shows them.
  - An event with no `startTime` is an all-day row, never at 12:00 or at the top of the grid.
  - Multi-day entries appear on every day they span.
  - Cancelled or declined `state` entries are not shown.
  - The day grid covers 8 am to 6 pm, widened to include the earliest and latest timed event of the day and the current hour.
  - The week runs Monday to Sunday, in the company's time zone, as on the Calendar (A22). Check A22's week start and follow it.
  - The bag imports the feed's type from `server/tools/calendar.ts` (type only), so a shape change breaks typecheck.
- **Clock banner:** the reason it stays off is the literal runs under `.sv-leg span`; A22's feed already returns clock chips. Update `docs/tasks/A25a.md:65` and A26's plan row so A26 owns it. The report lists it first under open items.
