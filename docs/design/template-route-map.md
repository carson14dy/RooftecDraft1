# Template route map

This file maps Carson's 27 Cream templates (2026-11-08) to app routes. For each page it says what exists, which plan task backs the rest, and what the restyle pull request does with it. The look itself is in [design-system.md](design-system.md).

**Status (2026-11-08):** the session head's decisions on the design lead's questions are applied here. The four screens built from existing data (Pipeline list, Project overview, Settings hub, New project) are approved; T14 merged before the restyle, so its Payments page is restyled to template 17 and the overview's Payments tile is live (Owner/Admin only, no figure). Every new route is registered in `app/routes.ts` by stage 0.

The restyle pull request (PR) has three actions:
- **Restyle now:** the screen exists. The PR changes its look to the template's, keeping its routes, API calls, wording rules, headings and test ids.
- **Build now from existing data:** a small new screen that uses only existing API reads and writes. It adds no table, endpoint or rule. Each one was approved by the session head on 2026-11-08.
- **Planned:** not built. The nav item, where there is one, leads to the shared "Planned" page (design-system.md 4.3). Nothing in the PR draws its template.
- **Leave out:** no entry anywhere until Carson asks.

## The 27 pages

| # | Template | App route | Exists today | Backed by | Restyle PR |
|---|---|---|---|---|---|
| 1 | Dashboard | `/` (proposed; today `home.tsx` is a welcome panel) | Appointments, next actions and due dates in data (T7); no dashboard screen | Not a named task. Drive time and routing are not in the plan and would need a paid or licensed service | **Planned.** `/` sends a signed-in Owner/Admin to `/pipeline`, an Estimator to `/map` and a signed-out visitor to `/sign-in`. Crew still goes to `/crew` |
| 2 | Pipeline | `/pipeline` (new) | `GET /api/projects` returns open Projects with address, accountable person, next action and due date; `GET /api/projects/:id` returns stage statuses | A18/S13 and the plan's Leads and Projects screens. A board is post-pilot ("no configurable boards", plan row on post-pilot lead tools) | **Build now from existing data:** the "All projects" list only. Each row shows the address, next action and due date ("unknown" when missing) and lead source, and opens `/projects/:id`. Stage and the person's name are not in the list response; they appear only if an existing read gives them without one request per row (no new endpoint in this PR). The Board tab, the stat counts ("Needs attention" has no defined rule) and the later-stage strip are left out |
| 3 | Maps | `/map` | `map.tsx`, `MapView`, `PropertyPanel`, `NewLeadForm` (T6, T7) | T6 | **Restyle now.** Search row, results list with selected card, map canvas, summary bar, hint line. The real canvas shows OpenFreeMap; the template's empty canvas is the sources-down state. "Satellite" is left out (no licensed source loaded; NAIP comes with T16). "Screening range" is left out (T11 pricing screen is not a map feature) |
| 4 | Property record | `/properties/:id` | `property.tsx` with roof history, sources, evidence, structures and projects (T6, migration 004) | T6 | **Restyle now.** Breadcrumb "Maps / Property record", fact cards (Roof age unknown with its reason; evidence count; project count), the history timeline, the evidence card, the related-projects card, and the weather notice. The "Example property" badge is left out |
| 5 | Calendar | `/calendar` | `appointment` and `delivery` tables; no screen | Install scheduling is T15 (A14/P16); calendar sync is post-pilot (S10) | **Planned** |
| 6 | Planner | `/planner` | Nothing: no task, time-block or capacity model | Not in the plan | **Planned**, marked "Not in the plan: Carson decides" |
| 7 | Aerial imagery | `/projects/:id/aerial` or `/aerial` | `source_definition`, `source_record` | T16 (internal draft panel; NAIP 2023 only; no drone source; no drawing tools named) | **Planned** |
| 8 | Documents | `/documents` | Quote versions (T12), agreement documents (T13), payment documents (T14, no UI) | Cross-project list is not a named task | **Planned** |
| 9 | Productivity | `/productivity` | Stale price flag, photo sync state, holds and stage statuses exist; no roll-up | T17 (pilot report from stored events); Stage D reporting is post-pilot | **Planned** |
| 10 | Project overview | `/projects/:id` (new) | `GET /api/projects/:id` (stages, accountable person, next action, due date, appointments, contacts); the measurements, quote and agreement screens | T7 data; the hub is presentation over it | **Build now from existing data** (recommended). Title block, stage tracker from stored stage statuses, three summary cards (current stage, next action, accountable person), workspace tiles for Measurements, Quote, Agreement and Payments (Payments for Owner/Admin, with no figure; Inspection, Materials, Production and Closeout show as "Planned" tiles), and the Physical work / Paperwork / Balance trio reading "Not recorded" with "T15"; the Balance chip shows no amount. Recent activity, payment path and "Open contractor guide" are left out |
| 11 | Inspection | `/projects/:id/inspection` | Photos with stage and section (T8); no checklist table or route | The plan's one fixed inspection checklist (S5/P14, Pilot) is not assigned to a task | **Planned** (a Planned tile on the overview). The plan's checklist lines govern: layers, decking, ventilation, flashing, gutters, access |
| 12 | Measurements | `/projects/:id/measurements` | `project-measurements.tsx` with `MeasureForm`, `SectionsTable`, `TakeoffTable`, `TwoModePanel`, `PricingPanel`, `WarningsSummary` (T11) | T11 | **Restyle now.** Address row, sections table with source and review chips, takeoff cards, the warnings as caution and hard-block notices, the pricing readiness bar with the disabled action and its reason. The mode tiles show only the entry modes T11 already has (its two-mode entry). "Aerial draft" is a Planned tile (T16), and "Imported report" is left out (C3). The Review checklist rail is left out unless it is built from the existing warnings |
| 13 | Quote | `/projects/:id/quote` | `project-quote.tsx` with `VersionList`, `VersionDetail`, `VersionActions`, `PrepareForm`; PDF (T12) | T12 | **Restyle now.** Title block with the PDF and approval actions, the draft table, the owner-only internal-cost fold (Owner/Admin and granted Estimator only), version history with state chips. The right-hand guide and checklist cards are left out (no backing). There is no "Send" wording beyond the existing delivery states |
| 14 | Agreement | `/projects/:id/agreement` | `project-agreement.tsx` with `AgreementPanel`, `ClockPanel`, `HoldActions`, `IdentityForm`, `PrepareForm`, `SendForm`, `SignersPanel`, `ExecutePanel`, `CancellationForm`, `DeliveriesLog` (T13) | T13 | **Restyle now.** Two-column layout. The order-hold card (lock tile, "On hold" chip, key-value rows with constant IDs, disabled release with its reason) goes on the right with the evidence and delivery log. Identity, clocks, signers and execution keep their panels in the left column. The document-skeleton preview is left out; the real document list stays |
| 15 | Prepare materials | `/projects/:id/materials` | Takeoff (T11), pricebook (T11), order gate (T13); no pick list, purchase, receipt or return tables | T15 and the materials rows | **Planned** |
| 16 | Production and changes | `/projects/:id/production` | Nothing for work orders, crew acceptance, schedule entries or change orders | T15 | **Planned** |
| 17 | Money ledger | `/projects/:id/payments` | `project-payments.tsx` and `components/payments/*` (T14, merged): the manual ledger, schedule, documents, waiting events, work days and the lien deadline; Owner/Admin only | T14 | **Restyle now** (approved addition). Owner/Admin only; every money state its own figure, nothing summed across states, unknowns named |
| 18 | Pricebook | `/pricebook` | `pricebook.tsx`: observed prices, stale and unavailable marks, refresh attempts, source and checked date (T11) | T11 | **Restyle now.** Breadcrumb "Settings / Pricebook", title with "+ Add product" for Owner/Admin, the product table with status chips (Stale shows "Marked stale", or "Unknown (MAT-7)" for age), and price history beside the edit form. Category tiles appear only if the existing data has categories. An Estimator without the grant sees state words, not prices. No "+ Project" in the header |
| 19 | Crew view | `/crew` | `crew.tsx`: jobs, required photos per roof section, the queue with Queued/Uploading/Failed/Synced and Retry, offline shell (T8) | T8 | **Restyle now.** Crew shell, job list with selected card, offline notice, photo queue table with state chips, "Capture photo". Left out: the "Before work" checklist, "Report a blocked task" and "Add note" (no backing; T15), and Before/In progress/After slots (the app's slots are required photos per roof section). Phone-first stacking stays |
| 20 | Settings | `/settings` (new) | Company name (`GET /api/company`), backup notice, export (Owner/Admin), roles and the D8 grant in `/api/me` | T4/T9 back the parts; no task names the screens | **Build now from existing data** (recommended, small). A hub with three tiles: Company (display name, read-only; legal identity shows "Not completed" and links to the Agreement identity form), Pricebook (live), Backup and export (Owner/Admin: the existing export and backup notice). Team and permissions shows as a Planned tile. No new editable fields |
| 21 | Welcome / sign-in | `/sign-in` | `sign-in.tsx`: email, password, busy state, error, invite hint, no public sign-up (T4) | T4 | **Restyle now.** Two columns at desktop (brand column with headline and three benefit rows, sign-in card), one column on phones. Adds a "Show" password toggle (presentation only). "Forgot password?" becomes the plain line "Forgot your password? Ask your workspace owner for a new set-password link." No reset flow is added. "Plan the day" is reworded to a feature that exists, or Carson decides |
| 22 | Password setup | `/set-password` | `set-password.tsx`: token, new password, again, saved state, error; `minLength` 8 | T4 | **Restyle now.** Slim top bar, card with lock tile, live checklist ("At least 8 characters", "Passwords match"), "Back to sign in" link. One state at a time; the "Alternate states" sheet does not ship. Role badge and company name only if the existing token response carries them. Expired-invitation text only if the server already returns a distinct error |
| 23 | Customer document | `/l` | `link.tsx`: simulated banner, consent, document list, typed name, simulated signature, no shell (T13) | T13 | **Restyle now.** Logo header, the sand "Simulated signing · Not legal e-sign" banner, document card, review card with consent and typed name. The existing order of steps stays (consent before the typed name). "Document help" is left out (no destination). Version number and "pending counsel" come from the data |
| 24 | Closeout and warranty | `/projects/:id/closeout` | Photos and the document store; nothing for punch items, certificate or warranty | T15 (A21/S9/S40/S41); warranty years are Carson's (decision row 14) | **Planned** |
| 25 | Contractor and estimate guide | `/guide` | Nothing | Not in the plan | **Leave out.** Carson decides. Its "Before sharing" ticks would need a computed readiness check |
| 26 | States and collapsed navigation | No route: a pattern sheet | Map-unavailable fallback (T6), offline queue (T8), permission redirects, "Loading..." text | T6, T8 | **Restyle now** as components: the collapsible sidebar with "Show navigation", and the `StatePanel` and field-error patterns used on the pages above. Not a page |
| 27 | New project | `/projects/new` (new) | `POST /api/projects` (idempotent, duplicate warnings, lead source, accountable person, next action and due date), `NewLeadForm` on the map | T7 | **Build now from existing data** (recommended). The "+ Project" target. Source tiles: "Search address" and "Existing property" use the existing geocode and property reads; "Add manually" is the existing pin entry. Fields are the ones `NewLeadForm` already sends, shown as Project owner (accountable person), Next action and Due, Lead source. Duplicate warnings show as the caution box. "Save draft" is left out: the plan has no draft Project. The disabled Create button carries its reason |

Pages restyled now: 3, 4, 12, 13, 14, 17, 18, 19, 21, 22, 23 and the page 26 patterns.

Built now from existing data (approved 2026-11-08): 2 (list only), 10, 20 and 27.

Planned: 1, 5, 6, 7, 8, 9, 11, 15, 16 and 24.

Left out: 25.

## Review fixes (2026-11-08)

The review of the restyle found these; the fixes keep every rule word, route and test hook.

**The Estimator's screens.** The project list and the project overview are Owner/Admin only on the server (`project.read`), so:
- sign-in and `/` send an Estimator to Maps, Crew to `/crew` and the Owner/Admin to the Pipeline;
- the sidebar's Pipeline item is a muted line with an "Owner/Admin" chip for the Estimator, not a link (all nine items still show);
- "+ Project", the Overview tab and the Pipeline and project breadcrumbs show only for the Owner/Admin; for the Estimator the crumbs are plain text.

**Page titles now follow the templates:** "Projects at a glance" (2), "Company & workspace" under a Settings crumb (20), "Create a project" with "Pipeline / Create project" (27), and the sign-in headline "Your workday, organized." with "Projects, plans and paperwork in one place." (21). The header's `where` names and the document titles are unchanged.

**Added from the templates:** the Takeoff cards on Measurements (12: Eaves, Rakes, Ridge, Valleys, each "Unknown" with "Not entered" when a value is missing); the two columns of the customer document page from 861 px (23, consent first in reading order); the "Balance and closeout are separate" notice on Payments, with "Record a payment" in the ledger card's header (17); the account chip (above); "Capture photo" on the crew page (19).

**Left out, with the reason:**
- Template 10's "Before the next step" rail (Verify pitch, Review takeoff, Confirm pricebook sources): a computed readiness check is a new rule; the measurements page's readiness bar already says what blocks pricing.
- Template 17's Payment path, Payment evidence and Source links: no stored data backs them.
- Template 4's "Overview | Roof History" tabs and its "Maps / Property record" crumb: the property page shows both in one page, and the crumb names the address.
- Template 3's "Search" button and the "Layers / Street" toolbar: the saved-property search filters as you type, and only the one street style is loaded.
- Template 20's "Workspace readiness" and "Role permissions" cards: no read backs a readiness score, and the roles are fixed in permissions.md with no editing screen.
- Template 2's house icon in the breadcrumb.

## The sidebar after the restyle PR

| # | Item | State | Goes to |
|---|---|---|---|
| 1 | Dashboard | Planned | `/planned/dashboard` |
| 2 | Pipeline | **Live** | `/pipeline` (selected on every `/projects/...` page) |
| 3 | Maps | **Live** | `/map` (selected on `/properties/:id`) |
| 4 | Calendar | Planned | `/planned/calendar` (T15 scheduling; sync post-pilot) |
| 5 | Planner | Planned | `/planned/planner` ("Not in the plan: Carson decides") |
| 6 | Aerial Imagery | Planned | `/planned/aerial` (T16) |
| 7 | Documents | Planned | `/planned/documents` |
| 8 | Productivity | Planned | `/planned/productivity` (T17) |
| 9 | Settings | **Live** | `/settings` (selected on `/pricebook`) |

Then, under a divider:
- Account opens a small menu with the signed-in role (`GET /api/me` carries no name). It is not a page yet. At desktop width it is the header's account chip beside "+ Project" (the role and a chevron, no initials); the phone sheet keeps it here (review F15).
- Export records and photos is shown to Owner/Admin only.
- Sign out.

**The old nav items move:**
- "Map and properties" becomes Maps.
- "Pricebook" moves under Settings.
- "Crew view" leaves the office nav. Owner/Admin can still open `/crew`, from a link on the Settings hub and the project's crew panel. Today's Shell already sends Crew there.

**Planned items (decision 4, 2026-11-08):**
- All nine show, so the shell matches Carson's design.
- The six unbuilt items are muted, with a "Planned" chip.
- Each one leads to one honest page, `/planned/<item>`, that names its task from the fixed list in `app/components/Planned.tsx`.

It never leads to an empty feature that looks finished: no mock data, no empty board and no dead control. Carson can ask to hide them.

**Release freeze (W2/R7).** No pilot job is between Agreement and Closeout today. If one starts before the PR merges, the PR waits.

## Inventory of the templates (2026-11-08)

Carson sent 27 pages in two variants. The Cream variant is design draft 1. The repository keeps reduced JPEG copies of the Cream pages (1200 px wide) in [templates/cream/](templates/cream/), with the same numbering. The full-size PNGs and the Blue variant stay out of the repository; their names and SHA-256 hashes are recorded here so the originals can be matched later. Every number, name, date and address in the templates is example data.

| # | Title | Copy in the repository | Original (Cream PNG) | SHA-256 of the original |
|---|---|---|---|---|
| 1 | Dashboard | [`01-Dashboard-Cream.jpg`](templates/cream/01-Dashboard-Cream.jpg) | `01-Dashboard-Cream.png` | `2089aa262ae65767529c9de6a57411e4ee6654a7e5edc2f0193ee91f690a56a8` |
| 2 | Pipeline | [`02-Pipeline-Cream.jpg`](templates/cream/02-Pipeline-Cream.jpg) | `02-Pipeline-Cream.png` | `f2ddf2a5781aaab41418b08b6546ba5ba1a7d7d966507736bfdde620129a28be` |
| 3 | Maps | [`03-Maps-Cream.jpg`](templates/cream/03-Maps-Cream.jpg) | `03-Maps-Cream.png` | `223120279efffbc3cb1fb57ebe25bdb5e637b78b0c9ba4b3d4a1d5b30ef4f6b0` |
| 4 | Property Record | [`04-Property-Record-Cream.jpg`](templates/cream/04-Property-Record-Cream.jpg) | `04-Property-Record-Cream.png` | `369156fe307926edc03ebc900b9630fe16c5d3d0745d2d5fbf2c69723337c81a` |
| 5 | Calendar | [`05-Calendar-Cream.jpg`](templates/cream/05-Calendar-Cream.jpg) | `05-Calendar-Cream.png` | `c7789eb9ee37ea86f9703b8982fc568ea84875cfa2bc2d8fde7f833f8a38b485` |
| 6 | Planner | [`06-Planner-Cream.jpg`](templates/cream/06-Planner-Cream.jpg) | `06-Planner-Cream.png` | `eb46b1fbff8b77269edbf9dbf88c845916c3e2843a8edc7fc0603e2a240f34e2` |
| 7 | Aerial Imagery | [`07-Aerial-Imagery-Cream.jpg`](templates/cream/07-Aerial-Imagery-Cream.jpg) | `07-Aerial-Imagery-Cream.png` | `377bd79fe017ecd934ab488de03301d42f4ef8dbda3d89739066ff9c2ae81bc0` |
| 8 | Documents | [`08-Documents-Cream.jpg`](templates/cream/08-Documents-Cream.jpg) | `08-Documents-Cream.png` | `dcde89a9c5b875bd4b3983f7ec554998c86bc4a75799f93b38300cc6de865d0d` |
| 9 | Productivity | [`09-Productivity-Cream.jpg`](templates/cream/09-Productivity-Cream.jpg) | `09-Productivity-Cream.png` | `33627145e0bded876a310fb7784dca852c1ec48a24118afdadec828fab4713ac` |
| 10 | Project Overview | [`10-Project-Overview-Cream.jpg`](templates/cream/10-Project-Overview-Cream.jpg) | `10-Project-Overview-Cream.png` | `d4c5d163039072a21325b87bd2c5f4214ddeeefdc9f24432a4a721cdf5d88344` |
| 11 | Inspection | [`11-Inspection-Cream.jpg`](templates/cream/11-Inspection-Cream.jpg) | `11-Inspection-Cream.png` | `ac5ed28afbd301d31366d208d01a9d045003df9f20daa5f398f04254ad49ab67` |
| 12 | Measurements | [`12-Measurements-Cream.jpg`](templates/cream/12-Measurements-Cream.jpg) | `12-Measurements-Cream.png` | `93414a577b07194b57942830b4a65355bc798f18b4b9d82101fdf563c24f61f1` |
| 13 | Quote Estimate Guide | [`13-Quote-Estimate-Guide-Cream.jpg`](templates/cream/13-Quote-Estimate-Guide-Cream.jpg) | `13-Quote-Estimate-Guide-Cream.png` | `b481a90d2b430084fc4c677769de29921179389b6eb13bd82133b4d41b08f26a` |
| 14 | Agreement | [`14-Agreement-Cream.jpg`](templates/cream/14-Agreement-Cream.jpg) | `14-Agreement-Cream.png` | `0bf36deee6a46b0c10f459af0fcd2a53b13f364600177b89d03e3ff12800172f` |
| 15 | Prepare Materials | [`15-Prepare-Materials-Cream.jpg`](templates/cream/15-Prepare-Materials-Cream.jpg) | `15-Prepare-Materials-Cream.png` | `ec19fa7c69aa95fc88ad38bed3c56079472459f57d07d63d6ebbdec67de38b6b` |
| 16 | Production Changes | [`16-Production-Changes-Cream.jpg`](templates/cream/16-Production-Changes-Cream.jpg) | `16-Production-Changes-Cream.png` | `e37c5e21fbe0b37de58cc0a887ee22ac96409a40a35d7bd4809d8dd00c03165a` |
| 17 | Money Ledger | [`17-Money-Ledger-Cream.jpg`](templates/cream/17-Money-Ledger-Cream.jpg) | `17-Money-Ledger-Cream.png` | `b8a1feaecc213e4f23ab260d528a8529cc8975e3239b69b41f4a0a25b3328b89` |
| 18 | Pricebook | [`18-Pricebook-Cream.jpg`](templates/cream/18-Pricebook-Cream.jpg) | `18-Pricebook-Cream.png` | `6a29382a556991aa80d5ef89b7c1331dd1628709a4bf699ca75ff0e941c4f39a` |
| 19 | Crew View | [`19-Crew-View-Cream.jpg`](templates/cream/19-Crew-View-Cream.jpg) | `19-Crew-View-Cream.png` | `862aaa3f6590f2ea8e499c5408febb668f1df1ab48210641c8e4bd83545ef0b6` |
| 20 | Settings | [`20-Settings-Cream.jpg`](templates/cream/20-Settings-Cream.jpg) | `20-Settings-Cream.png` | `af20c7fbbbdd569bba4879042d89daae8e35110983b6ec9a03d8f156e5ff3cd7` |
| 21 | Welcome Sign In | [`21-Welcome-Sign-In-Cream.jpg`](templates/cream/21-Welcome-Sign-In-Cream.jpg) | `21-Welcome-Sign-In-Cream.png` | `1cca10ccd8c77317df48d80f14a78a444d808e0f47600c00f0ac28090c93ee59` |
| 22 | Password Setup | [`22-Password-Setup-Cream.jpg`](templates/cream/22-Password-Setup-Cream.jpg) | `22-Password-Setup-Cream.png` | `63333190ae02a0ef4d725aebe6b5ee764d4930620d3b6c36392ee271c3973195` |
| 23 | Customer Document | [`23-Customer-Document-Cream.jpg`](templates/cream/23-Customer-Document-Cream.jpg) | `23-Customer-Document-Cream.png` | `a361a25fb692edc1081d893f359c0bdf53a5f5834a88fc9a5db16100a647dadc` |
| 24 | Closeout Warranty | [`24-Closeout-Warranty-Cream.jpg`](templates/cream/24-Closeout-Warranty-Cream.jpg) | `24-Closeout-Warranty-Cream.png` | `ce332bc38df89562929c30f0cd2219b19c32a0fe86b2a283e475fd1a845be27e` |
| 25 | Contractor Estimate Guide | [`25-Contractor-Estimate-Guide-Cream.jpg`](templates/cream/25-Contractor-Estimate-Guide-Cream.jpg) | `25-Contractor-Estimate-Guide-Cream.png` | `fbbd29c434957151b3fd2716a2c074003603aed0927b5d62a592affd2a61555e` |
| 26 | States Collapsed Navigation | [`26-States-Collapsed-Navigation-Cream.jpg`](templates/cream/26-States-Collapsed-Navigation-Cream.jpg) | `26-States-Collapsed-Navigation-Cream.png` | `cd66dd3528be2cbaec0a97d65c86f82567f65d8f6b31dc7f8abc492ba1f502f5` |
| 27 | New Project | [`27-New-Project-Cream.jpg`](templates/cream/27-New-Project-Cream.jpg) | `27-New-Project-Cream.png` | `961f666017f10d4c64da03da886a8dd648f76e6113380b7e5bb794c8c6dff770` |

### The Blue variant (not used; decision 3)

The Blue variant (accent `#064cff`) is used nowhere in the app. Recorded by name and hash only.

| # | Original (Blue PNG) | SHA-256 |
|---|---|---|
| 1 | `01-Dashboard-Blue.png` | `faea49ff402b062201435abb6053c2d8624eac73a91f73677fe47bb4e5d98b7d` |
| 2 | `02-Pipeline-Blue.png` | `29833a43e673ed4632c7dfb288ef3eb08699d78b9ffabfc66e1b6360a666a40d` |
| 3 | `03-Maps-Blue.png` | `d74556e8c03d30ff973404e39b26570792c84c73eecbddfe9efc92d451bcc741` |
| 4 | `04-Property-Record-Blue.png` | `98fcbf1653b37a6de2b09967d9d447ae0d805621a0910b6f71ab00f97e7ae789` |
| 5 | `05-Calendar-Blue.png` | `6f54d1eb56e6fba9a3a0afd78abf6d8eb753502631f392b8922594c9c4b0a11e` |
| 6 | `06-Planner-Blue.png` | `639ca4e7f861e31c747393ce3b10e9b12aa7a33e0bda18fae8e6f0ad1d05c08e` |
| 7 | `07-Aerial-Imagery-Blue.png` | `9da3cf1848c43b9ded3a5d0fd9b54e09d876741c2dcc219fe11d37acac33f019` |
| 8 | `08-Documents-Blue.png` | `4483d2ecf87efbd0f94af7a0c3e016b128fcbd5b7d7749c70635b81454d952b2` |
| 9 | `09-Productivity-Blue.png` | `d81a17dbf9040a9d009727a21a2f6cb31450e5b91636cbb9a019b30fba29bda8` |
| 10 | `10-Project-Overview-Blue.png` | `6cf26807fd82df27200edd9ca41a7016bd9ce9204cf069ab0771a2457e493c83` |
| 11 | `11-Inspection-Blue.png` | `44518831f4782b7c6d200ddcdaa94bdae8d4eb5f1f14bd65300026a04ebeee5a` |
| 12 | `12-Measurements-Blue.png` | `fe0bedaf371d86470d94b5c1bbecf28df8601181a493e13fda49b1f38cdfb554` |
| 13 | `13-Quote-Estimate-Guide-Blue.png` | `de9c7922aac7667e5fefa966f07937fa46095b40e5da0e4bb85f14910de8c54a` |
| 14 | `14-Agreement-Blue.png` | `ec3e4dd90cf9e65a7480b225844accb0ac264f559cf494e75b06bd5d7edb3c52` |
| 15 | `15-Prepare-Materials-Blue.png` | `79aeedac03745718a3a14c77632ac657b9af75f14898bc6380e79bdcd39940fe` |
| 16 | `16-Production-Changes-Blue.png` | `5c027e3f78681d0700f0bdc8ba65fa9040e358d6ee4d62ac21c2e60981f9b92e` |
| 17 | `17-Money-Ledger-Blue.png` | `6702ccb355058f2bcd362492b79fa8e40214a9af27bcd67b2ff5a37a68beb0f0` |
| 18 | `18-Pricebook-Blue.png` | `d1aee987e36ad8e106256f9a2bf4bfb9693b6858d7329de9e144a43a458799cf` |
| 19 | `19-Crew-View-Blue.png` | `52670202622c3dd867483d9b8ceb4cf0702562b5ae17476138337ee6df378342` |
| 20 | `20-Settings-Blue.png` | `163a4d9ed7857f583596fb00dd88fa2d519d7675b11116a2443afb55e150a906` |
| 21 | `21-Welcome-Sign-In-Blue.png` | `ec647cefa3104c200655ba3817554d30ce9aa077cfefc2f4f0cd130f06bedcc4` |
| 22 | `22-Password-Setup-Blue.png` | `6aaa52cce685a1f2356750bb1edf56ac1e9cefa04ddfb0c79069db54b141bfde` |
| 23 | `23-Customer-Document-Blue.png` | `b4ea4819a12d3b2922e4fd9c4d2b5df3dccd1876c7c3cfef8cd247b8b7fad575` |
| 24 | `24-Closeout-Warranty-Blue.png` | `865f624a386a4df845df4c217522dc28c6abbc18870ba79145a6f643b4c1f6f2` |
| 25 | `25-Contractor-Estimate-Guide-Blue.png` | `6dfedbb935870e7293df6e7cb6e2223bf0d4f03c6041a2cffc4312a1caacdf07` |
| 26 | `26-States-Collapsed-Navigation-Blue.png` | `0bf8cc888518dcc605fd934fa8d2b964b24388c1ca7a122f45812485c930627d` |
| 27 | `27-New-Project-Blue.png` | `636c806cb2269bc7f1c577e38d33837c22fea7a2563c16479ad2ef039a15422f` |
