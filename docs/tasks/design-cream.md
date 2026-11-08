# Task record: design draft 1 (Cream), from Carson's templates of 2026-11-08

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | Design draft 1 (Cream): the restyle of every screen to Carson's 27 Rooftec templates (the Cream variant), plus the four small office screens the templates show and the existing reads and writes already allow (the Pipeline list, the Project overview hub, the Settings hub, New project) and the Planned page. Presentation only: no change in `server/`, `db/` or `packages/domain`, no new endpoint, column, migration, rule or editable field |
| Approved | Carson DeYoung, 2026-11-08, on uploading the templates: "This is my design I want for draft 1. Use the Rooftec one." Under the standing approval of 2026-11-06 (work through the tasks without approval stops). The session head's 16 decisions on the design lead's questions (2026-11-08, 01:55 UTC) are listed below for Carson to confirm |
| Goal | The app reads as the templates (structure, the ochre on ivory, the type, Carson's house-and-wordmark logo, the nine-item navigation) while every product-rule string, test hook and behaviour stays as it was; the existing suites pass, a hook changing only with its spec in the same commit and a reason |
| Files | `docs/design/` (tokens.css, tokens.json, design-system.md, template-route-map.md, templates/cream/*.jpg, screens/cream/*.jpg, README.md); `app/styles/*` (app.css split into tokens, components, shell, auth, map, pages, office, crew, measurements, quote, agreement, link, payments); `app/components/Shell.tsx`, `Icon.tsx`, `StatePanel.tsx`, `PageHead.tsx`, `Planned.tsx`, `ExportRecords.tsx`, `ProjectTabs`; `app/routes/pipeline.tsx`, `project.tsx`, `project-new.tsx`, `settings.tsx`, `planned.tsx`, `app/routes.ts`, and every restyled route module and component under `app/`; `app/root.tsx` and `public/manifest.webmanifest` (theme colour, the 800 weight); `tests/e2e/design-cream-shell.spec.ts`, `design-cream-1` to `-8` and the Payments spec, `tests/unit/design-tokens.test.ts`, `design-leftovers.test.ts`; this record, CHANGELOG.md, CURRENT_STATE.md |
| Session | Claude Code, cloud session: https://claude.ai/code/session_01P7Y4wp3c7ywkEoXoJivsPx |
| Model and effort | Claude Code agent workflows under the tiered arrangement Carson set on 2026-11-07 (the session head supervises, checks quality itself and decides the merge; a lead plans the orders and double-checks the work; workers do the orders, two at a time, each with its own dev server and database). Model identifiers are kept out of repository files. Effort: not measured |
| Branch | claude/admiring-volta-gtlk1p, from `f0254c9` (main after PR 20, T14); PR 21 (https://github.com/carson14dy/SiouxFallsApp/pull/21) |
| Commits | `454e6f8` stage 0 (tokens, shell, routes, states); `55507f9` wave 1 (stages 1 to 5); `8eb2372` wave 2 (stages 6, 7, 8 and the Payments page); `6ecea5d` review fixes R2 (measurements and pricebook), `9f04d77` R1 (project tabs, quote, agreement, payments), `4a76701` R3 (the front door, the new screens, forms), `edcba11` R4 (crew, the customer link, the map card), `852f9ec` the lead's own review fixes (the Estimator's shell, the phone sheet, the field widths, the account chip, the manifest, the bundle tests); `8aacbbf` the session head's two fixes from the final check and the viewport switch for the record screenshots; then one commit with these records and the screenshots |

## How it was built

1. **Design planning (2026-11-08, 01:45 to 01:55 UTC):** a design lead read the 27 templates and wrote three files, kept in the session's scratchpad and copied into `docs/design/` where the plan says so: `restyle-plan.md` (stages 0 to 9, what must not change, the Playwright checks per stage, the tests that pin the rules, the records), `template-route-map.md` (what happens to each of the 27 pages and the sidebar, with what is left out and why) and `design-system.md` (tokens, type, components, the words to avoid). The session head answered the lead's questions with the 16 decisions below and three additions (the Payments page restyled too; stage ownership and the stylesheet split; the leftovers test also catches the Blue accent and "Satellite").
2. **Stage 0 (the lead's own work; `454e6f8`):** tokens, the 800 weight, the stylesheet split, the new Shell, the shared components, the routes, the templates copied into the repository, the shell spec and the leftovers test; then an independent checker re-ran every suite, took its own screenshots as Owner and Crew, ran three mutations (a token pair below 4.5:1, a template string in a component, a nav item without aria-current) and passed the stage with four minor gaps (below).
3. **Pages (`55507f9`, `8eb2372`):** the lead wrote nine orders with disjoint files, one port each (3101 to 3108): wave 1 held stages 1 to 5 (sign-in and password pages; map and property; measurements and pricebook; quote and agreement; crew and the money chip classes), wave 2 stages 6 to 8 (the customer document page, the Project overview hub with the tab bar, Pipeline, Settings and New project) and the Payments page. Workers ran two at a time on one working tree, each with its own dev server and database, wrote their own spec file, took screenshots at 390 and 1440 of every state and looked at them. After each wave the lead read every diff against the rules, ran every spec and the whole check list, looked at every screenshot (176 after wave 2, as contact sheets and full size), made its own corrections and did the shared-file items the workers had marked blocked, and committed.
4. **Review:** four lenses (the product rules on screen; accessibility and layout; fidelity to the templates; regressions and test quality), skeptics who had to reproduce each finding above low, one fix wave under the same arrangement, and an independent final checker who re-ran everything on a fresh database and looked at every screenshot. The four lenses filed 40 findings, 36 after merging duplicates: 5 high, 14 medium and 17 low as filed. Each high and medium finding went to a skeptic who had to reproduce it on its own dev server; all 19 were reproduced, though the skeptics read most at a lower severity (the five highs as four mediums and one high; eight mediums as lows). The fixes ran under the tiered arrangement: the lead wrote six orders (five for judgement, one mechanical sweep), the workers reproduced each finding first and fixed it with a check in their own spec file, and the lead re-proved every worker fix failing-first by reverse-applying its diff (26 of 26 review-spec tests red, then green), did the shared-file items itself (the Estimator's shell, the phone sheet's focus, the field widths at 320 px, the placeholder colour, the account chip, the manifest and the bundle tests) and committed. An independent final checker re-ran every suite on a fresh database, compared every screen with its template side by side, confirmed the rules on screen as Owner, Estimator and Crew, and listed nine minor departures, two of them real defects the session head then fixed (below).
5. **The session head's gate:** The session head read the three leads' reports, the 36 findings with their verdicts and fixes, and the final checker's departures; looked at the final screenshots and the checker's side-by-side comparisons itself; fixed the two real departures the checker found, each with a check that failed first (the crew photo bar at 320 px, where the stage select was clipped to "1. Befc", now wraps to two rows; the Planned page's "Back" link leads an Estimator to Maps, not to the Pipeline they are refused); added a viewport-only switch to the design specs' screenshots so the record's images show the sticky bars where a reader sees them; ran every check itself (below); wrote these records; and decided the merge.

## The session head's decisions (2026-11-08; Carson confirms, listed under Open items)

| # | Decision |
|---|---|
| D1 | **Font:** Plus Jakarta Sans stays; the 800 weight is added for the company name and page titles (the same package, no licence change). |
| D2 | **The ochre, split for contrast:** `--accent` #C38A29 for fills and marks, with charcoal text on them; `--accent-ink` #7A4F10 for links, the selected navigation label and chip text. The darker ochre is text only; every fill is Carson's ochre. The templates' ochre text on ivory is 2.6:1, below the 4.5:1 rule, which is why the split exists. |
| D3 | **The Blue variant:** nowhere in the app; recorded by name and date in `template-route-map.md`. |
| D4 | **Planned items:** all nine sidebar items show. The six unbuilt ones (Dashboard, Calendar, Planner, Aerial Imagery, Documents, Productivity) are muted with a "Planned" chip and lead to one honest `/planned/:item` page naming the task (T15, T16, T17, or "Not in the plan: Carson decides"). Carson can ask to hide them. |
| D5 | **The Project overview hub** `/projects/:id` is built from `GET /api/projects/:id` only: the stage tracker, live tiles for Measurements, Quote, Agreement and Payments (no figure), Planned tiles for Inspection, Materials, Production and Closeout, and the Physical work, Paperwork and Balance trio reading "Not recorded" with "T15"; a tab bar on every project page. |
| D6 | **Pipeline** `/pipeline` is the "All projects" list from `GET /api/projects`: no board, no counts, no later-stage strip. It is the office home: `/` sends a signed-in office user to `/pipeline`, Crew to `/crew`, a visitor to `/sign-in`. |
| D7 | **The Settings hub and New project** are built from existing reads and writes; no "Save draft", no new editable field. New project posts the same body as the map's form. |
| D8 | **The stage tracker** takes its labels from `stage_definition` with the "stage names proposed" note; each stage shows its own stored state. |
| D9 | **The bell** is left out. |
| D10 | **The company name** comes only from `GET /api/company`; the hard-coded name in `home.tsx` is gone. |
| D11 | **The password checklist** says "At least 8 characters" (the app's rule) until Carson sets a constant. |
| D12 | **Sign-in** has no "Forgot password?" flow: the owner-reset line instead; the benefit rows describe only what exists. |
| D13 | **The logo:** the house-and-wordmark logo everywhere, as the templates show. The full mountain logo can return on sign-in if Carson prefers. |
| D14 | **The old navigation:** Pricebook moves under Settings; "Crew view" leaves the office navigation and stays reachable for Owner/Admin from the Settings hub and the project's crew panel; Crew members still land on `/crew`. |
| D15 | **The templates in the repository:** the 27 Cream pages as reduced JPEG copies (1200 px wide, 2.8 MB in all) under `docs/design/templates/cream/`, with the inventory (numbers, titles, SHA-256 of the originals) in `template-route-map.md`; the full-size PNGs and the Blue set stay out, their names and hashes recorded. |
| D16 | **The release freeze** (W2/R7) was confirmed at merge time: no pilot job exists. |

## What was built

- **Tokens and type:** `docs/design/tokens.css` and `tokens.json`, mirrored in `app/styles/tokens.css`, hold the Cream values with every old token name kept and new ones for the accent split (`--accent-ink`), focus, the chip radius, the disabled pair and the type steps; body text 16 px; cards 12 px, controls 10 px and chips 8 px radii; the 256 px sidebar and 72 px rail. `design-tokens.test.ts` checks every text-on-background pair the system names (4.5:1, or 3:1 for large text) and that the two token files agree. The theme colour is #FFF4E2 in `root.tsx` and the manifest. The superseded quartzite mock keeps its own token copy so it still renders.
- **The stylesheet split:** `app/styles/app.css` is one entry that imports tokens, components, shell, auth, map, pages, office, crew, measurements, quote, agreement, link and payments, in the old cascade order; a line-multiset comparison against the original found only the rewritten media wrappers, and the production build inlines every import.
- **The Shell:** the 256 px sidebar with the nine items and hand-drawn icons (`Icon.tsx`, inline SVG, no dependency); the six Planned items muted with a chip linking to `/planned/<item>`; `aria-current` per route (Pipeline on `/pipeline` and `/projects/*`, Maps on `/map` and `/properties/*`, Settings on `/settings` and `/pricebook`); the collapse button ("Hide navigation" open, "Show navigation" collapsed, `aria-expanded`, the state remembered in localStorage inside try/catch); Account (the role), Export (Owner/Admin, the same flow, now in `ExportRecords.tsx` and shared with Settings) and Sign out at the bottom; the header with the company name from the record and "+ Project" to `/projects/new`; the phone top bar and sheet (Escape and a link close it, focus returns); the session check, the Crew redirect and the backup notice unchanged; the bare "Loading..." replaced by the loading panel.
- **Shared components:** `StatePanel` (first use, loading, unavailable, offline, permission) with the field-error pattern, `PageHead` (breadcrumb, title, subline, actions), `Planned` (the fixed list naming each item's task), `ProjectTabs`.
- **The pages, stage by stage:**
  - sign-in, set-password and home: the hero and benefit rows from templates 21 and 22; invite-only; the owner-reset line; "At least 8 characters"; `/` redirects by role;
  - map and property (templates 3 and 4): the property results list, the map, the selected-property card, the new-lead sheet; roof age always "Unknown" with its reason; "Open project" for Owner/Admin only;
  - measurements and pricebook (12 and 18): the readiness bar, the sections table with chips, the mode tiles; unknown cells keep LAB-4, PRC-3 and QTY-x; the Estimator sees no price without the grant; the pricebook under Settings;
  - quote and agreement (13 and 14): the version detail, the hold card with its clock facts, the internal fold only when the server sends it; "pending counsel" and every delivery word kept; the hold deadlines read "Unknown until executed (CLK-3/CLK-4)" before the clocks start;
  - crew (19, with 320 px): the job list and job page, the capture bar, the photo counters; the service worker, the IndexedDB queue and every photo hook unchanged; no money, no "+ Project", no bell; the company name from the record, cached offline;
  - the customer document page `/l` (23): the document card, then the consent card and the typed name; the simulated banner, "pending counsel" and "It does not sign the agreement" kept; the frame guard unchanged;
  - the Project overview hub (2, 10) and the tab bar on every project page;
  - Pipeline (2), Settings (26, with Pricebook, Crew view and Backup and export) and New project (20), from existing reads and writes;
  - Payments (17): the money states grid with each figure its own tile and nothing summed, the schedule, the ledger with its row actions as chips, the documents, waiting entries, work days and the refund card; unknowns keep MNY-7, NUM-1 and CLK-9.
- **Design documents:** `docs/design/templates/cream/` (27 reduced JPEGs), `template-route-map.md` (each page's fate plus the inventory with SHA-256 of every Cream and Blue original), `design-system.md`, the rewritten README, and `docs/design/screens/cream/` (one representative state per screen, viewport-sized at 1440 × 900 and 390 × 844 (320 × 568 for the crew job), JPEG quality 78, 38 files and 2.4 MB in all; the full set of 210 captures stays in the session).
- **Tests:** `design-cream-shell.spec.ts` (7 tests: no sideways scroll and 48 px controls at 1440, 390 and 320 on the shell, the placeholders and the Planned page; the nav state on 14 routes; the Planned links; the remembered collapse; the sheet; the 2 px focus outline; Crew sent to `/crew` with no office items), one `design-cream-<stage>.spec.ts` per stage (the stage's checks at 390 and 1440 and the rule-pinning checks of its screens), `design-tokens.test.ts` (every contrast pair) and `design-leftovers.test.ts` (greps `app/` for the template words, the bell markup, the old accent #983e55 and the Blue accent #064cff, with a self-test per pattern). Existing specs changed only where a hook moved, each with its reason in the commit: the smoke test's `/` expectation (the redirect), the design-cream-7 due-date wording, two unit tests that read `payments.css` instead of `app.css`.

## Checks

Final local run by the session head on `8aacbbf` (15:35 to 15:53 UTC), after the final checker's own run on the lead's last commit:

| Check | Result |
|---|---|
| `npm run typecheck` | Passed (react-router typegen and `tsc --noEmit`, Node 26) |
| `npm run build`, then `npm test` | Passed: 1,097 tests, 1 todo (the A3 takeoff), 76 files; including `client-bundle.test.ts` with the review's new crew and `/l` chunk checks, `design-tokens.test.ts` and `design-leftovers.test.ts` |
| `npm run test:integration` (the whole database suite, local PostgreSQL 16 with PostGIS) | Passed: 73 files, 771 tests, 10 min 16 s (15:43 to 15:53 UTC) |
| `npm run test:e2e` on a fresh `rooftec_e2e` (the production build on port 3100), with `DESIGN_SHOTS_DIR` and `DESIGN_SHOTS_FULL=0` | Passed: 136 of 136 in 3.3 min (15:39 to 15:42 UTC); the 210 viewport-sized captures are the source of `docs/design/screens/cream/` |
| `npm run secrets:check` | Passed: 556 files, no credentials |
| `npm run licenses:check` | Passed: THIRD_PARTY_NOTICES.md current, 147 production packages, no copyleft, no new dependency |
| `npm run constants:check` | Passed: both generated files match constants.md (0.5; rules pack 0.1) |
| `git diff --name-only f0254c9 -- server/ db/ packages/domain fixtures/ docs/spec/` | Empty |
| Failing-first for the session head's two fixes | With `crew.css` and `planned.tsx` reverted: the stage select measured 93 px at 320 px against the 240 px the design-cream-5 assertion asks, and the Planned page had no `planned-back` link for the R3 assertion to find (2 failed, 10 passed); with the fixes restored both pass inside the full run |
| The final checker's run before that (on the lead's last commit) | Typecheck, build, `npm test` (1,097), the database suite (73 files, 771 tests), Playwright (135 of 135), secrets, licences and constants all passed; the protected paths' diff was empty; every commit ended with the session line; every screen was compared with its template at 1440 and the phone widths; the rules were confirmed on screen as Owner, Estimator and Crew |
| `npm run stack` | Not run here (no Docker daemon); CI runs it |

## Review findings

The four lenses filed 40 findings; the table has the 36 that remained after merging duplicates. Severities are as filed, with the skeptic's reading where it differs. Every high and medium finding was reproduced; the low ones went to the fixers, who reproduced each first. "R1" to "R6" are the fix orders; "lead" is the review lead's own commit.

| # | Severity | Area | Finding | Verification | Outcome |
|---|---|---|---|---|---|
| F1 | high | ui | Estimator's sign-in and / land on a permission panel (Pipeline is Owner/Admin-only on the server) | reproduced: confirmed, severity read as medium | lead: Shell.tsx: for the Estimator the Pipeline item is a muted span with an 'Owner/Admin' chip instead of a link. All nine items still show and aria-current is kept. '+ Project' shows for the Owner/Admin only. |
| F2 | high | ui | Phone sheet does not contain keyboard focus: Tab moves to controls hidden behind the open sheet | reproduced: confirmed, severity read as medium | lead: The .col column is inert while the sheet is open. My first version broke design-cream-shell's Escape test, because it focused the menu button while the column was still inert. |
| F3 | high | styles | Agreement page scrolls sideways at 320 px: datetime-local fields overflow the column | reproduced: confirmed, severity read as medium | lead: `.field` and `.input` get `min-width: 0` (the inputs reached 328 px in a 320 px view); R1's F3 test, left as fixme until then, now runs. Red first by reverting the change. |
| F4 | high | styles | Input placeholder colour is left to the browser: 4.499:1 on cards, 3.87:1 on the disabled raised fill | reproduced: confirmed, severity read as medium | lead: `.input::placeholder` uses the muted ink at full opacity (4.5:1 on cards) instead of the browser's default. |
| F5 | high | styles | Crew rail logo is stretched to 2.1x its width at 860 px and up | reproduced: confirmed | R4: `.crew-logo` keeps its natural ratio (108 px wide, height auto). Red first: rendered ratio 5.20 against the natural 2.45; asserted at 1440, 860 and 390 (R4 spec, design-cream-5). |
| F6 | medium | ui | Controls shown to the Estimator that can only deny: '+ Project', the Overview tab and the project breadcrumb | reproduced: confirmed, severity read as low | R2: F6 and F1 fixed. The Pipeline and address crumbs carry `to` only for owner_admin. lead: Shell.tsx: for the Estimator the Pipeline item is a muted span with an 'Owner/Admin' chip instead of a link. All nine items still show and aria-current is kept. '+ Project' shows for the Owner/Admin only. |
| F7 | medium | ui | Customer link /l: consent step moved below the documents card, whose locked primary 'View PDF' buttons state no reason | reproduced: confirmed, severity read as low | R4: the consent card comes before the documents card in the markup; while consent is pending the View PDF buttons are secondary, `aria-disabled`, and point at the visible line "Agree to electronic records above to open the documents."; after consent they are primary again. R4 spec. |
| F8 | medium | ui | Field-error pattern is defined in CSS but applied to no field: the one error line is not tied to its inputs | reproduced: confirmed | R3: New project's pin error and set-password's mismatch mark their fields `aria-invalid` and point at the message with `aria-describedby`; the existing red-field rule renders them. R3 spec. |
| F9 | medium | ui | Two h1 headings on /map?new=1: the page title and the New lead form's heading | reproduced: confirmed, severity read as low | R3: the New lead form's heading is an h2 section title. R3 spec. |
| F10 | medium | ui | Project tab row does not scroll a partly visible tab into view on keyboard focus, so the ring is mostly clipped | reproduced: confirmed, severity read as low | R1: the project tab row scrolls the focused tab into view, so the focus ring is whole. R1 spec. |
| F11 | medium | ui | No sidebar item is current on the Planned pages reached from Settings and the project hub | reproduced: confirmed, severity read as low | lead: /planned/team marks Settings current. /planned/inspection, /materials, /production and /closeout mark Pipeline current. |
| F12 | medium | styles | Text below the 13 px floor: 11 px clock lane labels, the 12 px map attribution, and dead 11-12 px .clock-svg rules | reproduced: confirmed, severity read as low | lead: the eight unused `.clock-svg` rules (11 to 12 px) removed; R4: the map attribution reads 13 px (`--fs-floor`); R1: the clock lane labels at the floor. R1 and R4 specs. |
| F13 | medium | ui | Sign-in headline and lede rewritten instead of the template's, with no recorded reason | reproduced: confirmed | R3: the sign-in headline and lede are the template's ("Your workday, organized."). R3 spec. |
| F14 | medium | ui | New-screen page titles differ from the templates' h1 text without a recorded reason | reproduced: confirmed | R3: the h1s read "Projects at a glance", "Company & workspace" and "Create a project", with their crumbs; design-cream-8 changed in four places, each marked "review F14". R3 spec. |
| F15 | medium | ui | Office header has no avatar/account chip; templates and the plan show one on every page | reproduced: confirmed | lead: A details element in the header shows the role and a chevron, with a 48 px target. It opens 'Signed in as' with the role and a Sign out button. |
| F16 | medium | ui | Customer document page stacks its two cards in one 720 px column; template 23 is two columns at desktop | reproduced: confirmed | R4: from 861 px the customer page is two columns (documents left, consent and the typed name right), one column below, with the markup and tab order still consent first; the banner and the failure and loading states span the width. R4 spec. |
| F17 | medium | ui | Measurements page has no takeoff cards; the plan and template 12 name them | reproduced: confirmed | R2: F17 fixed. TakeoffCards sits above the Takeoff table. |
| F18 | medium | ui | Overview hub omits template 10's "Before the next step" rail without recording it | reproduced: confirmed, severity read as low | not fixed: No stored data or existing read backs them, and building them would add a rule. They are recorded as left out with reasons in template-route-map.md. |
| F19 | medium | ui | Payments page drops template 17's right rail and closing notice without a recorded reason | reproduced: confirmed, severity read as low | not fixed: No stored data or existing read backs them, and building them would add a rule. They are recorded as left out with reasons in template-route-map.md. |
| F20 | low | ui | Quote lines header tells an ungranted Estimator that internal figures are 'in the fold below' when no fold renders | low: the fixer reproduced it first | R1: the "internal figures in the fold below" sentence prints only when the fold renders (it printed always; real). R1 spec. |
| F21 | low | ui | Measurements mode tiles say 'N sections priced this way' while counting the area-entry method, including an unpriced section | low: the fixer reproduced it first | R2: F21 fixed. Tile count now says "entered this way". |
| F22 | low | ui | Crew rail marks 'Assigned jobs' current on every view | low: the fixer reproduced it first | R4: the crew rail's hard-coded `aria-current` is gone; R4 and design-cream-5 assert no current anchor in the rail. |
| F23 | low | ui | No h1 on the project hub's denied and not-found states, and no heading on the /l failure state | low: the fixer reproduced it first | R3: F23 reproduced, then fixed. Before the fix the Estimator on /projects/:id and the owner on a missing project had zero h1. R4: F23 fixed. The /l failure state now has exactly one h1, "Your documents", above the role=alert line. |
| F24 | low | styles | Focus ring clipped at the sheet's scroll edge when tabbing to the last visible item | low: the fixer reproduced it first | lead: Added .sidebar { scroll-padding-block: 8px }. Before the fix the ring was clipped on 'Export records and photos' at 390 px and on 'Settings' at 320 px. |
| F25 | low | styles | Map 'Source unavailable' panel at 320 x 568: its actions fall below the card's fold | low: the fixer reproduced it first | R4: the map's source-down card grows with its panel, so Retry and "Use property list" sit inside it at 320 x 568. Red first: Retry's bottom at 775 against the card's 748. R4 spec. |
| F26 | low | ui | Source-unavailable panel swaps the template's title and headline | low: the fixer reproduced it first | R3: the source-down panel names the source in its title and says what failed in its message. R3 spec. |
| F27 | low | ui | Stage tracker lights the segment after a done step, not the line up to the current step | low: the fixer reproduced it first | R3: F27 reproduced, then fixed. The connector into step 'in progress' was grey before the fix. |
| F28 | low | styles | Status chip colours depart from the design system's table (Stale, Unknown, Owner only) | low: the fixer reproduced it first | R2 and R1: the stale chip is the plain pill and the unknown chips the accent pill, as the design system's table says; words and `data-state` unchanged. R2 spec. |
| F29 | low | ui | Page-level loading states are bare text, not the StatePanel loading panel | low: the fixer reproduced it first | R4: F29 fixed. The loading state is now `<StatePanel kind="loading" title="Your documents" headingLevel={1} message="Opening your documents." />`. |
| F30 | low | ui | Project pages carry nav buttons in the title row that duplicate the new tab bar | low: the fixer reproduced it first | lead: npm test failed in t14-payments-entry.test.ts: it still asserted the PaymentsButton wiring that R1 and R2 removed. I deleted PaymentsButton, which nothing used any more. |
| F31 | low | ui | Crew primary button reads "Take photo" where the template and plan say "Capture photo" | low: the fixer reproduced it first | R4: the crew button reads "Capture photo" (the template's and the plan's words); no spec waited on "Take photo"; the design-cream-5 comment updated. |
| F32 | low | ui | Smaller template elements absent with no left-out note (property tabs, map toolbar/search, settings cards) | low: the fixer reproduced it first | not fixed: No stored data or existing read backs them, and building them would add a rule. They are recorded as left out with reasons in template-route-map.md. |
| F33 | low | build | Manifest description types a company name that decision 10 removes from code | low: the fixer reproduced it first | lead: I committed R6's manifest description edit ('Rooftec job files…') and its leftovers-test widening (public/ is scanned, /deyoung/i added). I also fixed the test label's grammar. |
| F34 | low | tests | The plan's rule-pinning client-bundle test for the crew and /l chunks ($ literals, money modules) was not written | low: the fixer reproduced it first | lead: I rebuilt build/client. client-bundle.test.ts now has helpers: readManifest, chunkSet (follows static imports transitively), literals, moneyLeaks and dollarLiterals. Three new tests: (1) neither the crew nor the /l chunk set loads a payments, quote, measurements, agreement, pricebook, project or pipeline route module, or the text markers of the Payments ... |
| F35 | low | tests | T8 offline restart cannot pass on a dev server; T8 was verified only on the lead's production build | low: the fixer reproduced it first | Not a defect: t8-photos' offline restart needs the production bundle, so it fails on a dev server and passes in every full-suite run on the build (the lead's, the final checker's and the session head's). |
| F36 | low | build | Stage-0 commit trailer does not carry the required Co-Authored-By line | low: the fixer reproduced it first | The lead left history alone. Nothing had been pushed yet, so the session head rewrote that one message before the first push (messages only; the diff between the old and the new head is empty), and all nine commits now end with the required lines. |

## Exit lines (docs/spec/README.md IDs)

| ID | Line | Result | Evidence |
|---|---|---|---|
| A.5 | The bounded task spec | Passed | the three plan files and the 16 decisions, then this record |
| C.1 | Existing fixtures re-run unchanged | Passed | `npm test`: no golden value or stamp moved; `npm run constants:check` |
| FX02 | Crew never sees prices | Passed | `tests/unit/client-bundle.test.ts` on the restyled bundle; the crew screens at 320, 390 and 1440 carry no money, no "+ Project" and no office navigation (`design-cream-5.spec.ts`, `design-cream-shell.spec.ts`) |
| F.8 | $0 new spend | Passed | no new dependency (the 800 weight comes from the font package already installed); THIRD_PARTY_NOTICES.md unchanged |
| — | The restyle's own acceptance (restyle-plan.md): no horizontal scroll at 320, 390 and 1440; every control 48 × 48 or larger; 4.5:1 text contrast; a visible focus outline; the nav state per route; the leftovers test; every rule string kept | Passed | the design specs and unit tests named above, and the review's lenses |
| others | | Not run: no server, database, domain or fixture change | |

## Deviations from the plan

**Stage 0 (`454e6f8`):**

- The disabled text colour is #665F53 (5.0:1 on #ECE3D4) instead of the design system's #6F675A (4.4:1), which would have broken the 4.5:1 rule; recorded in `tokens.json` and `design-system.md`.
- The placeholder pages said "No project list yet", "No overview yet" and so on, not "No projects yet": projects may exist.
- The collapse button is "Hide navigation" while open and "Show navigation" while collapsed, with `aria-expanded`; the plan named only the collapsed state.
- Account lives in the sidebar as a menu showing the role; there is no header avatar, because `GET /api/me` returns no name and no new field is allowed.
- Two T14 unit tests now read `app/styles/payments.css` instead of `app.css` (the split moved the rules; the assertions are unchanged).
- The commit carries a co-author line other than the one the orders asked for; see Open items.

**Wave 1 (`55507f9`):**

- One spec per stage (`design-cream-1` to `-5`) instead of one `design-cream.spec.ts`, so the workers' files did not overlap.
- The quote's chip stays "Approved" (pinned by `t12-quote.spec.ts`), with a visible line beside it, "Approved by Owner/Admin: name, date", instead of the template's chip text.
- The crew button keeps its words "Take photo" (existing hooks and the T8 flows), with an icon, instead of "Capture photo".
- The lead's corrections: the hold-card deadlines read "Unknown until executed (CLK-3/CLK-4)" before the clocks start (a bare "Unknown (CLK-3)" suggested a missing constant); the quote-lines table shows on phones again (it had been hidden by a stage rule); the design-cream-2 spec gives each sign-in its own rate-limit bucket.

**Wave 2 (`8eb2372`):**

- The Shell's export flow moved, unchanged, into `ExportRecords.tsx`, rendered by the Shell and by the Settings hub (the plan said Settings "calls the Shell's existing flow").
- The hub formats the due date the way the Pipeline list does ("Due Nov 20, 2026"); the design-cream-7 assertion changed with a comment.
- New project stays on `/projects/new` when the create returns duplicate warnings, so the warning is not hidden; a clean create goes straight to the new project.
- The Pipeline's "N open projects" chip was removed by the lead (decision 6: no counts).

**Review fixes (`6ecea5d`, `9f04d77`, `4a76701`, `edcba11`, `852f9ec`):**

- **The Estimator's front door (F1, F6):** an Estimator lands on Maps, not on the Pipeline the server refuses them; the Pipeline item shows muted with an "Owner/Admin" chip, "+ Project" and the Overview tab are Owner/Admin's, and the project crumbs are plain text for the Estimator.
- **The templates' words (F13, F14):** the sign-in headline and lede, and the h1s of Pipeline, Settings and New project, now read as the templates do; the stage 0 placeholders' wording is gone with the placeholders.
- **The header account chip (F15)** shows the role, not initials, because `GET /api/me` carries no name; the sidebar's Account is now in the phone sheet only.
- **Takeoff cards (F17)** are built on Measurements from the stored edges and areas, unknown (never 0) when a contributing edge is missing.
- **Left out, recorded in `template-route-map.md` (F18, F19, F32):** template 10's "Before the next step" rail, template 17's payment path, evidence and source links, template 4's tabs, template 3's search button and toolbar, template 20's cards and template 2's crumb icon: no stored data or existing read backs them, and building them would add a rule.
- **The customer page (F7, F16):** two columns from 861 px with the consent card first in the markup; the locked "View PDF" buttons say why.
- **Hooks moved with their specs:** the `payments-link` test id moved from the Measurements page to the Payments tab (R1, R2); design-cream-8 follows the new h1s ("review F14"); the T14 wiring unit test pins the tab bar instead of the removed Payments button.

**The session head's commit (`8aacbbf`):** the crew photo bar wraps to two rows at 360 px and below, with room under it; the Planned page's back link follows the role; the design specs take viewport-sized screenshots when `DESIGN_SHOTS_FULL=0` (full-page captures place the sticky sidebar and bars mid-page).

## Open items for Carson

1. **The darker ochre for text** (D2): links, the selected navigation label and chip text are #7A4F10, not the templates' #C38A29, because the lighter ochre on ivory is 2.6:1. Every fill is your ochre.
2. **The six Planned items** (D4) show in the sidebar with a chip and an honest page each. Say if you would rather hide them until they exist.
3. **The logo** (D13): the house-and-wordmark logo everywhere, including sign-in; the full mountain logo can return on sign-in if you prefer.
4. **The collapsed rail** shows the small house icon, not the whole logo (the checker's note).
5. **The company name** comes only from the record (D10); the manifest's description still says "DeYoung Roofing" and `home.tsx`'s hard-coded name is gone. Say whether the manifest text should change.
6. **Sign-in shows no company name**: the company record needs a session.
7. **The "Approved" chip** keeps its word (a spec pins it) with "Approved by Owner/Admin: name, date" beside it; the template's chip reads "Approved by Owner/Admin".
8. **"Take photo"** stays (hooks and the T8 flows); the template says "Capture photo".
9. **The price pill wording** ("Marked stale", "Unknown (MAT-7)") is pinned by the T11 spec; the template's words would mean changing the spec and the component together.
10. **Mail grace on the hold card** reads "Unset (CLK-6)" before execution, because the server sends the hours only after execution; true today, stale once CLK-6 is set (a server field, out of this task's scope).
11. **The "Unverified" chip** in the property's evidence review is fixed text: no verification exists yet.
12. **The accountable person** shows "You", the member's role, "Assigned" or "Not set": `GET /api/members` carries no names.
13. **The link page's consent card** now comes after the document card, as template 23 orders it; before, it came first. The step order (consent, then the typed name) is unchanged.
14. **The project pages' head buttons** (Measurements, Quote, Agreement) repeat the new tab bar; a later pass may drop one of the two.
15. **The Pipeline** has no board, counts or later-stage strip (D6); the templates show them.
16. **The screenshots in the repository** are reduced JPEGs of one state per screen at 390 and 1440 (one representative state per screen, viewport-sized at 1440 × 900 and 390 × 844 (320 × 568 for the crew job), JPEG quality 78, 38 files and 2.4 MB in all; the full set of 210 captures stays in the session); the full set stays in the session.
17. **The stage 0 commit's co-author line** was not the one the plan requires (review F36). Nothing had been pushed, so the session head rewrote that one message before the first push (a message-only rewrite; the trees are unchanged) and every commit of this PR carries the required lines. Nothing to decide; recorded because the review filed it.
18. **The Estimator's Payments refusal page** crumbs read "Pipeline / Project / Payments" with the generic word "Project" instead of the address (the page has no project read of its own).
19. **The hint on the customer page** ("Agree to electronic records above to open the documents.") is not literally "above" from 861 px, where the consent card sits to the right of the documents.
20. **The project tab row at 390 px** scrolls the current tab into view, so a first tab can show cut off at the left edge; a fade or edge cue is a later polish.
21. **The customer page's brand header** shows the contractor's legal name from the S49 identity block, not the company display name; the data drives it.
22. **The stage tracker's connector** is lit into each started step, one reading of "ochre up to the current step"; stages have independent states (CG1).
23. **The Map page's title** stays "Map and properties" (the template says "Map & properties") and the Property page keeps its address crumb.
24. **The source-down map panel** stacks a tile header and a second heading in one card where template 26 shows one heading.
25. **The Estimator sees Planned pages** whose task notes name Owner/Admin screens; the back link now leads them to Maps.

## What the next tasks need

T15 fills the hub's Physical work, Paperwork and Balance trio and the Inspection, Materials, Production and Closeout tiles; the Dashboard, Calendar, Planner, Aerial Imagery, Documents and Productivity items stay Planned until their tasks (T15, T16, T17) or Carson's decision; a read that returns member names would let the hub and Pipeline show the accountable person's name.

## Time and cost

| Field | Value |
|---|---|
| Wall clock | 2026-11-08 UTC. Design planning 01:45 to 01:55; the workflow 09:31 to 15:33 (6 h 2 min as the workflow tool reported; the lead's stage 0 and its check to 10:55, the page waves to 12:24, the review to 15:33); the session head's gate, fixes, checks and records from 15:33. Merge: see the PR |
| Provider wait | Not measured |
| User wait | Not measured |
| Cost | $0 in money: no paid service, account or dependency. Model usage is Carson's own. Subagent tokens as the workflow tool reported: 9,945,884 (47 agents, 2,055 tool uses); the design planning run and the session head's own work: not measured |
