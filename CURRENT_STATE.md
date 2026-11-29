# CURRENT_STATE

Rooftec, plan revision 19. Updated 2026-11-08 with T14 (the payment ledger and installments, the money documents and the Payments page), the map fix, the street map style and the aerial photo view, design draft 1 (Cream): every screen restyled to Carson's templates, and the map and storm expansion plan (MX0). The double check of 2026-11-08 ([record](docs/tasks/audit-2026-11-08.md)) found every delivered task working as the plan states, with three unowned rows and twelve wording deviations recorded there. Keep this file short; history lives in git. Session 1's P00 record and the revision 16 wording check are in commit f813097.

## Where things stand

- **Plan and contract:**
  - the active plan is the [app plan](docs/plan/rooftec-app-plan.md), recorded by A1a on 2026-11-22; [plan revision 19](docs/plan/rooftec-plan-rev19.md) stays the product reference;
  - Carson's decisions of 2026-11-16 to 2026-11-25 are recorded word for word in the [decision register](docs/decisions/decision-register.md), under "The app plan";
  - **A1a (the app plan's first task), 2026-11-22 to 2026-11-25:** rule edits, records, fixture sign-off and the canvas pin done ([record](docs/tasks/A1a.md)). The design is pinned at `design/canvas/v1/` on 2026-11-25 with sample supplier figures (`sample-figures.json`), without the canvas sweep (I1), by Carson's decision that day ("Pin now, build app"): the open canvas gaps go to the open-items list, and each is fixed in the real screen by the task that builds it. Pull request 33 is the A1a draft. The ten fixture sign-off lines of 2026-11-17 are in CHANGELOG.md under their own entry of that date ([sign-off copy](docs/reference/fixture-signoff-2026-11-17.md)), and each of the ten files' status line says it is signed. The [open-items list](docs/plan/open-items.md) takes the canvas gaps of the pin;
  - **A1b (the port tool), 2026-11-25 to 2026-11-26, merged in PR 35:** `npm run port` converts all 29 pinned design files into the app's own screen files, styles, design logic and sample registry, `npm run port:check` in CI proves they match a fresh port, and the [port report](docs/tasks/A1b-port-report.md) measures the page logic of each file ([record](docs/tasks/A1b.md)). The sample test build (`npm run sample:build`, `npm run sample:start`) serves all 28 screens at the plan 1.2 addresses through the app's own server and router, on the design's sample data (Stage 1 of plan 1.3; Carson, 2026-11-25: "Real app on sample data"); sign-in and saved data are not wired to them yet. The noon private link is the static draft build (`npm run draft:build`) of the same generated screens and bridge on the same sample data, not the app's server, sign-in or database; the sample mode runs them at the app's addresses locally and in CI, and wiring them to real data is A13 onward. The production build holds none of it. The measured logic forces splits of ten screen tasks (plan 4.1, dated note of 2026-11-26);
  - **A1c (CI minutes), 2026-11-26, merged in PR 36:** the billed minutes per job are measured ([record](docs/tasks/A1c.md)), and `ci.yml` has the trims of question 26(b): a first job lists the changed files (`scripts/ci-changes.mjs`), a pull request skips each job whose files did not change, the Node 24 check and the stack check run on main only, main runs every job, and the stack also runs on an arm64 runner on main when a database-image, app-image or package file changed. No CI minutes are bought (question 26(c));
  - **A2 (tokens, fonts, base styles, stage badges), 2026-11-26, merged in PR 37:** `npm run port` also writes the design's base sheets, text for text (`app/styles/tokens.css`, `shell.css`, `kit.css`), `tokens-added.css` (`--warn` from `DESIGN.md`, the real app only) and the stage badge sprite (`app/ui/StageSprite.tsx`); IBM Plex is bundled from `@fontsource` (`app/styles/fonts.css`), with no outside font host. The root loads the fonts and the tokens; the old screens sit under an old-screens layout (`app/routes/_old-screens.tsx`, `app/styles/old/`) and look unchanged (42 screenshots, 0 different pixels). The token test checks colours, type, radii, spacing, breakpoints and contrast against `DESIGN.md` and the design files ([record](docs/tasks/A2.md)). Three open-items lines are closed (`--warn` twice, the breakpoints);
  - **A3 (the first pixel-matched render and the visual gate), 2026-11-26 to 2026-11-28, merged in PR 38:** the whole shell template at the sample build's `/shell` equals its reference pictures with **0 different pixels at 1440 x 900 and 390 x 844**, compared as full-page pictures (1440 x 4,876 and 390 x 7,236), in the pinned browser image (`mcr.microsoft.com/playwright:v1.63.0-noble` by digest, Chromium 153.0.8010.12); a one-step change of `--ink` differs by 75,683 pixels, so the gate is not blind. `npm run visual` is the gate (`tests/visual/`), `npm run visual:remake` re-makes the pictures from the pinned design with the design tool's runtime in the untracked `design-ref/` (Carson holds it; without it the re-make refuses and writes nothing), and `npm run canvas-gate` runs the ten canvas checks and the word list on the app (`tests/e2e/canvas-gate/`; checks 1 and 2, the outside design detector, are not run in the repository). CI's new `visual` job runs both in the pinned image, on a pull request only when a screen, design, port-tool or style file changed, always on main; the canvas crawl goes one level into popups on main (13.3 and 14.1 minutes on 2 cores locally on 2026-11-28; the crawl's cap is 25 minutes and the job's 30; about 16 to 18 billed minutes budgeted for main's visual job) and stops at the page's own controls on a pull request. The production build holds no test page and no sample name (38 sentinels read from the sample registry, `tests/unit/client-bundle.test.ts`). `allowed-differences.md` has no line. On 2026-11-28 every local check was run again on that commit and passed: the gate in the pinned image, the re-make's `--check` on the full-page pictures and its refusal without `design-ref/`, the unit tests and the 149 end-to-end tests. Merged in PR 38 on 2026-11-28; the visual job took 3 min 16 s at depth top on the pull request ([record](docs/tasks/A3.md));
  - **A4 (the office frame as one shared layout), 2026-11-28, on `claude/a4-office-frame`:** one office frame (`app/shell/`: the header bar, the view-as bar, the left nav card with the eight tabs, the bottom-left card and the right rail, each the generated block of the pinned shell, with its values from `app/shell/bag.ts`) and the office layout `app/routes/_office.tsx`, which reads the viewer once on the server (`server/viewer.ts`, through the router context; `app/lib/viewer.ts`) and sends a signed-out visitor to sign in and Crew to the crew phone. `app/shell/links.ts` is the address map: while no page is replaced, every link of the frame leads to the old screen that does that job. `app/routes.ts` has three trees (office; phones; public and paper); the office tree holds no production page yet (A7a: no production address changes), and the old screens keep their layout and styles. The sample build draws every office page inside the real frame, and the pixel gate gives **0 different pixels** on the Dashboard at 1440 x 900, with the sidebar collapsed, and at 390 x 844, and on the shell template's two cases, now drawn through the frame. The canvas checks add the Dashboard; on main it crawls at depth top until A7a, so only the shell template crawls at depth full inside the visual job's 30 minutes (16.2 minutes locally for main's setting; about 19 to 21 billed minutes estimated). The client-bundle checks now scan each page's parent layout too, on a production build (`NODE_ENV=production`; under Vitest it had been a development build) ([record](docs/tasks/A4.md));
  - **A5 (popups, rail mini popups, toasts and Motion), 2026-11-28, on `claude/a5-popups` (made from A4's head):** the office frame draws the shell's popups and runs them itself: one popup manager (`app/shell/popups/`) opens and closes every popup (Esc, the Close button, a click outside, focus back to the button, Tab kept inside sheets, "Discard what you typed?"), docks the five rail mini popups to their buttons, drags them free and docks them again, keeps them inside the window when it changes size, and shows the toast (`app/kit/Toast.tsx`, `Sheet.tsx`, `Menu.tsx`); the springs and the mini popup's opening are `app/motion/bounce.ts`, with the design's numbers, off under reduced motion, and loaded by the office layout only. What the popups list stays on the design's logic in the sample build until A13 to A23; in the office layout each list is empty until its task (`app/shell/popups/live.ts`). The pixel gate adds 33 popup pictures on the Dashboard, all at **0 different pixels** (38 cases, 19.7 MB of the 40 MB cap); since the review fixes of 2026-11-29 each popup case must show its popup wholly on screen, the first screen of every picture is a viewport picture (it ended the full-page capture's one-pixel underline flake, which keeps main red on `95bffb9`, run 46198311245, `dashboard-390x844` at 38 pixels, until A5 merges), a case that differs is taken again on a fresh page load at most twice, each differing try printed (the Dashboard schedule's sticky rows raster differently on about 1 page load in 100, 4 in 100 on a busy machine, measured 2026-11-29; a fresh load was bad again in 1 of 10 retried loads, and `popup-p09-new-gc` flakes in about 4 shots in 100 against 0.5 in 100 for the other Dashboard cases; the gate can still flake when a case is bad on three loads running, so a red visual job is re-run alone), and four menu pictures that showed the menu closed were made again open. In the office layout every control a popup draws does something true before its data exists (`tests/unit/live-popups.test.ts`), "Sign out" among them (it ends the session, `app/shell/signout.ts`). The springs lift the nav tabs and rail buttons in Español too, which closes A5's line on the open-items list (removed). Settings opens from the profile menu; each rail tool opens its mini popup and its full-screen link (an old-screen address in the office layout while Tools is not replaced) ([record](docs/tasks/A5.md));
  - **readings in the fixture sign-off of 2026-11-17**, each part of its fixture's sign-off; Carson can change one with a new dated line:
    - `hip-dormer`: a footprint area times its slope factor is cut to the whole square foot and never rounded up (QTY-1); the 3.00/12 slope factor is 1.0308;
    - `two-mode`: a difference exactly at a tolerance agrees; the percent is taken of the area measured on the roof;
    - `stale-price`: a price is stale when its age is greater than the threshold;
    - `s31-holiday-clocks`: the sign-off covers the arithmetic under rules pack 0.1; counsel still confirms the rules and signs a pack before any clock is used with a customer;
    - `fx09-installments`: "10%, at most $1,000" is the lesser of the two; a reversal takes back all that remains of a payment, and a partial return is entered as a refund;
    - test inputs that set no constant: the tolerances in `two-mode` (QTY-6 unset); the 720-hour threshold and prices in `stale-price` (MAT-7 unset); the $12,500.00 in `fx06-finalized`; the hold days, stale threshold, waste and prices in `fx07-version-chain` (CLK-10, MAT-7 and QTY-3 unset); the 48-hour mail grace in `s31-holiday-clocks` (CLK-6 unset); the in-person channel of case e5 in `fx15-communications`; the deposit rules in `fx09-installments` and the cumulative-percent split in `t14-named-cases` (MNY-7 unset);
  - Carson DeYoung approved CLAUDE.md and [docs/spec/](docs/spec/README.md) on 2026-11-06;
  - Carson's decisions are dated in [CHANGELOG.md](CHANGELOG.md).
- **Authority (Carson, 2026-11-06):**
  - sessions work through the plan's tasks without stopping for approval;
  - they merge on green CI, run deploys and contact outside parties;
  - anything that costs money needs Carson's permission, and accounts stay with Carson (CLAUDE.md);
  - Carson's working arrangement for sessions (2026-11-07): the session head supervises, checks quality itself and decides each merge; a lead plans the work and double-checks it; workers do it, a smaller one for long sweeps and a mid-sized one for short orders. Model identifiers stay out of repository files.
- **Repository:** carson14dy/SiouxFallsApp, private since 2026-11-06.
- **main:**
  - PR 1 (planning and session 1), PR 2 (Oracle hosting, deploys on demand) and PR 4 (session 2: T2 + T3) are merged;
  - PR 5 (housekeeping) is merged, and PR 3 (the City letter) with it;
  - PR 6 (design draft #1), PR 7 (session 3: T4 + T5), PR 8 (T7), PR 9 (T9, records part), PR 10 (T6) and PR 11 (T8) are merged;
  - PR 12 (T9, backup part), PR 13 (Carson's logo) and PR 14 (T11) are merged;
  - PR 15 (CI backup tools), PR 16 (T12), PR 17 (F12), PR 18 (database tests: an id is never read as a number) and PR 19 (T13) are merged;
  - PR 20 (T14) is merged;
  - PR 21 (the map fills its panel), PR 22 (Rooftec's street map style) and PR 23 (the aerial photo view) are merged;
  - PR 24 (design draft 1, Cream) is merged;
  - PR 25 (MX0, the map and storm expansion plan) is merged;
  - PR 26 (MX3 data: NOAA storm reports and radar hail estimates) is merged;
  - PR 27 (MX1: the shared building index) is merged;
  - PR 28 (MX2: dots, the building drawer, storms on the map and Full screen) is merged;
  - PR 29 (the double check of 2026-11-08, records) and PR 30 (MX4: canvassing) are merged;
  - PR 32 (PostGIS pinned to the build for PostgreSQL 18.6) is merged;
  - PR 31 (the T15 draft) is open and is not merged; the app plan's Stage 2 brings its engine forward in five pull requests;
  - PR 33 (A1a) is merged;
  - PR 35 (A1b) is merged; main's CI run for that merge (run 92, head 389ec1c) was cancelled when its end-to-end job exceeded the 15-minute cap (916 seconds), so main is not green on 389ec1c and no deploy follows it. Main is next checked by A1c's merge run, with the cap raised to 25 minutes;
  - PR 36 (A1c), PR 37 (A2) and PR 38 (A3, with the database image on PostgreSQL 18.7 + PostGIS 3.7.0) are merged;
  - A4's work is on the branch `claude/a4-office-frame`.
- **Code:**
  - the one-process app scaffold (React Router 8 on Express 5, pg-boss, `/healthz`), with `npm run stack` for the app plus PostgreSQL 18/PostGIS ([T2](docs/tasks/T2.md));
  - the pure pricing engine with golden fixtures FX03–FX05 and the 25-square case ([T3](docs/tasks/T3.md));
  - tenancy, invite-only sign-in (Better Auth), `authorize()`, the audit trail, row-level security and the JSON API, with migration 001 applied at start ([T4](docs/tasks/T4.md));
  - tenant and authorization negative tests ([T5](docs/tasks/T5.md));
  - one idempotent create-or-open path for leads and Projects, with duplicate warnings, lead sources (LP1), accountability, stage statuses, retirement, calls and appointments ([T7](docs/tasks/T7.md));
  - the company record export, the isolated restore with reconcile, and the backup scripts ([T9, records part](docs/tasks/T9-records.md));
  - the first screens: sign-in, the map with OpenFreeMap, properties with address search (City first, Census fallback) or a pin, structures, sections and roof history ([T6](docs/tasks/T6.md));
  - photos: crew assignments, the crew page at `/crew` that works offline, photos saved on the phone first and uploaded exactly once with resumable chunks, one evidence record per photo, and the Owner's recovery of photos left on a phone ([T8](docs/tasks/T8.md));
  - backups ([T9, backup part](docs/tasks/T9-backups.md)):
    - nightly encrypted backups of the database and photos (age, public keys only), with offsite copies through rclone;
    - photos marked durable only after a verified offsite copy;
    - the restore drill against the backup's own snapshot;
    - the export with photo originals, and the Owner's backup notice and export button;
  - measurements and pricing ([T11](docs/tasks/T11.md)):
    - append-only measurements with corrections;
    - two-mode area entry, where a footprint is converted by the exact slope factor;
    - edges and counts per structure;
    - the Duration recipe and takeoff;
    - the manual pricebook, with freshness computed from events;
    - a live draft quote around the unchanged T3 engine;
    - the Estimator role with cost and history grants;
    - the Measurements and Pricebook screens;
    - most numbers read "unknown", naming the setting each waits for, until Carson sets QTY-3, QTY-6, MAT-4, MAT-7, LAB-4, PRC-3 and PRC-5 to PRC-7 and enters prices;
  - browser code carries no rate or price: a client-only constants module holds the PHO values, and a build test guards it (T11 review F1; the leak dated from T8, and no deploy had run);
  - quotes ([T12](docs/tasks/T12.md)):
    - versions frozen at Prepare, with their inputs pinned and hashed, and an accepted version refused any change even in SQL;
    - Owner/Admin approval with no acknowledgment; an unknown total is never approved;
    - the customer PDF rendered once at approval and stored with its SHA-256, with no internal figure;
    - acceptance recorded by Owner/Admin as manual evidence bound to the PDF's hash;
    - the Quote page, and quote PDFs in the export;
    - with today's unset settings, no version can be accepted until CLK-10 is set, and a job at or above 7/12 can be approved only with a typed price;
  - database logins ([F12](docs/tasks/F12-db-logins.md), T12 review): requests log in as `rooftec_web` (a member of `rooftec_app` only, with no rights of its own) and sign-in as `rooftec_auth` (the four auth tables only). The owner keeps migrations, pg-boss, backups and the CLI. The server derives both passwords from `ROOFTEC_DB_LOGIN_SECRET`, checks each login's rights at start (PUBLIC's, parameter privileges and role settings included) and refuses to start if either holds more; a connection PostgreSQL ends is logged, never fatal. After the F12 review the tenant context is signed (migration 011): request SQL can act neither as another member nor as another company, a membership changes only by an active Owner/Admin, and an audit row always names the signed user. Accepted-quote immutability and the quote role checks now hold for any SQL reaching a request connection;
  - agreements, clocks, the order hold and $0 deliveries ([T13](docs/tasks/T13.md)):
    - an agreement per accepted version, with signers, the contract, the two-copy cancellation notice and the execution record; every unapproved clause ends "pending counsel";
    - signatures as hash-bound manual evidence (a signed PDF returned, capped at PHO-3); the customer's signing page is simulated and never counts;
    - execution by Owner/Admin in one transaction the database checks at commit; an executed agreement and its documents never change;
    - the South Dakota and FTC clocks from rules pack 0.1 (holidays 2026–2028), the Friday-before-Memorial-Day case passing; the hold on ordering until the later window plus CLK-6, or an Owner override after both windows with the oral notice recorded before execution and every signer's acknowledgment;
    - deliveries as draft, queued, handed, sent, failed or suppressed; SMS and email handed to Carson's own phone or mailbox and sent only when he confirms; the pre-send recheck in the domain and again in SQL; quote versions gain issued and declined;
    - the customer's link (`/l`): a 256-bit token in the URL fragment and the `X-Rooftec-Link` header, stored only as its hash, expiring at the end of a day Owner/Admin enters, revocable once, with its own signed context;
    - the Agreement page, the link page, and the Quote page's Issued and Declined;
    - Carson's delegated decisions, chosen from what AccuLynx and Roofr do ([memo](docs/research/t13-competitor-decisions.md)): once a version is accepted no other version goes out (F-A); Caddy masks the link header in its logs and every page refuses framing (F-C); link reads stay with the public routes for the pilot (F-D);
    - **F12 escape-6 closed:** TEMPORARY revoked from PUBLIC, every function's search path pinned, and each request connection reset, so a signed Crew session can no longer shadow `membership` with a temporary table. Nothing had been deployed;
    - with today's unset settings nothing executes in production (CLK-10), the hold's release is unknown (CLK-6) and preparing needs the S49 legal name and address; every block is shown with its constant ID;
  - payments ([T14](docs/tasks/T14.md)):
    - installment schedules bound to an executed agreement: three entered amounts that sum to the contract to the cent, each with its milestone and lien-waiver point; a change is a new schedule, and a schedule with an invoice is never replaced; while MNY-7 is unset the deposit cap is "not checked" and the page says so, and when it is set the cap is the lesser of the percent and the dollar cap, refused rather than overridden;
    - the append-only ledger: every delivered event is an inbound event identified by company, source, event id and payload hash, then one payment row that applies it once in its own transaction with its receipt; rows are pending, settled, failed, held by the mortgagee, released, refund or reversal, each relating to the row it resolves; collected counts only manual settled rows less refunds and reversals; a restart mid-transition resumes at the next start or by the Resume button, never twice; a payment received while the agreement was executed still applies once after a cancellation;
    - invoices (a running balance), receipts and credit memos built by the domain, rendered once and stored byte for byte, with the database recomputing every figure and refusing a forged one, a number while NUM-1 is unset, and any internal figure, reference, mode, constant ID or the word "simulated"; a credit memo lowers what is owed in every layer (the build-around for the open P18 decision);
    - money hand-overs in person only, as drafts for Owner/Admin review, suppressed `already_paid` for a paid installment (the receipt exempt);
    - the contractor's work days and the lien deadline (the last work day plus CLK-9, unknown while CLK-9 is unset);
    - the Payments page, the Payments button on the Agreement, Quote and Measurements pages, and the Agreement page's summary line; Owner/Admin only (`payment.read`, `payment.manage`), an Estimator sees a notice, Crew is redirected and its bundle carries no money text;
    - with today's unset settings every installment amount, the deposit cap, the lien deadline and every document number read "unknown" or "not assigned" with their constant IDs (MNY-7, CLK-9, NUM-1), and no live payment link exists (MNY-8 off);
  - canvassing ([MX4 record](docs/tasks/mx4-canvass.md)):
    - statuses, notes, history and assignments per building, with Do not knock permanent and a peddler licence needed before a door-knock outcome (migration 024);
    - status colours on the dots;
    - the Canvass tab: selections by view, territory or storm day, territories, licences and the canvass CSV;
  - the Maps screen ([MX2 record](docs/tasks/mx2-map-screen.md)):
    - building dots and the building drawer beside the map, checked on the real import (103,437 structures);
    - radar values read only "above zero, any size" until the hail bins (WX-1) are set;
    - create-or-open from a dot without duplicates (migration 023);
    - the Storms tab with storm days;
    - Layers, Full screen and back, and Locate me;
    - storm days running 12:00 to 12:00 UTC;
  - the shared building index ([MX1 record](docs/tasks/mx1-building-index.md)):
    - USA Structures (ORNL / FEMA, CC BY 4.0) for the service area, in shared read-only tables (migration 022): 103,437 structures, 90,313 residential, with no address;
    - vector tiles, the list and a building's facts for Owner/Admin and Estimators;
    - 89.2% of residential buildings confirmed by Microsoft's footprints;
    - imported by command.
  - storm data ([MX3 record](docs/tasks/mx3-storm-data.md)):
    - SPC reports and MRMS radar hail for the service area, in shared read-only tables (migration 021);
    - the `storm.read` API for Owner/Admin and Estimators;
    - `storms-import` by command (no schedule yet).

    Reports, radar estimates and missing coverage are kept apart.
  - the street map in Rooftec's own style ([record](docs/tasks/map-style.md)):
    - OpenFreeMap's Liberty, pinned unchanged in `app/map/`, recoloured in `app/map/rooftec-style.ts`;
    - a quiet warm-neutral palette, flat buildings with outlines and house numbers at roof zoom;
    - no 3D buildings;
  - the map's Street / Aerial photo switch ([record](docs/tasks/map-aerial.md)):
    - USDA NAIP 2023 photos for viewing only, from the federal image service, at $0;
    - the flight date for the place in view and a check-the-building reminder;
    - the date unknown, never guessed, when the service does not answer;
  - the map fills its panel on desktop and phone screens; MapLibre's stylesheet had shrunk it to 0 px since T6, and a browser test with software WebGL now checks its size ([record](docs/tasks/map-height.md));
  - the Cream restyle ([record](docs/tasks/design-cream.md)): every screen to Carson's templates of 2026-11-08; the nine-item sidebar with six Planned items and their honest pages; the office home at `/pipeline`, the Project overview hub with a tab bar on every project page, the Settings hub and New project, all from existing reads and writes; Pricebook under Settings and Crew view reachable from it; presentation only, every rule string, hook and behaviour kept;
  - the database tests' leak checks (no price reaches Crew, no cost reaches an Estimator) run on the response with every id replaced by `<id>`, since a random id's hex digits can spell a number; a section id did on 2026-11-07 ([record](docs/tasks/test-uuid-digits.md));
  - CI covers checks on Node 26 and 24, Playwright, the database tests on PostgreSQL 18 + PostGIS, and the one-command stack. The database job takes age and rclone from pinned, hash-checked release binaries, the versions the server's apt installs ([record](docs/tasks/ci-backup-tools.md)).
- **Design draft 1 (Cream)** ([docs/design/](docs/design/README.md), [record](docs/tasks/design-cream.md)): Carson's 27 Rooftec templates of 2026-11-08 (the Cream variant; "Use the Rooftec one"), their reduced copies under docs/design/templates/cream/, the design system and the page map; his house-and-wordmark logo everywhere; the ochre split into fills (#C38A29) and text (#7A4F10) for contrast; the quartzite draft of 2026-11-06 superseded and kept as a record. Carson confirms the 16 decisions and the 25 open items in the record (the Planned items shown, the logo on sign-in, the words pinned by specs, the manifest text).
- **Domain:** rooftecstudio.com (Carson's, in his AWS DNS zone). The app's address is **app.rooftecstudio.com**; it needs a DNS A record once the AWS server exists. Carson no longer owns therooftec.com (2026-11-18).
- **City GIS letter (G4):**
  - [docs/correspondence/city-gis-rights-inquiry-DRAFT.md](docs/correspondence/city-gis-rights-inquiry-DRAFT.md), with DeYoung Roofing as sender and Carson signing;
  - addressed to cityofsfgis@siouxfalls.gov, the City's "Contact Civic Analytics" address;
  - **not sent, and not yet in Carson's Gmail:** the Gmail connector failed to authenticate ("does not support dynamic client registration").

## Limits and checks still owed

- **CI minutes stop line (plan 3.3 and 4.1):** when the build's own count reaches **1,500 billed minutes in a month**, no new pull request is opened and Carson is told. The count: each job's finish time minus its start time, rounded up to a whole minute, summed over every run of the repository in the month ([A1c record](docs/tasks/A1c.md)). November 2026 stood at **1,434** on 2026-11-26 at about 07:30 UTC, with runs 92 (cancelled) and 93 final and no run in progress: 66 minutes remain. A1c's own pull-request run and merge run are estimated at about 66 minutes together, so they bring the month to about 1,500 with no margin, and any re-run or fix push in November crosses the line. GitHub Free, no payment method (question 26(a)): running out stops the build and bills nothing; if a payment method is ever added, Carson sets the Actions budget to $0 first. Other repositories on the account share the allowance and are not in the count; Carson's GitHub billing page is the real meter.
  - **Dated note, 2026-11-26 (Carson).** For November 2026 the line moves to 1,900 billed minutes, a 100-minute buffer under the free 2,000 (Carson chose "Go up to 1,900" on 2026-11-26). Nothing is bought: the account has no payment method, so running out pauses CI and bills nothing. The 1,500 line returns in December unless Carson says otherwise.
  - **Dated note, 2026-11-29 (measured).**
    - **The count:** November stood at **2,081 billed minutes** by the count above (2,050 without the duplicated re-run jobs) after run 116, so it passed the 1,900 line. Runs 1 to 93 recount to the recorded 1,434.
    - **When the line was crossed:** at run 111 on 2026-11-28, on PR 34. PR 34's runs 111, 112, 115 and 116 added 135 minutes after the line, pushed without a check against it. The A4 runs 113 and 114 added 74.
    - **Run 117:** on PR 34, head 3706031. Its first job got no runner and ended in one second, and the rest were skipped. This is most likely the account's free minutes running out; the run data names no cause, and Carson's GitHub billing page is the meter.
    - **Until December:** CI does not run. Pull requests rely on the local checks. Nothing is bought.
  - **Dated note, 2026-11-29 (Carson).** This replaces the minute stop line and question 26(c)'s "no". Carson: "I am willing to spend money" to finish the app within two weeks to a month. He chose a **$75 a month** GitHub Actions budget, which he sets in GitHub's billing settings. The whole build is estimated at about 6,700 billed minutes, about $30 to $60 at about $0.006 a minute for a 2-core Linux runner. While the budget holds, no task waits on minutes. Each task record still lists its billed minutes. Carson is told before the month's spend reaches $75.
  - **Dated note, 2026-11-29 (Carson): four lanes and tiered review.** Up to four tasks run at once, each on its own branch and pull request. A session merges a pull request only on green CI on its current head, after merging the latest main.
    - **Screen-parity and plain screen tasks:** one review round and one fix round. The pixel gate still guards them.
    - **Full three rounds:** tasks touching money, legal wording, the deadline clocks, roles or payments (A9 to A12b, A14, A15, A15b, A31a to A34, A36a, A36b, A38b, A48a).
- `npm run stack` has not run in this cloud environment, which has no Docker daemon. CI runs it on every push to main (A1c).
- Local database tests ran on PostgreSQL 16 with PostGIS 3.4; CI runs them on PostgreSQL 18 from `ops/postgis`. Its PostGIS is pinned to 3.7.0, the build for its 18.7 base (moved from 18.6 with 3.6.4 on 2026-11-28, when the package repository dropped 3.6.4); the base and the pin move together ([record](docs/tasks/postgis-pin.md)).
- The production server now needs `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` and `ROOFTEC_DB_LOGIN_SECRET` in `deploy/.env` (infra/oracle/README.md, step 4); without the last, the app and every `compose exec` refuse to start. The owner account comes from `node server/cli.js bootstrap` (step 7).
- F12's limits ([record](docs/tasks/F12-db-logins.md)):
  - the two logins are cluster-wide, so servers and tests sharing one PostgreSQL must use one `ROOFTEC_DB_LOGIN_SECRET`;
  - migration 010 needs PostgreSQL 16 or newer;
  - a restore onto a rebuilt server needs the app started once first (ops/backup/README.md §3);
  - pg-boss stays on the owner until a queue exists;
  - a login can still change its own password or role settings until the next restart, which undoes both and logs it;
  - request SQL can still do, inside its own company, anything `rooftec_app` may do that no trigger checks by role (authorize() alone limits those by role).
- T13's limits ([record](docs/tasks/T13.md)):
  - the signing page is simulated; going live needs counsel's approval of the page and its evidence, a migration and Carson's dated line;
  - the database checks a clock row against its own recorded walk and trusts the business-day count the domain wrote; only a complete execution done by hand in raw request SQL as Owner/Admin could store a miscounted walk (review F3, deferred as the plan's intent);
  - a request session can still create a PostgreSQL large object; no route uses them, and the start-up takes over every one a login or `rooftec_app` owns (review F20);
  - `BETTER_AUTH_URL` must be exactly the app's public origin: every state-changing request from a page whose origin differs is refused (403 `cross_origin`);
  - the holiday table ends 2028-12-31; a clock past it is unknown, and the hold stays closed until a newer rules pack covers the dates.
- T14's limits ([record](docs/tasks/T14.md)):
  - the ledger is manual: no provider, no live link, no payout (MNY-8 off); invoices and receipts are handed over in person, and their link delivery is the first follow-up;
  - the in-process resumer is not a durable queue: an event the process dies on is resumed at the next start or by the Resume button, never lost and never applied twice; the pg-boss queue lands with CG16 (T17);
  - inside their own company, request SQL as Crew, an Estimator or a live customer link session can read the six payment tables (row-level security separates companies only); every write is refused in SQL and the API answers 403, so "Crew sees no money" rests on the API layer, as it does for prices;
  - the resumer's start-up query reads waiting rows across companies on the owner login, which bypasses row-level security as the migration owner; the server checks that right at start and says "skipped" rather than reporting a false all-clear;
  - a pending or held payment that clears after a cancellation cannot be recorded as settled (the plan's rule; counsel decides the right record), and a credit memo lowers what is owed rather than deferring it (the P18 decision is open);
  - with CLK-10 unset no real agreement executes, so nothing reaches the ledger in production until Carson sets it.
- The T10 host also runs the Caddy log check in infra/oracle/README.md step 6 (the link header masked in the access and error logs).
- **Milestone P01 is complete:** T1–T5, T7 and T9's records part. FX01's nonvisual parts, FX02 for Owner and Crew, FX03–FX05, retry and concurrency proof, and an isolated restore of records all pass.
- The backup scripts (`ops/backup/`) run end to end in CI's database job, against PostgreSQL 18 through `docker exec`, with a local rclone remote. Their production defaults (`docker compose exec …` on the host) first run on the AWS server (the rehearsal, A53b).
- Backups stay local-only until Carson makes the backup key (its public key on the server) and the AWS stack and the storage account outside AWS exist. Until then no photo is durable and the phones keep them; the app tells the Owner. Until task A52b adds the S3 photo store, photos and backups live in `/var/lib/rooftec`, outside the folder each deploy mirrors from git.
- S38's 3 GB set has not been backed up and restored at full size (this environment's disk). That runs on the host with the second operator.
- The PostGIS image (`ops/postgis/`) is built on the multi-arch postgres:18.7 image (18.6 until 2026-11-28). Its base image and its PostGIS package were checked for arm64 on 2026-11-18, and the new 3.7.0 package is in the arm64 list on 2026-11-28. Its first arm64 build was CI's arm64 stack run on main at A3's merge (run 46181011406, 2026-11-28, head aa990b0): the image built on the `ubuntu-24.04-arm` runner, the app started, ran its migrations (which create PostGIS) and answered its database health check, so the account may use that runner. The AWS server (A53b) still checks 2 GB of memory. If the arm64 leg is refused, or is still waiting for a runner 15 minutes after the x64 leg started, the session cancels it, records "arm64 runner not available" here, and the next task removes the ARM64 entry from `scripts/ci-changes.mjs`; A53b then covers the arm64 build. A waiting leg never fails by itself (the wait does not count toward its time cap), and a run with a cancelled leg is not green, so no deploy follows it: main's next green run is the next task's merge, without the arm64 entry.
- T8 ran in desktop Chromium only. FX12 and A10 on both real pilot phones (low storage, Safari's seven-day eviction, home-screen install) wait for the host (T10).
- T10 is replaced by tasks A52 to A55 of the app plan. They wait for the AWS stack, the GitHub deploy settings and DNS, all Carson's.

## Inputs and owners

| Input | Owner | Status |
|---|---|---|
| Gmail connector (claude.ai connector settings), to place the City letter in Carson's drafts | Carson | Failing authentication. Alternatively Carson sends the letter himself |
| AWS stack: Carson runs the OpenTofu files of A52, at A53b and at A54. GitHub deploy settings AWS_ROLE_ARN, AWS_REGION, EC2_INSTANCE_ID and DEPLOY_BUCKET (§2 row 22) | Carson | Not set up; the files come with A52 |
| DNS A record for app.rooftecstudio.com | Carson | After the server exists |
| §2 rows 3, 4 and 6 signatures; row 7 values (overhead, margin, margin floor) | Carson | Provisional or unset. Carson let T4 go ahead before signing (2026-11-06) |
| Constants signatures: money (CPA), pitch and sections (roofing reviewer), clocks (counsel) | Carson arranges | Not yet |
| Design draft 1 (Cream): the 16 decisions and 25 open items in [design-cream.md](docs/tasks/design-cream.md) (the darker ochre for text, the Planned items shown, the house logo on sign-in, the words pinned by specs, the manifest text) | Carson | Built to his templates on 2026-11-08; to confirm |
| The eight stage names | Carson | Proposed values in use, shown with "stage names proposed" on the Project overview hub |
| The street map's look: the warm-neutral palette, Liberty as the base, no 3D buildings ([record](docs/tasks/map-style.md)) | Carson | Built 2026-11-08 as the session chose; each is a small change in `app/map/rooftec-style.ts` |
| T11 settings and decisions: QTY-6, MAT-4 (from a receipt), MAT-7, QTY-3, the recipe mapping, coverages, QTY-1 reading (confirmed 2026-11-17 in the hip-dormer sign-off), which area prices, labor conditions, Estimator scope, typed report totals, footprint edge (18 items) | Carson, with the roofing reviewer and CPA where named | Open; listed in [T11.md](docs/tasks/T11.md). Unknowns stay unknown until set |
| Duration SKUs and prices, entered in the app's Pricebook (never in git) | Carson | Not entered |
| MX decisions ([map-storm-expansion.md §9](docs/plan/map-storm-expansion.md#9-decisions-for-carson)): the building source (USA Structures, CC BY 4.0, no addresses), who may canvass, canvass statuses, NCEI Storm Events terms, email alerts (a paid sender), Esri imagery, team tracking, the NWS User-Agent contact, radar hail bins (WX-1) | Carson | Built around as proposed; each listed in the plan |
| A qualified takeoff on a synthetic or consented roof, for the A3 line-for-line check | Carson arranges | Not done; the test is a todo until `fixtures/golden/a3-takeoff.json` exists |
| Constants block 0.5 and the golden stamps 0.4 to 0.5; the four T11 fixtures | Carson | The four fixtures signed 2026-11-17 (CHANGELOG entry of that date); the block and the stamps to confirm on the CHANGELOG line |
| T12 settings: CLK-10 (price-hold days), CLK-11 (escalation wording), PRC-10 (hidden-condition prices and cap), PRC-8 (overhead maximum), PRC-5 to PRC-7 (overhead, margin, floor) and MNY-4 (excise) | Carson, with counsel (CLK-10, CLK-11, PRC-10) and the CPA (PRC-5, MNY-4) | Unset (MNY-4 is provisional in its table row but null in the block). No version can be accepted until CLK-10 is set; overhead overrides are refused while PRC-8 is unset; the cost-derived total and the floor stay unknown while PRC-5 to PRC-7 are; the PDF prints the price-hold, escalation, hidden-condition and excise terms as pending |
| T12 decisions: version states, PRC-11 Owner/Admin only, unknown totals never approved, acceptance while CLK-10 is unset, the floor formula, what prints, the document hash, manual acceptance, F8 supersession, F20 contact name for Estimators, "Dated:" wording, the 100-version cap (26 items) | Carson, with counsel and the CPA where named | Open; listed in [T12.md](docs/tasks/T12.md) |
| The two T12 fixtures: fx07-version-chain and fx06-finalized | Carson | Signed 2026-11-17 (CHANGELOG entry of that date) |
| F12: requests and sign-in on logins that own nothing (`rooftec_web`, `rooftec_auth`) | Carson: one line in `deploy/.env` on the host, `ROOFTEC_DB_LOGIN_SECRET` from `openssl rand -hex 32`, before T10's first deploy | Built, and its review's findings fixed (signed tenant context, migration 011) ([F12](docs/tasks/F12-db-logins.md)); its open questions for Carson, and CLAUDE.md wording he may want, are listed there |
| T13 settings: CLK-6 (mail grace), CLK-10 (price-hold days), CLK-11 (escalation wording), the S49 legal name and address, the S22 and S23 licence numbers, the e-records consent wording (N18-7) | Carson, with counsel | Unset. Nothing executes until CLK-10 is set; the hold's release is unknown until CLK-6 is; preparing an agreement needs the S49 name and address; licences print "not set" |
| Rules pack 0.1 (constants.md): the 2026–2028 holidays with observed days counted, Inauguration Day left out, CLK-8 on the CLK-4 calendar; counsel's signature | Carson arranges counsel | Pending counsel; to confirm on the CHANGELOG line |
| The two T13 fixtures, s31-holiday-clocks (S31-V1 primary) and fx15-communications; the `suppressed` delivery status; the S49 company columns | Carson | The two fixtures signed 2026-11-17 (CHANGELOG entry of that date; counsel still confirms the rules); the `suppressed` status and the S49 columns to confirm on the CHANGELOG line |
| T13 decisions: version and agreement states, confirmation of SMS and email sends, link expiry with no default lifetime, Estimators read-only, required S49 fields, "conversion to a job" as the hold release, the notice's hand-filled dates, returned files in PostgreSQL, the executed-copy re-queue, the override's verification, F-A after a cancellation, the F-D read half as a pilot risk, F-B wording, F-F, and the review's deferrals (34 items) | Carson, with counsel where named | Open; listed in [T13.md](docs/tasks/T13.md) |
| T14 settings: MNY-7 (installment amounts, milestones, due dates and the deposit cap), CLK-9 (lien deadline days), NUM-1 (document numbering), the restocking and emergency-repair refund amounts, the S39 lien-waiver templates | Carson, with counsel (CLK-9, S39, the refund amounts) and the CPA | Unset. Schedules may be entered with the cap "not checked"; the lien deadline is unknown (constants.md's table lists CLK-9 as provisional, 120 days, for counsel, but the machine block omits it, so the app reads it as unset; Carson and counsel decide which); every document number reads "not assigned"; the refund owed on a cancelled agreement with money collected is unknown |
| The three T14 fixtures (fx09-installments, t14-named-cases, the fx15 change) and the data-model values (installment kinds, event kinds, sources, document kinds, payer types, the money delivery purposes, `already_paid`) | Carson | The three fixtures signed 2026-11-17 (CHANGELOG entry of that date); the data-model values to confirm on the CHANGELOG line |
| T14 decisions: entered schedules while MNY-7 is unset, the cap reading, in-person-only money documents, no queue yet, the 12-digit rule, Owner/Admin-only money, the credit-memo rule (P18), a pending payment that clears after a cancellation, a bound on settled amounts, installment paid by attribution, Crew, Estimator and link SQL reads (25 items) | Carson, with counsel where named | Open; listed in [T14.md](docs/tasks/T14.md) |
| Live payment links and a provider (MNY-8): card and ACH fees | Carson | Not approved; the pilot runs the manual ledger |
| Counsel and CPA review of the contract, notice and clocks, the invoice, receipt and credit memo wording, the lien-waiver templates and the refund amounts: the first non-$0 spend (about $1,000–$2,000) | Carson approves | Not approved; nothing is used with a customer until then |
| The live-dependency checklist ([docs/reference/live-dependency-checklist.md](docs/reference/live-dependency-checklist.md)) | Carson confirms | Written 2026-11-07 |
| Password, MFA, recovery and session-length policy (permissions.md open items 1, 2 and 4) | Carson | Better Auth defaults for now (8-character minimum, 7-day sessions); invite links last 24 hours |
| The eight stage names, the lead-source list, the work types and the retirement reasons (data-model.md open items 1, 2 and 5; S44) | Carson | Proposed values in use, marked PROPOSED in migration 002 and packages/domain ([T7](docs/tasks/T7.md)) |
| Rules for merging and unmerging duplicates (A9/S42) | Carson | Not built; duplicates warn and never block |
| F1, the geocoder rule (City first, Census as the fallback) | Carson | Built as written ([T6](docs/tasks/T6.md)) |
| C9 the pilot window; D1/S21 who runs the five jobs (operating contractor and licences); W6 canvasser peddler licences if anyone door-knocks; C5 the processor list before customer record 1 | Carson, with counsel for C5 and W6 | Needs Carson decision; due before job 1 (added 2026-11-08 by the double check) |
| Unowned pilot rows found by the double check: S6 permanent delete (Owner/Admin only, logged, blocked once a record is approved or used), the offline crew notes row (P13), the P15 duplicate warning before create, the S5/P14 inspection checklist, the Leads list screen, CG1 reminder suppression on a reschedule, the S47 CPA export (T17 does not name it), customer-quote/2 (S49 on the quote) | Carson may reassign | Proposed: one small task right after T15, before T16 ([record](docs/tasks/audit-2026-11-08.md)) |
| Second restore operator (§2 row 21) | Carson | Unnamed; due before the first real customer record |
| The storage account outside AWS for the second backup copy: Backblaze B2 or Cloudflare R2 (§2 row 28) | Carson | Not created; due at A54 |
| PHO-3 (largest photo, 50 MB) and PHO-4 (low-storage warning, 600 MB), and PHO-1 read per company | Carson | Provisional, set in T8 ([T8](docs/tasks/T8.md)) |
| What Crew see of customer contacts on the job screen (permissions.md open item 3) | Carson | Built showing none: address, work type, stages and sections |
| The golden fixtures' constants-version stamp, 0.2 to 0.3 (T8) and 0.3 to 0.4 (T9), with no expected value changed | Carson | To confirm on the CHANGELOG lines |
| The backup key: `age-keygen` on Carson's own computer, its public key on the server (backup-restore.md open item 3) | Carson | Built to use it; runs stay local-only until it exists ([runbook](ops/backup/README.md)) |
| Backup decisions: age encryption; durable only after a verified offsite copy; data in `/var/lib/rooftec` | Carson | Built as described in [T9-backups.md](docs/tasks/T9-backups.md); to confirm |

## Next

**The app plan, Stage 1 (Foundation: the shared shell and tokens; [plan](docs/plan/rooftec-app-plan.md)):** started on 2026-11-25 by Carson's decision of that day, with A1b in PR 35. A1b (the port tool and the regeneration check), A1c (CI minutes), A2 (tokens, fonts, base styles, stage badges), A3 (the first pixel-matched render and the visual gate), A4 (the office frame), A5 (popups, rail mini popups, toasts and Motion) and A6 (the kit and the project frame), each built from the pinned design in `design/canvas/v1/`. A canvas gap on the open-items list is fixed in the real screen by the task that builds it.

**Map and storm expansion (MX, Carson 2026-11-08; [plan](docs/plan/map-storm-expansion.md)):** MX1 shared building index (USA Structures), MX2 dots, drawer, create-or-open and the full-screen button (on the Cream Maps screen), MX3 storm data and layers, MX4 canvassing, MX5 the roof-age rule (inactive) and alert and report foundations. The track runs beside the list below and never delays it; MX2 and MX4 merge before the first pilot job reaches Agreement or wait for closeout.

**Toolkit (TK, Carson 2026-11-25; [plan](docs/plan/toolkit.md)):** every outward tool in one place, working in the background: `toolkit/registry.json` (from the DYT Brain's tool, skill and repo notes), `toolkit/sources.json` (the outside services the app calls, proved against the code), `server/toolkit/registry.ts` (the app's reader), and a graphify graph sessions query first (`graphify query "…" --graph toolkit/graphify-out/graph.json`; build it with `scripts/toolkit_graph.py`). TK0 is on PR 34 with MT0; TK1 wires the app to it ([record](docs/tasks/tk0-toolkit.md)).

**Map toolbar (MT, Carson 2026-11-25; [plan](docs/plan/map-toolbar.md)):** a floating tool rail on the map's left edge with storm tools, draw and select, filters and a heatmap, and measure tools, desktop first, then the phone. MT0 (the plan, `app/map/geometry.ts` and `app/map/tools.ts` with their tests; [record](docs/tasks/mt0-map-toolbar.md)) is on a draft pull request. On 2026-11-26 Carson chose the base (the build plan's Maps screen, first in the "Rooftec Draft 1" artifact) and the engine (GeoLibre); research is saved. On 2026-11-28 the build spec was written ([map-toolbar-spec.md](docs/plan/map-toolbar-spec.md)), and Carson answered its §13 the same day (decision register part F). He chose GeoLibre's MIT parts on Rooftec's MapLibre map, the real map with no sample customers on real houses, and measure tools with side lengths. Decisions 6 to 12 take the recommended answers. **The draft step is built** ([record](docs/tasks/mt1-map-toolbar-draft.md)). The front ends of MT1 to MT4 run in Draft 1's Maps board on packed data, with nothing stored:
- The shared live-map code is in `app/map/`, for the draft now and the AWS app later.
- `npm run draft:pack` packs the street tiles, building points, eight real storm days with their radar crops, and the aerial sample into the git-ignored `.draft-pack/`.
- The draft's Maps board draws the live map with the eight-button rail.
- MT5, the phone, is built in the draft (2026-11-29; [record](docs/tasks/mt5-map-toolbar-phone.md)): a Tools button opens the tool grid, the active tool's options are a chip above the credit lines, and on a finger the lasso takes tapped corners. Fix round 2 (8e3d98d) moved report marks clear of the phone stack, made the lasso decide per gesture and tightened the phone smoke. Its layout (spec P10) and new words (P12) are Proposed and need Carson's yes; the real-device test is still to do.
- The Storms tab's S1, S2 and S4 are built in the draft (2026-11-29; [record](docs/tasks/storm-days-s1-s2-s4.md)) on eight real Sioux Falls storm days from 2024 and 2025, Jul 9, 2025 still the default:
  - S1: "Pick a date…", a calendar of the stored days;
  - S2: "Storm days on the map (pick several)", with day-tagged marks and a per-day radar maximum that never folds in an unknown day;
  - S4: "Only near the chosen storm days" at 0.5, 1 or 3 km.

  Their words and behaviour are Proposed and need Carson's yes.

Still to do:
- The production Maps screen and the live sources on the AWS host.
- MT1's NWS alerts and SPC outlook adapters.
- MT2's note pins, territories and walking order, saved through the server.
- MT3's heatmap on real door knocks.
- MT5 on the phone: Carson's yes to P10 and P12, his decision on how far a report mark may move beside the rail (K11: 5 radii now), and a real-device test.
- S1, S2 and S4: Carson's yes to the Proposed words and behaviour, and his decision on two pinned wordings ("0 hail reports shown as points" on a wind-only day; "Take it off the map" with several days on).

Same release-freeze rule as MX.

1. **T15 (Stage C, P05):** readiness, change orders and closeout (FX08, FX10, FX11): `installmentPaid` and `ledgerSummary` for readiness, adjustment invoices with change orders, the Crew entity and per-party last work, FX09-e2's readiness half; it also fills the Project overview hub's Physical work, Paperwork and Balance trio and its Inspection, Materials, Production and Closeout tiles. T14 left to it: the outbox worker (with CG16, T17), customer-quote/2 and link delivery of invoices and receipts as follow-ups.
2. **After T15, one small task** (proposed): the unowned pilot rows above, each with a test, and the CLK-9 decision applied once Carson and counsel make it.
3. **T10** is replaced by A52 to A55 and still waits for Carson's AWS stack (deploy, the first real backup night, the 3 GB drill, A10 on both phones, the Caddy log check). Its first deploy needs `ROOFTEC_DB_LOGIN_SECRET` and the exact `BETTER_AUTH_URL`, `https://app.rooftecstudio.com`, in `deploy/.env`.
4. **Then T16 and T17.**
