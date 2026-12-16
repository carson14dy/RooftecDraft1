# Sample 4: the front half of the Owner's job flow, walked start to finish

Lane sample 4, started by the coordinator for Carson DeYoung on 2026-12-15 (Carson, 2026-12-15: "generate all of information the app will need for each step and test it from start to finish. and fix issues throughout the entire process"). Standing instruction: "just do recommended". Sample 5 walks the back half (materials to warranty).

| Field | Value |
|---|---|
| Task and approval | Sample 4 walk, approved by Carson's 2026-12-15 instruction above (relayed by the coordinator) |
| Goal | Walk canvass, lead, property and roof history, inspection, measurements (Roof Layer Studio import of `fixtures/sample-missoula/house/sample-house.rooftec.json`), quote, approval, agreement and deposit as the Owner on a Missoula, MT company; fix what is broken, one PR per fix; one Playwright walk |
| Files | `tests/e2e/sample-walk-front.spec.ts`, this record; fixes in their own PRs (below) |
| Effort | Tier S fixes done directly; tier M fixes through builders (Lead visit sheets, Lead roof history, two re-pins) |
| Checks | See "Checks" below |
| Wall clock | 2026-12-15 from 22:05 UTC (session start) to the final report; the end time is in the final report |
| Provider wait, user wait | not measured |
| Cost | $0 (no paid service; CI minutes on the existing budget) |

## How it was walked

- A local build of main (`aa82341`, then later heads) on PostgreSQL 18 with PostGIS 3.7.0 (the `ops/postgis` image), a company bootstrapped with one area: Missoula, MT, America/Denver (`node server/cli.js bootstrap … --area "Missoula, MT" …`). Every screen as the Owner in Chromium (Playwright scripts, 1440 x 900, the canvass phone at 390 x 844), with each page's console errors and HTTP 4xx/5xx recorded.
- Synthetic people ("Pat Sample", "Robin Sample", 406-555-01xx) and "Sample Ct" addresses. Sample 2's sample job (PR 277) landed on main during the lane: the spec keeps its own fresh lead for the steps that create (canvass, lead, inspection, studio import, quote) and walks the sample job (409 Woodford St, P-90001, quote v1 waiting for approval) from Settings' Add through approval, acceptance and the held deposit to Remove.
- Not reachable from this sandbox, so not app bugs: the map tiles (OpenFreeMap), the Census address search (the sheet offers "Use … as typed"), and the City of Missoula permit layer (the permit lookup was not walked live).

## What the walk found

