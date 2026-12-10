# 2026-12-10: A25b, the Dashboard's schedule and productivity

## Scope (coordinator, plan gate advisor 2026-12-10; Carson's standing approval 2026-11-06)

- **Schedule card and week agenda** read A22's `GET /api/tools/calendar` for the week. All-day, multi-day ("Day 2 of 3") and clock-chip rows sit in the all-day row. Cancelled, declined and undated events are left off. An event with no start time is never placed at 12:00. A missing end time makes a one-hour row. The grid runs 8 to 18, widened to the day's events and, on today, to the current hour. The Now marker shows only after mount. A failed feed is never "Nothing scheduled".
- **Week runs Sunday to Saturday.** This departs from the brief's "Monday to Sunday": A22 has no page half yet, its business-hours input is Sunday-first (`server/tools/calendar.ts:642`), and the design, the rail (`app/shell/popups/live.ts:61`) and A25a are Sunday-first.
- **Productivity card:** `GET /api/home/productivity` (`server/dashboard-cards.ts`; the plan names `server/dashboard.ts`, which does not exist). Six rows in order (leads, inspections, proposals, agreements, installs, calls), each with this month so far and last month, plus the period `{thisStart, thisEnd, lastStart, lastEnd, dayOfMonth, daysInMonth}`. Sales also get `mine`. Gate: `project.read`, like the other `/home` routes, so Owner/Admin, Project manager, Sales and the General contractor (through the pipeline area) get it; Crew gets 403. No money.
- **Month bounds** are in the company's `time_zone`, half-open. Explicit `company_id` predicates sit beside RLS. Soft-deleted jobs are excluded.
- **Page:** `app/pages/dashboard/` (`schedule.ts`, `productivity.ts`, `bag.ts`, `cards.ts`, `Dashboard.tsx`); calendar type exports in `server/tools/calendar.ts`.
- **Team Hub (A44b) and the leads map (A41) are unchanged**, asserted by a unit test.
- **Re-pin:** `design/canvas/v1/Artboard-brj7.dc.html`. The week agenda's marker text is the whole-text-node hole `pgNowMark` inside `span.sv-tab`, and the selector `.sv-agnow span` becomes `.sv-agnow > span`, because the hole's wrapper (`ol.sv-ag > li.sv-agnow > span.sv-tab > span.sc-interp`) would otherwise be styled. Pin `9d892e2f` to `ca2f3f97`; the 50 golden-manifest entries carry the new hash. No picture changed (see Checks). This selector change goes beyond A25a's hole conditions and is recorded as its own decision.
- **Clock banner stays off** (`pgClockBanner` null). It passes to A26: its literal runs " Mon 2:10 pm · " and " Tue 11:59 pm" sit under `.sv-leg span`, and A22's feed already returns clock chips.

## Decisions (dated readings, coordinator, standing rule "take the recommended option", 2026-12-10; for Carson to overrule)

- **Leads filed** = jobs created (`project.created_at`) in the period. The brief first said "leads entered"; `created_at` is what "filed" means and every job has it.
- **Inspections and Installs** = distinct jobs that entered that step in the period (`project_step_entered`). A re-entry counts once.
- **Proposals sent** = root estimate versions (`amends_id` is null) issued in the period. Change orders are not proposals.
- **Agreements signed** = agreements with `executed_at` in the period on a root version, including ones cancelled later, because `executed_at` is kept on cancel (reviewer finding; test added).
- **Calls logged** = every call logged on a job (`call_activity` has no purpose column). The design's "Follow-up calls" is labelled "Calls logged".
- **Sales' own** = `sold_by` or `accountable_user_id` (`isOwnJob`) for job rows, `issued_by` for proposals, `by_user_id` for calls.
- **Pace** = day of month divided by days in this month. A row whose last-month count is 0 has no pace to match.
- **A missing row shows "–" (unknown), never 0.**

## Not yet built or open

