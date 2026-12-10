# Brief: A23 screen, Tools: Activity and Website, their rail popups and badges

Project: Rooftec
Tier: L. A screen with the pixel and canvas gates, customer amounts by role in Activity, and the revenue line behind the A16a switch.
Skill stack: Screen build

## Goal
`/tools/inbox` (Activity) and `/tools/stats` (Website) in the real app draw the design's `Tools` board from the A23 engines (`server/tools/activity.ts`, `website.ts`), so all five Tools tabs are live. The rail's Activity (P-13) and Website (P-14) mini popups show the same data. The rail badges count real things: pending booking requests on Calendar, and open inquiries on Website. The old "planned" calendar and planner pages are retired. The sample build draws exactly what it draws now.

## Why
Plan A23 (`docs/plan/rooftec-app-plan.md:1492`). The engines merged in PR 109. The A21 screen (PR 110) and the A22 screen (PR 118) set the page pattern. This branch starts from the A22 screen's head and merges main once PR 118 lands.

## The pattern
- The A21 and A22 screens: `app/pages/tools/values.ts` is a pure builder, `ToolsPage.tsx` and `client.ts` are the page and its client, and `app/routes/tools.tsx` is the route.
- The rail follows `app/shell/rail-cal.ts` and `popups/rail-cal.ts`: a pure function over the answer, read when the popup opens, and stale only on a failed read.
- Hides are by position in the pinned markup, with a browser assertion for each.
- Rights come only from the server. Today and the time zone come only from the server.
- `design/` and `app/ui/generated/` stay untouched, unless a re-pin passes the strike gate.

## Decisions (coordinator, 2026-12-10, recommended readings)
- **Tabs.** `LIVE_TOOLS` becomes all five: cal, notes, tasks, inbox, stats. `NOT_YET` is empty. `app/shell/links.ts` `OLD.Tools` points at `/tools`.
- **Activity filters.**
  - The design's list (`Tools.logic.ts:393`) is mapped to the engine's: cust to customers, appr to approvals, paper to paperwork, need to needs.
  - Mentions is left out: there is no engine for it (A21 deferred mentions).
  - Money and Audit are offered only to the Owner or an Admin, matching the engine's 403.
  - The General contractor gets the design's list for him: all, customers, team and needs.
- **Rows.**
  - A row's `code` and `params` become words in both languages.
  - The amount is shown only from `amountCents`, which only `payment.read` holders receive, in the design's owner title ("Deposit settled · $…"). Everyone else sees "Payment recorded · P-…".
  - The actor's name comes from `actorName`.
  - Paging uses `nextBefore`, through the design's existing control if one exists. Otherwise the first 100 rows are shown, with a count.
- **The row detail panel** (`pgAd*`) shows the row's text and job link. Its actions (Mark done, Send, Approve) have no engine, so they are hidden, and listed for Carson.
- **Needs and Audit.** Needs rows come from `filter=needs`. Audit rows come from `filter=audit`, in the design's audit table shape.
- **Website.**
  - With `firstUse`, the design's "No website is connected." state shows. The figures, charts, funnel, pages, referrers, devices, locations and goals are not drawn, and nothing names a site.
  - With visit rows, the figures come from `visits`. A null sum draws "unknown", never 0.
  - Charts and parts with no engine source (funnel, pages, referrers, devices, locations, goals, the site switcher) are hidden by position.
  - The revenue line shows only when `revenueTotal` is present, and reads "unknown" with its reason word.
  - The inquiry list comes from `inquiries.list`. The address and notes show only when sent. File goes through A19's existing file route for `lead.create` holders. Reply and Handle have no engine, so they are hidden.
- **Badges.**
  - Calendar (`bookings`) counts pending booking requests, for `booking.decide` holders.
  - Website (`siteRequests`) counts open inquiries, for `lead.create` holders.
  - Activity (`drafts`) stays 0: reply drafts have no engine, which is an open item.
  - The counts are read with the shell's existing counts read, so there is no new request per page. If none fits, one small `GET /api/tools/badges` is added to the engine, with a database test.
- **Retiring.**
  - The `calendar` and `planner` items leave `app/components/Planned.tsx`.
  - Every link to `/planned/calendar` or `/planned/planner` goes to `/tools` or `/tools/tasks`.
  - `/planned/calendar` and `/planned/planner` redirect there, so old bookmarks still land.
- **The legacy file.**
  - `app/ui/legacy/Tools.logic.ts` still feeds the sample build and the pixel gate's Tools pictures. No board has yet been moved off its legacy file: `Pipeline.logic.ts` is still on main.
  - So deleting it is NOT in this task. It is listed as an open item and a follow-up task, the board's port to REWRITTEN with the sample build drawn from `values.ts`, because the plan line asks for it.
  - `tests/unit/tools-parity.test.ts` stays.
- **Canvas checks.** `/tools` stays at the canvas gate's current depth ("top", `tests/e2e/canvas-gate/pages.ts:58`). Moving it to full depth waits for the raised visual-job cap noted there. That is an open item.

## Plan gate round 2 (2026-12-10): settled readings, which replace the Decisions above where they differ
- **Scope.** This pull request does not close A23. These plan items stay open, each recorded in the task record as not run:
  - "screen done";
  - deleting `Tools.logic.ts` (a follow-up task, as A27a left `Pipeline.logic.ts` to A27b);
  - the ten canvas checks at full depth on `/tools`;
  - the full seed's visit figures.