| # | Issue | Where | State |
|---|---|---|---|
| 1 | Every job tab's breadcrumb read "P-10011234 Sample Ct" (the space before the address was dropped by the inline-flex link) | `app/shell/ProjectFrame.tsx` | Fixed by sample 5's PR 280 (the same fix; this lane's PR 281 was closed as its duplicate) |
| 2 | The frame's sub line read "Source: Neighbor of rooftec job" on Measure, Quote, Agreement and the other tabs (the Lead page said "Neighbor of a Rooftec job"); Other showed "Other", not the typed name | `app/pages/project/overview/data.ts` | Fixed, PR 283 |
| 3 | The Agreement tab of a Missoula job with no agreement read "Times are local time (America/Chicago)" | `app/pages/project/agreement/bag.ts`, `executed.ts` | Fixed, PR 284 (display only) |
| 4 | The first Roof Layer Studio import on a job with no structure: "Choose the structure these lines belong to first." over an empty list, with no way on | `app/routes/project-studio-import.tsx` | Fixed, PR 286 |
| 5 | The Lead page's Roof history card drew its heading and nothing else (never filled) | `app/pages/project/lead/bag.ts` | Fixed, PR 288 |
| 6 | Lead page "Book visit", "Reschedule…" and "Cancel visit…" answer "This sheet is not built yet. Nothing was changed." (the writes and server routes exist) | `app/pages/project/lead/Lead.tsx:86` | Fixed, PR 291 (one hand-written sheet; no end time or visit kind) |
| 7 | Lead page "Times are Central. Business minutes count Mon to Fri 8:00 to 5:30 and Sat 9:00 to 5:00." is typed by the design, while the times are drawn in the job's zone (Mountain) and business minutes use the company's zone and its own business hours | generated `Project-Lead.tsx:185` | Fixed, PR 293 (re-pin; names the job's zone and says business minutes use the company's hours and zone) |
| 8 | After acceptance, the locked Measure table says "measured on the roof" for every section, also a Roof Layer Studio total | generated `Project-Measure.tsx:93-100` | Fixed, PR 294 (re-pin; the locked read now sends the pinned area's method) |
| 9 | Quote "Prepare version" answered 500 after a Roof Layer Studio confirm | `packages/domain/src/canonical.ts` | Already fixed by PR 278 (merged during the walk); skipped |
| 10 | **The inspection cannot get a photo.** The Measure tab's "Add photo" lists only synced photos ("Photos are taken in the phone view"); `/crew` sends the Owner to the Dashboard or Production. Sample 5's PR 289 (merged) adds upload on the Overview's Photos tab, but a job in Leads opens the Lead page in place of the Overview, so the upload is not reached during the inspection (checked live, 2026-12-15) | Measure tab, `/projects/:id` in Leads, `/crew` | **Left: top open item.** Recommended: an "Add photos" link from the inspection to the Overview's Photos tab that does not redirect, or the same upload in the job's photo picker (photo-contract.md); tier M |
| 11 | **The agreement and the deposit cannot be finished for a Montana job.** Prepare is held ("Montana rules not set yet", `rule_set_unknown`, A60c) and Payments says "Payments are recorded once the agreement is executed." No screen sets MTR-1 to MTR-5 | Agreement, Payments | **Left by rule** (the agreement gate is unchanged). Needs MTR-1 to MTR-5 from Carson and counsel |
| 12 | A finding has two kinds only, "Pre-existing damage" and "Access limitation": storm (hail, wind) damage cannot be recorded as such (schema check `inspection_finding.kind`) | Measure tab, Add a finding | **Left: question for Carson** (schema and product rule; the walk used Pre-existing damage with a note) |
| 13 | The New lead sheet says "Unticked means unknown, not no.", but with May call ticked and May text unticked the Lead page shows "May text: no · recorded by …": one consent stamp per contact point turns every unticked box on that point into a recorded "no" | `contact_point` (one `consent_recorded_at` for three channels), `lead/bag.ts:251` | **Left: tier L** (consent and schema). Recommended: a stamp per channel, so an unticked box stays unknown. Text still treats unknown as no, so nothing is sent wrongly |
| 14 | A Missoula-only company still runs on America/Chicago: the Dashboard, Pipeline and Canvass headers say "Central", the canvass phone says "Times are Central.", the Log call sheet's field is "Time, Central"; bootstrap `--area` does not set the company zone | `company.time_zone` | **Left: question for Carson** (company zone, CLK-1 and the SQL triggers, A60c open item). Recommended: the Owner sets the company zone to Mountain once Montana is the main market |
| 15 | The quote's customer copy prints "Taxes and the contractor's excise: pending CPA review" on a Montana job, and the Agreement tab lists "State excise license" and "Rules pack v0.1": South Dakota terms | quote template, Agreement tab | **Left: question for Carson and the CPA** (wording; no rule changed) |
| 16 | The Roof Layer Studio import page has no Spanish rows | `app/routes/project-studio-import.tsx` | Left (smaller gap; PR 286 adds the one row its new link needs) |
| 17 | The Measure tab names "Carson" in its setting chips and "Carson decides what happens next." (the Quote tab says "the Owner or an Admin") | `measure/bag.ts:420-422, 457`, `sheets.ts:404` | Left: true for Carson's own app; the crew phone has the same words (another lane's files) |
| 18 | The New lead Due field shows "today" as a placeholder but refuses an empty field ("Enter when it is due."); typing "today" works | New lead sheet | Left (small) |
| 19 | The property page lists the job as "replacement" and "due 2026-12-15" (other pages: "Replacement", "Dec 15, 2026") | `app/pages/property/PropertyPage.tsx` | Left (small) |
| 20 | Lead page "Text" and "Do not contact…" also answer "This sheet is not built yet." | `Lead.tsx:86` | Left (outward contact; not in this lane's fixes) |
| 21 | The Owner's Sample job page says "The sample job is in your account: 90001"; every other page writes the job as "P-90001" | `/account/practice-job` (sample 2) | Left (small; sample 2's page) |

## Not walked

- The agreement's Prepare, execution and the deposit screens (only their held states, since a Montana job is held; a Sioux Falls-rules job was not walked).
- Español on any screen; the office screens at 390 px (only the canvass phone was walked at 390 px).
- The inspection checklist's answers (OK / Issue) and the property page's "+ Add an entry" (the roof history card was checked empty).
- The live City of Missoula permit lookup (no network to the City from this sandbox); Text and Do not contact on the Lead page (still unbuilt, issue 20).

## The walk spec

`tests/e2e/sample-walk-front.spec.ts` walks the steps in order on its own Missoula company and checks each screen: canvass phone (two doors, No answer and Interested, as the Owner with his own peddler licence), New lead with its source, the Lead page (source, crumb, consent, a logged call, the visit booked, moved and cancelled in Mountain time, "Times are Mountain.", the empty roof history), the property page (roof age unknown), the inspection (structure, section, checklist, a finding; photos held, issue 10), the sample house's studio file (preview, save, confirm 6 lines, 27.04 squares), quote version 1 from the constants (PRC-3 unset: "Total: not set", never $0), the Owner's typed-price approval (valid-until 30 days out) and the acceptance, the locked table's "Studio model total", the agreement held for Montana in the job's zone (the preview route answers 409 `rule_set_unknown`), and the deposit held; then step 10 adds sample 2's job from the Sample job page, checks its Lead page, hail finding and measurements, approves a typed price and records acceptance, sees the agreement and deposit held, and removes it. No step may crash a page or answer 500.

## Checks

- `npx playwright test tests/e2e/sample-walk-front.spec.ts` on main (with 280, 283, 288 and 289 merged) plus PRs 284, 286, 291, 293 and 294: 9 passed (10.1 s), 2026-12-15 23:50 UTC.
- The same spec with step 10 on main after every fix merged (sample 2's job included): 10 passed (13.9 s), 2026-12-16 00:40 UTC.
- Reviews: PR 291 and PR 294 by the reviewer agent, both pass (nits only; 294's should-fix, more integration cases, added).
- Each fix PR lists its own unit tests, typecheck and secret scan; CI runs the full suites.
- Rev 17 exit lines: none touched by this record.

## Open questions for Carson

1. Issue 10: give the inspection (a job in Leads) its own way to the photo upload (recommended), or open the Overview for a job in Leads?
2. Issue 11: the Montana rules MTR-1 to MTR-5 (with counsel), so a Missoula job's agreement and deposit can be walked.
3. Issue 12: should a finding have a storm-damage kind (hail, wind)?
4. Issue 13: a consent stamp per channel (recommended), so an unticked box stays unknown.
5. Issue 14: set the company's zone to Mountain.
6. Issue 15: Montana wording for the quote's tax line and the agreement's licence lines (CPA, counsel).