1. Clock banner: to A26 (see Scope).
2. A22's `feed()` builds its events untyped, so the exported `CalendarFeed` types do not catch a server-side shape change. Typing `feed()` needs A22's internals typed; that is A22's page half.
3. The day or week choice is not remembered. The design used `localStorage`; it is skipped so the first render matches the server.
4. Parity does not cover to-do rows, Saturday's grid, or the design's hrefs and badges (listed in the test header).
5. Productivity period text shows beside "cannot be shown" while loading (reviewer NIT).
6. No DST-month or non-Chicago test. The SQL truncates in local time.

## Known limits

- Page text stays English, as on the Dashboard (no words root for page content yet).
- The page does not refetch at midnight, so the pace and the week's marker go stale on a tab left open.

## Checks (local)

| Check | Result |
|---|---|
| `npm run typecheck` | exit 0 |
| `npm test` | 3,615 passed |
| `npm run words:check` | 4,487 keys each |
| `npm run port:check` | 132 match |
| `npm run port:verify-canvas` | exit 0 |
| Unit set for the re-pin and the Dashboard | 122 passed |
| Database: a25b, a25a, a15-sweeps, a16a-visibility | 42 passed |
| Pixels, same Chromium (158), before and after the re-pin, all 50 Dashboard cases | 0 different pixels. `dashboard-gc-1440x900` showed one 1,196-pixel sticky-row raster flake that also differs from itself on one tree; four re-shots on each side gave 0 |
| `dashboard-week-1440x900` against the committed golden | 0 different pixels |
| End-to-end: `tests/e2e/a25b-dashboard.spec.ts` | 2 tests, plus the a25a spec's text fix; full end-to-end suite on the merged tree (main `34291a2`): 162 passed, 1 skipped. The schedule-height assertion fails on the page before the fix (box 65px) and passes after |
| CI pixel gate in the pinned browser image | the deciding check; green on pull request 114's head `cfe5406` (pixel gate 2 of 2, canvas checks 4 of 4, database 3 of 3, end-to-end, sample build smoke) |

Verify again: `npm run typecheck && npm test && npm run port:verify-canvas && npx vitest run tests/integration/a25b-dashboard.test.ts`.

## Commits (branch `claude/a25b-dashboard-schedule`, from `main` `6119d7a`)

`ed0ae98` A27a paper trail; `1e98105` brief and plan state; `496dd48` `GET /api/home/productivity`; `de4ebdf` re-pin of Artboard-brj7 for the week agenda's Now marker; `35612e3` schedule, week agenda and productivity on real data; `6e38605` agreements counted by `executed_at`.

No migration. The licence list is unchanged (no dependencies added).

Record: [docs/tasks/A25b.md](../tasks/A25b.md).

## 2026-12-10: Schedule card height (end-to-end finding)

- **Problem.** On the live page at 1440 px with real, short cards, the schedule box fell to 64 px and showed only "8 am". The design's `.sv-cal` takes its height from the row, and the sample's tall cards stretch that row. The end-to-end test missed it, because `toBeVisible` ignores clipping.
- **First try.** `.sv-cal{min-height:300px}` grew the box, but not its card, so it drew over Productivity. It was dropped.
- **Fix** (decided 2026-12-10, coordinator).
  - Above 1180 px, `.sv-schedc{min-height:390px!important}` overrides the card's inline `min-height:0`. The same declaration is reset to 0 inside the existing ≤1180 block, so no new breakpoint is added.
  - The smallest wide golden Schedule card is 635 px, so the change leaves every golden picture as it was.
- **Re-pin.** The pin moved from `ca2f3f97` to `557cc21c`, and the 50 manifest entries were updated. In the same Chromium, all 50 Dashboard cases differ by 0 pixels. `dashboard-week-1440x900` matches its golden.
- **Tooling.** `docs/tasks/A7a-style-collisions.md` was regenerated with its tool.
- **Test.** The end-to-end test now asserts that a timed row lies inside the box without scrolling. It fails before the fix (65 px) and passes after.
- **Productivity.** When last month is 0, the note reads "None before", which fits. The full sentence stays in the tip.
