# Brief: A48b follow-up, the Reports board draws the W8 counts

Project: Rooftec
Tier: M (a screen change on a live page; no money; the routes' role rule is the server's) with the advisor's done gate, one review round and one fix round (CURRENT_STATE, screen tasks)
Skill stack (DYT Brain, Skill stacks): Screen build

## Goal
On `/reports`, the Speed and quality section's three count parts that A48b left off (leads by source, quotes accepted of quotes approved, retired jobs by reason) draw from the W8 routes merged in PR 167 (`GET /api/counts/sources`, `/api/counts/quotes`, `/api/counts/retired`, `server/count-reports.ts`).

## Why
A48b (PR 161) kept these parts off because no route answered them (`app/pages/reports/values.ts:129` `REPORTS_UNDRAWN`; open item "A48b (screen, 2026-12-12)"). PR 167 added the routes. The engine lane's queue (2026-12-12): no unheld, unblocked plan row exists (A39, A40, A44, A46 wait under Owner first; A38b (online payments) is built against a stand-in service but is a payment task whose lane is for the coordinator to say; A50 is the settings lane's), so the lane finishes its own A48 rows.

## Decisions (engine lane, 2026-12-12, recommended option, for Carson to overrule)
- **Who:** only the full board (`may.reports` full: the Owner and an Admin) reads the three routes; a Reports Read keeps "Owner only" for the section with no request, as today. A 403 or failed read of one route is said in its own part, never drawn as empty, as the page's other parts do.
- **Values:** the design logic's keys (`app/ui/legacy/Reports.logic.ts:260-279`): `pgSources` and `pgSourcesN` from `/counts/sources` (`leads` per source, every lead received; the design draws leads only, so `jobs` is not drawn unless the markup has a place for it), `pgAcc` (By person, By lead source) and `pgAccAll` from `/counts/quotes` (approved, accepted, share as the server words it), `pgRet` and `pgRetN` from `/counts/retired`. Source and reason labels in English and Español from the word files (the Settings lists' words where they exist). Person names are user text (`data-sh-nw`).
- **Period:** the board has no period control yet (the header's period button is off); the routes are read for all time. A period control is an open item.
- **Links:** the design's per-source link to `Index.dc.html#tab=jobs&source=…` goes to the live Index (`/index?tab=jobs` with its source filter if the A47 Index screen reads one; otherwise the link is off by place). The `aria` text follows the design's wording with live numbers.
- **No ranking:** rows keep the server's order.
- **No re-pin** unless a guard forces one (then A21's rules).

## Scope
- In: `app/pages/reports/values.ts`, `client.ts`, `ReportsPage.tsx` (the three reads, the values, removing the three parts from `REPORTS_UNDRAWN`), word rows, `tests/unit/reports-values.test.ts`, `tests/unit/reports-parity.test.ts` (the new keys), `tests/e2e/a48b-reports.spec.ts` (the Owner sees seeded counts in the three parts; a Reports Read sees "Owner only"; with the switch on and off nothing changes, as they are counts). Records: task record `docs/tasks/A48b-w8.md`, change note, CURRENT_STATE line, open items (A48b's "Sections off" line).
- Out: door counts (A42), the fix log, baseline and review results (A48a part 2), a period control.

## Acceptance checks
- [ ] `npm run typecheck`, `npm test`, `words:check`, `port:check`, `secrets:check`.
- [ ] e2e `a48b-reports` and `t9-export` pass; CI pixel gate and canvas checks green (the `reports-*` pictures unchanged).

## Where the build left the decisions (engine lane, 2026-12-12, at the done gate; for Carson to overrule)
- A refused or failed read is said in a line under the board naming the part, with Retry for a failure; the part's own table is hidden. The part's heading stays (open item: a line under its own heading would read better).
- The period reads "All time"; the routes are read with no period.
- The design's sample sentence in the sources part ("12 Opportunity Leads") is hidden by place; jobs per source are not drawn (the markup has no place for them).
- The pixel gate and canvas checks do not run for a live page under `app/pages/` (`scripts/ci-changes.mjs:80-95`: they test the sample build); the end-to-end spec proves the parts draw.