- **Ticket 0, the engine.**
  - `GET /api/tools/activity` adds:
    - `timeZone` and `today`, through `companyToday`;
    - `can: { money, audit, filters }`, where `filters` is the list this viewer may use, from `can()` and the stored levels (A22's `canOf` pattern).
  - `GET /api/tools/website` adds `timeZone` and `can: { file }`, which is `lead.create`.
  - The Website list and counts take only `website_form` inquiries. Storm opportunities belong to Opportunity leads, and booking requests to the Calendar.
  - A new `GET /api/tools/badges` answers counts for holders only:
    - `bookings`: pending booking requests, for `booking.decide` holders, otherwise 0;
    - `siteRequests`: open `website_form` inquiries, for `lead.create` holders, otherwise 0.
  - Database tests cover each part, with a stored Tools level and not only roles.
- **Paging.** The engine applies its limit after the visibility filter (`activity.ts:115-131`), so a page is never short while `nextBefore` is set. The page asks for more with `nextBefore`, and draws the empty text only when `nextBefore` is null.
- **Amount title.** For `payment.read` holders the row reads "Payment recorded · $X · P-…". The event does not say which installment, so the title never says "Deposit".
- **Audit** is left off the screen. The engine sends ids and table names, and no words fit them. The Audit filter is not offered, and this is an open item.
- **Website.**
  - The live page draws the design's first-use card ("No website is connected."). `pgSiteOn` is always false, so the figures, charts, funnel, site switcher and the revenue card inside that block are not drawn. Nothing writes visit rows (question 17).
  - Building the figures path is an open item. The revenue line therefore never draws on screen yet; its gate is tested in the engine.
  - The inquiry list (outside `pgSiteOn`, under `pgReady`) draws `website_form` inquiries: empty on the live app. File shows when `can.file` is true.
- **Builder finding (2026-12-10).** The pinned markup draws the Inquiries card inside `pgSiteOn`. With `pgSiteOn` false, the inquiry list is built in the values but not drawn. Without a website, no `website_form` inquiry can exist (question 17), so nothing is lost: `pgSiteOn` stays false, and drawing the list is an open item, by a re-pin or a website.
- **Badges.** Calendar and Website read `GET /api/tools/badges` through the shell's counts (`app/shell/notices.ts`, the `ShellCounts` in `app/shell/bag.ts`). `server/notifications.ts` is not touched.
- **Retiring.**
  - The `calendar` item becomes a redirect to `/tools/cal`, and the `planner` item ("Tasks, time blocks and crew capacity") a redirect to `/tools/tasks`.
  - The nav entry (`app/components/Shell.tsx:60`) and `links.ts:77` point at `/tools`.
- **Rail.** P-13 draws rows from the activity feed, and P-14 the website first-use text. Their markup has no sample literals (`Popups.tsx:292-400`). Reply, Done and View job in P-13 show only where an engine action exists: View job links to the job, and Reply and Done are hidden.

## Tickets (T0 and T1 in parallel, then T2, then T3)
0. **engine (T0):** `server/tools/activity.ts`, `website.ts`, a new badges route in `server/tools/`, `server/api.ts` (registration), `tests/integration/a23-activity.test.ts` and `a23-website.test.ts`.
1. **values:** the Activity and Website keys in `app/pages/tools/values.ts`, `tests/unit/tools-values.test.ts` and `tools-parity.test.ts`. Renders must be empty and filled, as the Owner, Sales and the General contractor, with no sample strings and no amount for non-holders.
2. **live page:**
   - `ToolsPage.tsx`, `client.ts`, `app/routes/tools.tsx`, `app/shell/links.ts`, `app/components/Planned.tsx`, `app/routes/planned.tsx`;
   - the words;
   - the link tests (`tests/unit/shell-links.test.ts`, `tests/e2e/design-cream-shell.spec.ts`);
   - a new `tests/e2e/a23-tools.spec.ts`:
     - the Owner sees a seeded payment row with its amount, and Sales see it without one;
     - the General contractor gets no Money or Audit filter;
     - a needs row appears;
     - the Website first-use state shows with no site named;
     - a seeded inquiry is filed;
     - the hidden items are asserted hidden;
     - the old planned addresses land on Tools.
3. **rail and badges:** P-13 and P-14 through `app/shell/popups/` and the rail hook; the badge counts; a unit test; one e2e case.

## Acceptance checks
- [ ] `npm run typecheck`, `npm test`, `words:check`, `port:check`, `secrets:check`, `licenses:check` and `constants:check` pass.
- [ ] `git diff --stat origin/main -- app/ui/generated design/` is empty. `npm run sample:build` passes.
- [ ] The unit and e2e checks above pass locally before the first push.
- [ ] CI is green on one head: the pixel gate (the `tools-*` and `popup-*` pictures unchanged), the canvas checks and the database tests.

## Open items (not blocking)
- Deleting `Tools.logic.ts` (the plan line): a follow-up task to port the board to REWRITTEN.
- Full-depth canvas checks on `/tools`.
- Mentions.
- Reply drafts (the Activity badge).
- Row detail actions.
- Inquiry Reply and Handle.
- Website parts with no source.
- The engine's open items (website revenue definition, the General contractor's money rows, inquiry text).
