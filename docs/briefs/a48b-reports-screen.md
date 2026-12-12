# Brief: A48b, Reports: the screen

Project: Rooftec
Tier guess: L (money figures and company totals on screen, by role and the revenue switch)
Skill stack (DYT Brain, Skill stacks): Screen build

## Goal
`/reports` in the real app draws the design's `Reports` board (`design/canvas/v1/Reports.dc.html`, generated `app/ui/generated/_pages/Reports.tsx`) from live data, for the Owner and an Admin, with no totals row while the revenue switch is off.

## Why
Plan A48b (`docs/plan/rooftec-app-plan.md:1839-1844`): ports `Reports`; the Reports logic rewritten and its legacy file deleted; files `app/pages/reports/` and the kept export flow; tests "no totals row without the switch; Owner only"; done when `Reports` meets "screen done" (`:1124`). A48a part 1 merged in PR 156 (`server/reports.ts`); A26 (paperwork dates) is on main.

## The pattern (A45's: `docs/briefs/a45-customers-screen.md`, A21's change note)
- A thin route `app/routes/reports.tsx` (the page's stylesheets as the sample loads them), registered in `app/routes.ts`; the page `app/pages/reports/ReportsPage.tsx`; one client `client.ts`; a pure values builder `values.ts`; a parity test against the design logic (`app/ui/legacy/Reports.logic.ts`) for the keys the page fills.
- `app/shell/links.ts`: `Reports` joins `REPLACED` (the sidebar's Reports reaches `/reports`, not `/planned/productivity`).
- Parts with no server source are off and draw no sample rows; parts the markup draws unconditionally with no live meaning are hidden by their place in the markup, never by label or text (the Spanish walker rewrites both).
- Hide by place; mark user text `data-sh-nw`; English and Español word rows for every new line; ignore stale loads; a failed read never draws as empty; unknown draws "unknown", never $0.

## Sections and their sources (recon 2026-12-12)
| Design section | Source | A48b |
|---|---|---|
| Paperwork dates | `GET /api/home/paperwork` (A26) | live |
| Receivables by job | `GET /api/receivables/by-job` | live; the total row only when the answer carries `outstandingTotal` |
| Unpaid invoices by age | `GET /api/receivables/unpaid-by-age` | live (counts) |
| Margin by job | `GET /api/margin/by-job` | live (unknown with its reason) |
| Speed and quality report | `GET /api/timers/by-job` | live for the two timers; the other W1 measures off |
| Export for the CPA | `GET /api/reports/cpa-export.csv?from&to` | live; a 403 `revenue_totals_off` is said, not hidden |
| Exports | the records export (`server/export.ts`, the kept export flow) and `GET /api/index/:tab.csv` | live where a route exists |
| Show revenue totals | `GET/PUT /api/company/revenue-switch` (A16a) | live (Owner/Admin) |
| Quotes accepted of quotes approved, Retired jobs by reason, Leads and jobs by source (W8) | none yet | see the plan-gate question |
| Door counts (W8) | A42's canvass results | off unless a route exists |
| Paperwork fix log, Enter baseline, Record a review result | A48a part 2 (no migration number) | off |

## Decisions (engine lane, 2026-12-12, recommended option, for Carson to overrule)
- **Who sees the page:** Owner/Admin (the Reports area is `owner: do`, every other role none, `access.generated.ts:182`). Another role reaching `/reports` gets the app's refusal panel, not an empty board. A stored Payments Read does not open the page; the page reads what each route answers.
- **Totals:** a totals row draws only from a company-total key in the answer (`outstandingTotal…`); with the switch off it is absent, never $0 and never computed in the client.
- **Legacy file:** deleted when the page is live, as the plan says, unless a guard or the sample still imports it; then the deviation is recorded (as A45 did).
- **No re-pin** unless a guard forces one; then A21's rules.

## Plan-gate closures (engine lane, 2026-12-12, after the advisor's plan gate; recommended option, for Carson to overrule)
- **Roles.** The design draws the Owner's full board, a Sales board with Paperwork dates (no amounts) and every other section reading "Owner only", and the permission panel for the General contractor (`Reports.logic.ts:19-21`); plan :302 says "Nothing: the permission panel"; a Reports level is storable as Read for Sales, the Project manager and the General contractor (`packages/domain/src/access.ts:128`) and opens no server action. Reading: Owner/Admin get the full board. Another role with no Reports level gets the permission panel (as the Pipeline page draws on a 403). Another role with a stored Reports Read gets the design's Sales board: Paperwork dates as `/api/home/paperwork` answers that role (amount-free), and each other section says "Owner only", decided by that section's own route answering 403, never by a role name in the client. The page learns the Reports level from `GET /api/me/access` (add `may.reports` there if it is absent, from the area level, tested).
- **W8 counts are not in this PR** (quotes accepted of approved per person and source, retired jobs by reason, leads and jobs by source, door counts): engine routes with per-person rules and their own review. Their sections stay off; open item, and a separate engine PR is offered to the coordinator.
- **Export flow:** the Reports board's Exports section calls the existing records export (`POST /api/exports`, `server/api.ts:466`) and the list CSVs (`/api/index/:tab.csv`). The map's button stays (maps lane's file). `t9-export` gains a case driven from `/reports`.
- **Totals rows:** the receivables total row draws only from `outstandingTotal` in the answer; the unpaid-by-age total row (`pgAgeTot`) is a count sum of the buckets the server answered (counts, not money; allowed); there is no margin total; any other total row the markup draws is hidden by place.
- **Per-section failure:** a 403 or failed read is said in its own section ("Owner only" for 403, an error line otherwise), never drawn as empty. The CPA download is fetched (not a plain link) so `revenue_totals_off` is shown.
- **Sample text:** the generated page holds "Carson DeYoung edited it at 10:09 am." (`_pages/Reports.tsx:1293,1403,1470`); hidden by place or filled live; a static-render test proves no sample string reaches the live page.
- **Client bundle:** `routes/reports` joins the crew and link pages' forbidden list (`tests/unit/client-bundle.test.ts:252`).
- **Deviation (as A45):** the parity test needs the design logic, so `app/ui/legacy/Reports.logic.ts` stays; `Reports` joins `REPLACED` now; `REWRITTEN`, the legacy delete and "screen done" wait for A48a part 2 and the W8 counts (their sections are off). Said in the PR and the report.
- **Review:** one review round and one fix round (CURRENT_STATE, screen tasks); the reviewer reads roles first.

## Tickets (draft; the plan gate settles them)
| Ticket | Goal | Owned files | Check |
|---|---|---|---|
| T1 values | the pure builder and the parity test | `app/pages/reports/values.ts`, `tests/unit/reports-values.test.ts`, `tests/unit/reports-parity.test.ts` | those tests |
| T2 page | route, page, client, links, words, export section, `may.reports`, bundle guard, e2e | `app/routes/reports.tsx`, `app/routes.ts`, `app/pages/reports/ReportsPage.tsx`, `client.ts`, `app/shell/links.ts`, `app/words/*`, `tests/e2e/a48b-reports.spec.ts` | typecheck, unit, the e2e spec, `words:check`, `port:check` |

## Acceptance checks
- [ ] `npm run typecheck`, `npm test`, `words:check`, `port:check`, `secrets:check`, `licenses:check`, `constants:check`.
- [ ] e2e: the Owner opens `/reports` from the sidebar; receivables, ages, margin ("unknown"), timers and paperwork dates draw from a seeded job; no totals row and the CPA export refused while the switch is off; after turning the switch on, the totals row and the CSV download; five roles with the switch off and on (W3): Owner/Admin full; Sales, Project manager and General contractor with no Reports level get the permission panel, and with a stored Reports Read the Sales board; Crew refused.
- [ ] CI: pixel gate, canvas checks and integration green on one head; the `reports-*` pictures unchanged.

## Where the build left the closures (engine lane, 2026-12-12, at the done gate; for Carson to overrule)
- **The reduced board is decided by `may.reports`** (the server's answer on `/api/me/access`: full, read or none), not by each section's 403: `/api/timers/by-job` answers 200 for Sales, so a 403 would not have hidden it. Still no role name in the client.
- **A Reports Read shows no timers.** The design's Sales board draws the person's own first replies; the timers route lists every job's minutes, not one person's own, so the section reads "Owner only" until a per-person answer exists (open item).
- **No revenue-switch control on Reports.** The design's Reports board draws none; the switch stays in Settings (A16a). The table's "Show revenue totals: live" means the page obeys it.
- **The page opens by address.** No sidebar item or live Dashboard link reaches `/reports` yet (open item); the e2e opens it by address.
- **From/To and the list CSVs** sit in a block the design does not draw (A48a dropped the CPA basis; the design's period sheet has no From and To). Open item.
