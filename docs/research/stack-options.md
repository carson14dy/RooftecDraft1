# Stack options for MERK: three proposals, three judges

## What this means for the plan

The plan says "do not pick a framework before inspecting the workspace." The repository has no application code yet (README, CURRENT_STATE and docs only), so the stack is an open decision, G1, that blocks all of Stage B. Carson must choose. The panel recommends proposal 3, a one-process TypeScript monolith, by a 2-to-1 vote, with proposal 1, a managed Vercel and Supabase stack, a very close second. All three judges rejected proposal 2, an offline-first PowerSync stack, for the pilot.

## The requirements every proposal had to meet

Each proposal answered these ten requirement keys in its requirement fit section.

- Offline use
- MapLibre maps
- Photo uploads
- Server-side RBAC
- Durable workflow
- PostGIS geometry
- Versioned estimates
- Audit log
- Pilot-scale cost
- Solo maintainability

Citations use P1 to P3 for the proposals and J1 to J3 for the judges, because the stack files carry no finding ids.

## Proposal 1: managed web stack

A Next.js PWA on Vercel Pro, one Supabase Pro project (Postgres with PostGIS, Auth and Storage), and Vercel Workflows for the durable workflow. Enforcement sits in Postgres row-level security. Judge 2 picked this proposal. Judges 1 and 3 picked proposal 3.

### Components

| Layer | Choice | License or published pricing | Why |
|---|---|---|---|
| Web framework and PWA shell | Next.js App Router, TypeScript | MIT License | One codebase for phone and desktop; server work runs as Vercel functions |
| Client data layer | TanStack Query | MIT License | Caching and stale handling support the rapid-selection test |
| Service worker and offline store | Serwist; Dexie.js | MIT License; Apache License 2.0 | Precached shell; outbox of unsynced notes and photos |
| Map renderer | MapLibre GL JS v6 | BSD 3-clause license text | One library for vector, raster and attribution |
| Street basemap | OpenFreeMap Liberty style | Free public instance; no SLA | No key; style URL kept as configuration |
| 3D context | MapLibre fill-extrusion | Part of MapLibre | Labeled illustrative; never written to the database |
| Aerial basemap (conditional) | ArcGIS Basemap Styles v2 | "2M free then $0.15 per 1,000 tiles" | Off until Stage A clears rights |
| Database and geometry | Supabase Postgres with PostGIS | PostgreSQL License; PostGIS GPLv2+; "From $25/month" | Geometry home; ST_Area on geography |
| Schema and ORM | Drizzle ORM | Apache License 2.0 | Typed queries; polygons need raw SQL |
| Authentication | Supabase Auth with claims hook | "Free '50,000' MAU" | Claims come from server-controlled tables |
| Authorization | Postgres RLS and authorize() | Included in Supabase | Enforcement in the database |
| Photos and documents | Supabase Storage, TUS uploads | "100 GB, then $0.0213/GB" | Private bucket with RLS |
| Audit trail | Trigger-based audit schema, action_log | No separate fee | Row history without a new service |
| Calculations | decimal.js in packages/calc | MIT License | Pure functions; inputs hash |
| Versioned estimates | Append-only estimate_versions | Postgres feature | Trigger blocks change to accepted rows |
| Durable workflow | Vercel Workflows, workflow_instances table | Workflow SDK Apache-2.0; "$0.02 per 1K events" | Runs without a worker; state in own Postgres |
| Workflow fallback | Inngest (not installed) | "Starting at $99/mo" | Named fallback only |
| Database events | Supabase Database Webhooks | Included in Supabase | Glue; no delivery guarantee |
| Hosting | Vercel Pro | "$20/mo." | Hobby is non-commercial |
| Database hosting | Supabase Pro | "From $25/month" | Paid projects are not paused |
| Local development | Supabase CLI and Docker | Apache-2.0 platform repo | Docker is the only local runtime |
| Testing | Vitest, pgTAP, Playwright | MIT License; Apache License 2.0 | Exit evidence and denial tests |
| CI/CD | GitHub Actions | Free for public repositories | Preview deploys per pull request |

### Requirement fit

| Requirement | How it is met |
|---|---|
| Offline use | Serwist shell and a Dexie outbox with unsynced and failed states. "No map tile offline promise for the pilot." |
| MapLibre maps | OpenFreeMap street view. Aerial mounts only when ESRI_RIGHTS_CLEARED is set; otherwise "Aerial imagery unavailable (rights unresolved)." |
| Photo uploads | Private bucket with RLS on storage.objects, TUS resumable uploads, signed URLs for viewing. |
| Server-side RBAC | RLS on every exposed table. "You change access by inserting or removing rows in role_permissions." |
| Durable workflow | Vercel Workflows with "Maximum run duration: No limit"; workflow_instances is the source of truth. |
| PostGIS geometry | geography(Polygon,4326) footprints with provenance; ST_Area "determined on a spheroid with units in square meters." |
| Versioned estimates | "A BEFORE UPDATE OR DELETE trigger raises for kind='accepted' rows." |
| Audit log | Trigger-based audit.record_version plus action_log; "enabling auditing needs no migration." |
| Pilot-scale cost | "about $45/month of fixed fees before usage (simple sum of the two published figures)." |
| Solo maintainability | "One repo, one language (TypeScript + SQL migrations)"; two vendor dashboards plus GitHub; "no containers, queues, cron daemons or workers to run." |

### Risks

- Vercel Workflows is young (Workflow SDK 5.x, experimental QuickJS runtime). Mitigation: thin orchestrator, Postgres as source of truth, Inngest as fallback.
- Esri rights are unresolved. Attribution is mandatory, and caching, offline and storage terms were not in the pages loaded. Aerial stays disabled until Stage A records the terms.
- OpenFreeMap has no SLA and may "discontinue the Site at any time without notice."
- Supabase Free is unsuitable for the pilot, and Vercel Hobby is non-commercial, so both need paid plans.
- Storage objects are not in Supabase database backups. Photo backup needs its own copy job and restore test.
- JWT role claims refresh only on token refresh, so role changes are not instant. Sensitive routes must re-check the database.
- Vercel function duration (300 s default, 800 s Pro) bounds each workflow step and export.
- Drizzle types only point geometry, so polygon correctness depends on PostGIS tests.
- Serwist's Next.js guide is "meant for webpack"; the build path must be verified early.
- The approved static mock is not in the repository, so Stage B needs it or a reuse decision.
- Property selection depends on Stage A outputs. Address search cannot be promised until a geocoder is authorized.
- PostGIS is GPLv2+. It runs only inside the managed database, which the rights ledger should note.
- Run payloads are retained "7 days after the run finishes" on Pro, so evidence must be written to our tables.
- Three dashboards and usage-based billing. Alerts do not prevent overages.

### How Stage B would be built

Stage B runs as eight bounded tasks, each with exit evidence and no provider spend or sending. The first sets up the scaffold, PWA shell and CI, with no Workflows package yet. The second is the schema migration, with RLS, storage policies and pgTAP tests for cross-company denial. The third covers the map and selection, and the fourth the sourced panel, tested by a Playwright rapid-selection check. The fifth is the honest range in packages/calc. The sixth is + Project, which creates one project even on double taps. The seventh adds photos and exports with server-side denial tests, and the eighth is a recorded demo with checks marked passed, failed or not run.

## Proposal 2: offline-first PWA

A React and Vite PWA reads and writes a local SQLite database that PowerSync syncs from Supabase Postgres with PostGIS. Device writes pass through one Hono API that checks permissions, writes audit rows and enqueues workflow steps. All three judges rejected it for the pilot.

### Components

| Layer | Choice | License or published pricing | Why |
|---|---|---|---|
| Client framework and delivery | React 19, Vite, vite-plugin-pwa | MIT (vite-plugin-pwa; React and Vite not re-fetched) | One codebase for desktop and crew phones |
| Local-first sync | PowerSync Web SDK with Sync Streams | Free "soft limits on usage"; SDK license not verified | Local SQLite, ordered upload queue |
| Database | PostgreSQL with PostGIS on Supabase | Free "paused after 1 week of inactivity" | System of record |
| Auth | Supabase Auth with custom access token hook | Included in plan tiers | Server-controlled claims |
| Server-side RBAC | RLS plus security-definer has_permission() | Included in Postgres | Roles are rows |
| API | Hono on Node 22 | MIT | One write path for permissions, audit and enqueue |
| Durable workflow | pg-boss, workflow_instance, webhook_inbox | MIT | Delayed jobs and dedupe in Postgres |
| Photo storage | Supabase Storage with PowerSync attachments | Included; web attachments alpha | Photos saved locally, uploaded when online |
| Maps | MapLibre, OpenFreeMap Liberty, Esri via proxy | BSD; "completely free"; Esri usage-based | Imagery online only |
| Offline map | Protomaps PMTiles extract | BSD; ODbL Produced Work | Avoids scraping OpenFreeMap |
| Deterministic geometry | packages/domain with Turf.js previews | MIT | Server result wins |
| Hosting | One Fly.io Machine | "Pay As You Go"; no free tier | Keeps pg-boss timers alive |
| Native escape hatch | Capacitor with @powersync/capacitor | Beta per docs | Contingency only |
| Testing | Vitest, pgTAP, Playwright offline tests | Apache-2.0; MIT | Offline and interrupted-upload journeys |

### Requirement fit

| Requirement | How it is met |
|---|---|
| Offline use | Local SQLite keeps reads working with no network; writes queue and drain on reconnect. "Esri imagery is online-only by its terms." |
| MapLibre maps | MapLibre with OpenFreeMap Liberty; Esri raster layers behind a proxied session token; PMTiles for offline. |
| Photo uploads | Capture, then saveFile() writes image, attachment row and inspection link together. "original bytes retained for evidence." |
| Server-side RBAC | "Every write goes PowerSync queue -> uploadData -> Hono API (user JWT) -> Postgres with RLS." |
| Durable workflow | Jobs use "singletonKey = instance id so duplicates cannot double-advance." |
| PostGIS geometry | geometry(MultiPolygon,4326) footprints; plan area from ST_Area(geography); placeholders excluded by constraint. |
| Versioned estimates | "estimate_versions is append-only (trigger raises on UPDATE/DELETE of a version row)." |
| Audit log | "append-only via trigger; excluded from the PowerSync publication so it never syncs to devices." |
| Pilot-scale cost | No fixed total. Supabase Pro is the realistic tier; PowerSync Cloud Free has "soft limits on usage." |
| Solo maintainability | "One language (TypeScript) across PWA, API and domain package"; "Five external accounts total." |

### Risks

- PowerSync web attachments are alpha and the Capacitor SDK is beta. Sync Rules are deprecated in favor of Sync Streams, whose docs still move.
- iOS limits: one syncing tab, OPFS problems in Safari private mode, and Safari-tab eviction after 7 days. The browser may decline persistence, so a 10-day acceptance test is required.
- Esri imagery cannot be cached or taken offline. Location Platform-specific terms remain unverified and must be settled in Stage A.
- OpenFreeMap is donation-funded with no SLA. The Protomaps planet build is about 120 GB, and URLs may change.
- Supabase Free pauses after one week, which silently stops replication. The publication must exclude audit and inbox tables.
- Fly.io has no free tier, and pg-boss timers need a running process.
- Revocation is not instant on a disconnected device. The admin UI must say so, and device wipe must be built.
- The hand-rolled workflow machine puts transition correctness on the team. Decide on DBOS before signatures or payments are wired.
- Unsynced photo originals sit in IndexedDB, so the app needs quota display, archiving and downscaled previews.
- Drizzle predefines only point geometry, so spatial logic needs dedicated SQL tests.
- Five vendor accounts, each with its own key and billing unit.
- Sync Streams membership filtering across companies was not confirmed (a 404 on the URL tried).

### How Stage B would be built

Stage B would be one approved task with one writer and one reviewer, with no payments, e-sign or weather. It starts with a pnpm monorepo, a schema with RLS and storage policies, and the Supabase auth hook. Next come PowerSync sync, the map and selection, the sourced panel, the honest range and + Project. Photos use the PowerSync attachment queue. The exit evidence is Playwright offline tests and pgTAP results, shown in a recorded walkthrough.

## Proposal 3: one-process monolith

One Node.js process runs React Router in framework mode on Express, with PostgreSQL and PostGIS, pg-boss for jobs and Better Auth for sessions and roles. Photos go to Cloudflare R2. Judges 1 and 3 picked this proposal.

### Components

| Layer | Choice | License or published pricing | Why |
|---|---|---|---|
| Runtime | Node.js 26 (fallback Node 24) | Open source; license not re-verified | One language end to end |
| Web framework | React Router v8 framework mode on Express | MIT | Loaders and actions run beside the database |
| Database | PostgreSQL 18 with PostGIS | PostgreSQL License; PostGIS GPL-2.0 | Transactions, constraints and geometry in one place |
| Data access | Drizzle ORM over node-postgres | Apache-2.0 | Reviewed SQL migrations |
| Durable jobs | pg-boss with workflow_instance table | MIT | Transactional enqueue; cron tick for waits |
| Auth and RBAC | Better Auth with organization plugin | MIT | Server sessions; dynamic roles |
| Photo storage | Cloudflare R2 (S3 API) and sharp | "no charges for egress bandwidth"; sharp Apache-2.0 | Zero-egress photo store |
| Map renderer | MapLibre GL JS v6, OpenFreeMap styles | BSD-3-Clause; OpenFreeMap "no SLA" | Street view and 3D context |
| Conditional aerial | Esri ArcGIS Basemap Styles v2 | Metered; "Attribution to Esri and data providers is mandatory." | Off until rights are cleared |
| Validation | Zod 4 | MIT | Every boundary parsed once |
| Calculations | packages/calc, pure TypeScript | First-party code | Money as integer cents |
| Offline | Workbox v7 PWA | MIT | Background sync with idempotency keys |
| Hosting | Render (or Fly.io) with managed Postgres | Plan names given; "Prices not quoted." | One container, one database |
| Testing | Vitest, Playwright | Vitest "free and open source"; Apache-2.0 | Exit evidence as tests |

### Requirement fit

| Requirement | How it is met |
|---|---|
| Offline use | Workbox shell and background-sync queue with idempotency keys. "Revocation takes effect at next sync." |
| MapLibre maps | Layers control: street, aerial behind a flag, and 3D context. Otherwise "the labelled unavailable frame." |
| Photo uploads | "the server issues only after authorize() passes" a presigned PUT; processing runs in a pg-boss job. |
| Server-side RBAC | "every loader, action, upload-URL issuer, download-URL issuer and export route" calls authorize(). "Postgres RLS is an optional later hardening, not required for the pilot." |
| Durable workflow | "Every transition is one Postgres transaction," with rows for waits woken by a one-minute tick. |
| PostGIS geometry | Areas from ST_Area(geography); "CHECK on source kind" blocks placeholder shapes from measurement tables. |
| Versioned estimates | "A BEFORE UPDATE/DELETE trigger (custom SQL migration) raises on any change to a row whose status is accepted or reviewed." |
| Audit log | "Append-only audit_event table"; "a trigger forbids UPDATE/DELETE on audit_event." |
| Pilot-scale cost | "Actual monthly figures are to be measured in Stage F, not promised here." |
| Solo maintainability | "One repository, one language, one process, one database, one Docker image, one deploy target." |

### Risks

- pg-boss deletes jobs idle beyond retentionSeconds (default 14 days). Multi-day waits must live in workflow_instance with a cron tick, and a 30-day wait test is required.
- React Router moved from v7 to v8 within about a year. Pin versions and keep business logic out of route modules.
- Better Auth is young, and dynamic access control is new. Isolate it behind authorize() and keep a static-roles fallback.
- Photo processing and workflow jobs share CPU with HTTP. Limit concurrency and use a WORKER_ONLY instance if needed.
- Esri imagery rights are unresolved. Tokens must not reach the browser unrestricted, and the aerial view stays unavailable until Stage A closes this.
- OpenFreeMap offers no SLA and is donation-funded. The style URL is configuration with an unavailable-frame fallback.
- PostGIS on managed hosts lags the latest release (3.7.0 released 2026-10-30). Write SQL for the host's version.
- Free tiers are unusable: web spin-down after 15 minutes, and free Postgres expires after 30 days. The pilot carries a real monthly cost that must be measured.
- Offline revocation is not instant. Access-duration and device-protection decisions must come before the PWA ships.
- Node 26 entered Active LTS on 2026-10-28. A native dependency could force a fall back to Node 24.
- Solo bus factor: documentation debt is the main risk. Mitigations are SQL migrations in git, CLAUDE.md and Playwright evidence.
- A monolith concentrates security. One authorize() bug exposes everything, so the proposal relies on a route-import lint test, denial audits and a Stage C review.

### How Stage B would be built

Stage B would be eight bounded tasks, each with an acceptance test. The skeleton is Docker Compose with Better Auth, pg-boss and a migration for PostGIS and the audit trigger. The schema includes a database CHECK that blocks placeholder geometry from screening. The map route has a feature-flagged Esri layer that is off by default. The property route cancels superseded loaders. The honest range is a pure function in packages/calc. + Project uses an idempotency key and a persistent folder. Exit evidence is Playwright and Vitest tests, with no live provider calls in CI. Deploy waits for separate approval.

## Judges' scores and rationale

| Proposal | Judge 1 | Judge 2 | Judge 3 | Mean |
|---|---|---|---|---|
| P1: managed web stack | 7.5 | 8.0 | 7.5 | 7.7 |
| P2: offline-first PWA | 5.5 | 5.5 | 4.5 | 5.2 |
| P3: one-process monolith | 8.0 | 7.5 | 8.0 | 7.8 |
| Pick | P3 | P1 | P3 | |

Means are simple averages of the three scores, rounded to one decimal. The rounded means for proposals 3 and 1 differ by 0.1 point.

**Judge 1 (picked P3).** The workflow must be something one person can inspect and repair with plain SQL. P3 keeps waits, transitions and audit in Postgres rows written in one transaction. Judge 1 says P1 wins on operational burden and published cost, but puts the flagship workflow on a 5.x engine with an experimental runtime. It also says Drizzle calls from Server Actions bypass RLS unless claims are set per transaction, which P1 does not address. Judge 1 rejects P2 because it "solves a problem the plan has not yet decided to have." The decision text reads: "Which stack is approved for Stage B: the managed Vercel + Supabase + Vercel Workflows stack, the offline-first PowerSync stack, or the one-process TypeScript monolith (React Router framework mode + Express, PostgreSQL/PostGIS, pg-boss, MapLibre/OpenFreeMap, R2)?" Its recommended answer is to approve P3 with the listed grafts.

**Judge 2 (picked P1).** Judge 2 wants the fewest things that can wake the operator, a fixed monthly figure and tenant isolation that pgTAP can prove. P1 gives all three, at "about $45/month of fixed fees before usage." P3 is a close second and the better design for waits and photo egress. Judge 2 says it leaves authorization in the app and leaves the container, auth emails and backups with Carson. P2 is parked until Decision 20 is decided. The decision text reads: "Do we commit the pilot to the two-vendor managed stack (Next.js PWA on Vercel Pro + Supabase Pro with PostGIS, RLS-enforced roles, Supabase Auth and Storage; about $45/month of published fixed fees before usage), with workflow state held in our own Postgres tables and Vercel Workflows treated as a swappable convenience rather than the source of truth, or do we take on running our own container (Proposal 3) to save a few dollars of usage fees and avoid Vercel lock-in?" Its recommended answer is yes to P1, with P3's grafts.

**Judge 3 (picked P3).** Judge 3 weighs server-side RBAC and PII handling most. In P3 the browser never talks to the database, every response is shaped on the server, and sessions can be revoked at once. Judge 3 says P1's browser-direct access turns any read permission into a bulk export, that RLS cannot limit fields, and that JWT claims lag revocation. P2 copies the whole company to every device, so it is declined. P3's one serious gap is the absence of RLS, so the judge grafts RLS on as a second layer. The decision text reads: "Should permission enforcement live in one server process that is the only thing talking to the database (Proposal 3: React Router + Express + Postgres/PostGIS + pg-boss + Better Auth + R2 on a managed container host), or in database RLS with the browser querying Supabase directly (Proposal 1), or in a device-replicated offline-first stack (Proposal 2)?" Its recommended answer is P3 with RLS as a second layer, separate tables for customer contacts and internal cost, and P2 declined.

### Graft ideas the judges agreed on

Each idea below was proposed by at least two judges.

- **RLS as a second layer behind authorize().** Set the company context per transaction and add pgTAP tests of cross-company denial (J1, J3). J2 also wants a CI check that every business table has company_id and RLS.
- **Client operation IDs and inbound dedupe.** Store a client-generated operation ID on every offline write and audit row. Dedupe provider events by a unique key before any transition (J1, J2, J3).
- **Waits as rows, state in the app's Postgres.** Long waits live in rows woken by a one-minute tick, not in engine sleeps. Workflow state stays in the app's own Postgres, so any engine can be swapped (J2 as a graft; J1 as the basis for its pick).
- **Audit denials and signed-URL and export issuance.** Write these to the audit table, not only successful changes (J2, J3).
- **Offline device hygiene.** Wipe caches and the sync queue on sign-out. Never cache or replicate audit or inbox tables. Say plainly that revocation takes effect at next sync (J1, J2, J3).
- **Nightly database backup with a restore drill.** J2 copies the dump to a second provider with a scripted restore drill. J3 encrypts it before it reaches R2 and locks the bucket to a separate credential (J2, J3).
- **Offline basemap as a PMTiles extract.** Use a service-area extract for offline street maps, not scraped tiles. This depends on Decision 20 (J1, J2).
- **Cost tracking.** J1 asks for a published-fee cost ledger before Stage B. J2 asks for spend alerts from day one and a revisit rule if metered lines exceed the fixed fees for two months (J1, J2).

Ideas proposed by one judge only, so not on the agreed list: own roles and permissions tables behind authorize(), keeping Better Auth for sessions (J1); resumable photo uploads (J1; J2 credits TUS in P1 but does not propose it); a blob-store interface (J2); outbound idempotency keys written before each provider call (J2); a CI test that every business table has company_id and RLS (J2); separate contact and cost tables with their own permissions (J3); MFA for owner and admin roles (J3); a Playwright denial matrix (J3); a TanStack Query selection guard (J1); and offline Playwright tests with setOffline and route.abort (J1).

## Decision for Carson

**Decision for Carson:** Which stack should MERK approve for Stage B: the managed Vercel and Supabase stack (proposal 1), the offline-first PowerSync stack (proposal 2), or the one-process monolith (proposal 3), and with which grafts?

**Recommendation:** The panel, by 2 of 3 judges, recommends proposal 3 with the agreed grafts, including RLS as a second layer and separate tables for customer contacts and internal cost. It recommends declining proposal 2. Judge 2 would approve proposal 1 with the same grafts instead.

The main trade-off is operational burden and fixed fees against ownership of the workflow. Proposal 1 means less to run and a published fixed fee, Vercel Pro "$20/mo." plus Supabase Pro "From $25/month", but its flagship workflow sits on a young engine. Proposal 3 means running one container and owning the workflow in Postgres, and its inputs quote no hosting price.

This is a recommendation; nothing is decided until Carson records the choice in the decision register (G1).

## Decisions this informs

- **G1 (primary):** The platform and technical stack, including which proposal and which grafts.
- **20 (offline):** What works offline. Proposal 2 would make offline the design center, and all three judges defer it. The register already lists minimum field actions Carson can close now.
- **16 (durable payment workflow):** Where workflow state lives: Postgres rows in P3 or Vercel Workflows in P1.
- **10 (versioning):** All three proposals make accepted estimate versions append-only with a database trigger.
- **1 (roles and permissions):** Admin-editable role rows in all three. The judges split on whether enforcement lives in RLS, in authorize(), or both.
- **24 (cost):** Only P1 quotes a fixed monthly figure, about $45. P2 and P3 quote no fixed total, so the cost ledger is still needed.

## Evidence ledger

Each row is one component's doc_url field in the stack files, so some URLs repeat across rows. The quoted text is exact. The stack files record no retrieval dates, so no price here has one. Treat every figure as undated until Stage A dates it.

| Proposal | Layer | Choice | Doc URL | License or pricing as quoted |
|---|---|---|---|---|
| P1 | Web framework / PWA shell | Next.js App Router, TypeScript, app/manifest.ts | https://nextjs.org/docs/app/guides/progressive-web-apps (license: https://github.com/vercel/next.js/blob/canary/license.md) | MIT License |
| P1 | Client data layer | TanStack Query | https://tanstack.com/query/latest/docs/framework/react/overview (license: https://github.com/TanStack/query/blob/main/LICENSE) | MIT License |
| P1 | Service worker / offline shell | Serwist; Dexie.js | https://serwist.pages.dev/docs/next/getting-started (license: https://github.com/serwist/serwist/blob/main/LICENSE); Dexie license: https://github.com/dexie/Dexie.js/blob/master/LICENSE | Serwist: MIT License; Dexie.js: Apache License 2.0 |
| P1 | Map renderer | MapLibre GL JS v6 | https://maplibre.org/maplibre-gl-js/docs/ (license text: https://github.com/maplibre/maplibre-gl-js/blob/main/LICENSE.txt) | BSD 3-clause license text in LICENSE.txt (the file does not label itself; older Mapbox portions are stated as 'BSD-3-Clause') |
| P1 | Street basemap | OpenFreeMap liberty style | https://openfreemap.org/ ; https://openfreemap.org/quick_start/ ; https://openfreemap.org/tos/ | Free public instance (open-source project; donations/support plans); no SLA; offline downloads only if 'at most 3,000 tiles or 50 MB', 'at most 4 parallel requests', 'a unique User-Agent identifying your app' |
| P1 | Lightweight 3D building context | MapLibre fill-extrusion | https://maplibre.org/maplibre-style-spec/layers/#fill-extrusion | Part of MapLibre (BSD 3-clause text) |
| P1 | Aerial/hybrid basemap (conditional) | ArcGIS Basemap Styles service v2 | https://developers.arcgis.com/rest/basemap-styles/ ; https://developers.arcgis.com/documentation/mapping-and-location-services/mapping/basemaps/introduction-basemap-styles-service/ ; https://location.arcgis.com/pricing/ ; https://developers.arcgis.com/documentation/esri-and-data-attribution/ | ArcGIS Location Platform usage pricing: basemap tiles '2M free then $0.15 per 1,000 tiles'; alternative basemap sessions ('a single user of a single application can use a session token to access unlimited basemap tiles', up to 12 hours) billed as session usage; account required |
| P1 | Database + geometry | Supabase Postgres + PostGIS | https://supabase.com/docs/guides/database/extensions/postgis ; https://postgis.net/docs/ST_Area.html ; https://www.postgresql.org/docs/current/datatype-numeric.html ; https://www.postgresql.org/about/licence/ ; https://github.com/postgis/postgis/blob/master/LICENSE.TXT ; https://github.com/supabase/supabase/blob/master/LICENSE | PostgreSQL License; PostGIS 'GNU General Public License, either version 2 or (at your option) any later version' (server-side only); Supabase platform Apache License 2.0; hosting on Supabase Pro 'From $25/month' (Free: 500 MB DB, paused after 1 week inactivity, no daily backups) |
| P1 | Schema / migrations / ORM | Drizzle ORM + drizzle-kit | https://orm.drizzle.team/docs/extensions/pg (license: https://github.com/drizzle-team/drizzle-orm/blob/main/LICENSE) | Apache License 2.0 |
| P1 | Authentication | Supabase Auth with custom access token hook | https://supabase.com/docs/guides/auth/server-side/nextjs ; https://supabase.com/docs/guides/database/postgres/custom-claims-and-role-based-access-control-rbac | Included in Supabase plans: Free '50,000' MAU; Pro '100,000, then $0.00325/MAU' |
| P1 | Authorization (server-side RBAC) | Postgres RLS and authorize(permission) | https://supabase.com/docs/guides/database/postgres/row-level-security ; https://supabase.com/docs/guides/database/postgres/custom-claims-and-role-based-access-control-rbac | Included in Supabase (Postgres feature) |
| P1 | Photos / documents storage | Supabase Storage, private bucket, TUS | https://supabase.com/docs/guides/storage/security/access-control ; https://supabase.com/docs/guides/storage/uploads/resumable-uploads ; https://supabase.com/docs/guides/storage/serving/downloads ; https://supabase.com/docs/guides/storage/serving/image-transformations ; https://supabase.com/docs/guides/storage/uploads/file-limits | Supabase Pro: '100 GB, then $0.0213/GB' file storage; egress '250 GB, then $0.09/GB'; image transformations '100 origin images, then $5 per 1,000'; max file size Free 50 MB / Pro 500 GB |
| P1 | Audit trail | Trigger-based audit schema | https://supabase.com/blog/postgres-audit | SQL pattern inside Supabase Postgres; no separate fee |
| P1 | Deterministic calculations | decimal.js in packages/calc | https://github.com/MikeMcl/decimal.js/blob/master/LICENCE.md ; https://www.postgresql.org/docs/current/datatype-numeric.html | decimal.js: MIT Licence |
| P1 | Versioned estimates | Append-only estimate_versions | https://supabase.com/docs/guides/database/postgres/row-level-security ; https://www.postgresql.org/docs/current/datatype-numeric.html | Postgres feature |
| P1 | Durable, event-driven workflow | Vercel Workflows; workflow_instances table | https://vercel.com/docs/workflows ; https://vercel.com/docs/workflows/concepts ; https://vercel.com/docs/workflows/pricing ; https://vercel.com/docs/workflows/retention ; https://workflow-sdk.dev/docs/getting-started/next ; https://workflow-sdk.dev/docs/configuration/worlds ; https://workflow-sdk.dev/docs/foundations/errors-and-retries ; https://github.com/vercel/workflow | Workflow SDK: Apache-2.0 (GitHub sidebar). Vercel Workflows: Hobby '50,000 events / month included', '1 GB' data written; Pro billed on demand at '$0.02 per 1K events', '$0.50 per GB' written, '$0.50 per GB-month' retained; Queues operations 'First 1,000,000' included on Hobby, usage-based on Pro; run payload retention Pro '7 days after the run finishes' |
| P1 | Workflow engine fallback (not installed) | Inngest | https://www.inngest.com/docs/learn/serving-inngest-functions ; https://www.inngest.com/docs/features/inngest-functions/steps-workflows/sleeps ; https://www.inngest.com/docs/features/inngest-functions/steps-workflows/wait-for-event ; https://www.inngest.com/docs/guides/handling-idempotency ; https://www.inngest.com/pricing ; https://www.inngest.com/docs/usage-limits/inngest | Server: Server Side Public License v1.0 with Apache 2.0 future grant. Cloud plans: Free '$0/mo' ('50k /mo' executions, 30-day max run), Pro 'Starting at $99/mo' (90 days), Business 'Starting at $499/mo', Enterprise 'Custom' |
| P1 | DB-side event emission (optional) | Supabase Database Webhooks | https://supabase.com/docs/guides/database/webhooks | Included in Supabase |
| P1 | Hosting / compute | Vercel Pro project | https://vercel.com/pricing ; https://vercel.com/docs/functions/configuring-functions/duration | Vercel Pro '$20/mo.' (1 TB fast data transfer then from $0.15/GB; function invocations from $0.60 per 1M; active CPU from $0.128/hour); Hobby '$0/mo.' non-commercial; Enterprise 'Custom' |
| P1 | Database hosting / backups | Supabase Pro project | https://supabase.com/pricing ; https://supabase.com/docs/guides/platform/manage-your-usage/compute ; https://supabase.com/docs/guides/platform/compute-and-disk ; https://supabase.com/docs/guides/platform/backups | Supabase Pro 'From $25/month' including '$10 in Compute Credits' (Micro '~$10' per month listed); DB disk '8 GB per project, then $0.125/GB' |
| P1 | Local development | Supabase CLI and Docker | https://supabase.com/docs/guides/local-development ; https://workflow-sdk.dev/docs/configuration/worlds | Supabase CLI open source (Apache-2.0 platform repo); Docker-compatible runtime per its own license |
| P1 | Testing | Vitest, pgTAP, Playwright | https://vitest.dev/guide/ ; https://playwright.dev/docs/intro ; https://supabase.com/docs/guides/database/testing (licenses: https://github.com/vitest-dev/vitest/blob/main/LICENSE , https://github.com/microsoft/playwright/blob/main/LICENSE) | Vitest: MIT License; Playwright: Apache License 2.0; pgTAP runs inside the Supabase CLI |
| P1 | CI/CD | GitHub Actions | https://docs.github.com/en/billing/concepts/product-billing/github-actions | Free for public repositories; private: GitHub Free '$12 USD', Pro/Team '$18 USD' included monthly; Linux 2-core '$0.006' per minute |
| P2 | Client framework / delivery | React 19 + Vite PWA (vite-plugin-pwa) | https://vite-pwa-org.netlify.app/guide/ | vite-plugin-pwa: MIT (site footer). React/Vite: MIT (not re-fetched this session). WebKit storage policy: https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/ |
| P2 | Local-first sync engine (offline core) | PowerSync Web SDK with Sync Streams | https://docs.powersync.com/client-sdk-references/javascript-web | PowerSync Cloud tiers: Free ('Starter plan with soft limits on usage'), Pro, Team, Enterprise; self-hosted: Open Edition and Enterprise Self-Hosted (https://www.powersync.com/pricing). powersync-service repo license: 'Functional Source License, Version 1.1, ALv2 Future License' with a grant of Apache 2.0 on the second anniversary of each release (https://github.com/powersync-ja/powersync-service/blob/main/LICENSE). Client SDK license not verified this session. Related docs loaded: https://docs.powersync.com/sync/streams/parameters , https://docs.powersync.com/integration-guides/supabase-+-powersync , https://docs.powersync.com/usage/lifecycle-maintenance/handling-update-conflicts |
| P2 | Database | PostgreSQL with PostGIS on Supabase | https://supabase.com/docs/guides/database/extensions/postgis | Supabase plans: Free, Pro, Team, Enterprise; 'Free projects are paused after 1 week of inactivity' (https://supabase.com/pricing). PostGIS: GNU GPL 'either version 2 or (at your option) any later version' (https://github.com/postgis/postgis/blob/master/LICENSE.TXT). Drizzle PostGIS docs: https://orm.drizzle.team/docs/extensions/pg |
| P2 | Auth | Supabase Auth with custom access token hook | https://supabase.com/docs/guides/auth/auth-hooks/custom-access-token-hook | Included in Supabase plan tiers above (Free tier includes Auth with social OAuth, basic MFA, custom SMTP). |
| P2 | Server-side RBAC | Postgres RLS and security-definer has_permission() | https://supabase.com/docs/guides/database/postgres/row-level-security | Part of Postgres/Supabase; no separate cost. |
| P2 | API / backend | Hono on Node 22 | https://hono.dev/docs/ | Hono: MIT (https://github.com/honojs/hono). |
| P2 | Durable, event-driven workflow | pg-boss; workflow_instance table | https://pgboss.io/api/jobs | pg-boss: MIT (https://github.com/timgit/pg-boss); queue policies doc https://pgboss.io/api/queues . DBOS Transact TS: MIT (https://github.com/dbos-inc/dbos-transact-ts). |
| P2 | Photo / evidence storage | Supabase Storage with PowerSync attachment queue | https://supabase.com/docs/guides/storage/security/access-control | Included in Supabase plan tiers. Attachments doc: https://docs.powersync.com/usage/use-case-examples/attachments-files (web support marked alpha, v1.33.0+). Signed URL doc: https://supabase.com/docs/guides/storage/serving/downloads . MDN capture attribute: https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Attributes/capture |
| P2 | Maps (online basemap + lightweight 3D) | MapLibre GL JS, OpenFreeMap Liberty, Esri via token proxy | https://maplibre.org/maplibre-gl-js/docs/ | MapLibre GL JS: 3-Clause BSD (https://github.com/maplibre/maplibre-gl-js). OpenFreeMap: MIT project, public instance 'completely free', no API keys (https://openfreemap.org/ , https://openfreemap.org/quick_start/). Esri Basemap Styles: account required, priced per basemap tile or session; pricing page shows a free basemap-tile allowance then per-1,000-tile charges, usage-based with no named tiers (https://developers.arcgis.com/rest/basemap-styles/ , https://location.arcgis.com/pricing/). |
| P2 | Offline field map | Protomaps PMTiles extract | https://docs.protomaps.com/pmtiles/cli | PMTiles format/libs: BSD; Protomaps basemap builds: ODbL Produced Work derived from OpenStreetMap, ~120 GB planet at z0-15, halving per dropped zoom (https://docs.protomaps.com/pmtiles/ , https://docs.protomaps.com/basemaps/downloads). Workbox strategies/ExpirationPlugin: https://developer.chrome.com/docs/workbox/modules/workbox-strategies . Esri offline terms summary (ArcGIS Online, last updated April 21, 2025): https://www.esri.com/content/dam/arcgisonline/docs/tou_summary.pdf |
| P2 | Deterministic geometry / units / dates | packages/domain with Turf.js previews | https://github.com/Turfjs/turf | Turf.js: MIT. PostGIS: GPL v2+ (server-side only). Vitest/TypeScript: MIT (not re-fetched this session). |
| P2 | Hosting | Fly.io single Machine | https://docs.fly.io/about/pricing | Fly.io: 'Pay As You Go' (no monthly platform fee; 'New organizations don't have a free tier or a monthly free usage allowance', trial limited to 2 hours of Machine runtime or 7 days); Managed Postgres plans 'Basic' and 'Performance' (not used; Supabase hosts Postgres); support tiers Community, Standard, Premium, Enterprise. PowerSync self-hosting: https://docs.powersync.com/self-hosting/getting-started |
| P2 | Native escape hatch (not built now) | Capacitor with @powersync/capacitor | https://docs.powersync.com/client-sdks/reference/capacitor | @powersync/capacitor: beta per docs; requires Capacitor 8+, iOS 15+, Android API 24+. MapLibre React Native: MIT (https://github.com/maplibre/maplibre-react-native). PowerSync RN SDK: https://docs.powersync.com/client-sdk-references/react-native-and-expo |
| P2 | Testing / verification | Vitest, pgTAP, Playwright | https://playwright.dev/docs/api/class-browsercontext | Playwright: Apache-2.0; Vitest: MIT (licenses not re-fetched this session). pgTAP usage: Supabase RLS guide above. |
| P3 | Runtime and language | Node.js 26 (fallback Node 24) | https://github.com/nodejs/release | Node.js: open source (license text not re-verified in this session). TypeScript: open source (license not re-verified in this session). |
| P3 | Web / app framework | React Router v8 framework mode on custom Express | https://reactrouter.com/start/modes ; https://reactrouter.com/api/other-api/adapter ; https://reactrouter.com/start/framework/deploying ; https://reactrouter.com/api/other-api/serve ; https://github.com/remix-run/react-router | MIT (GitHub repository license). |
| P3 | Database | PostgreSQL 18 with PostGIS | https://www.postgresql.org/support/versioning/ ; https://www.postgresql.org/about/licence/ ; https://postgis.net/news/ ; https://github.com/postgis/postgis ; https://postgis.net/docs/ST_Area.html | PostgreSQL: PostgreSQL License ('similar to the BSD or MIT licenses'). PostGIS: GPL-2.0 (runs inside the database server; the application talks SQL to it, so it does not change the app's license). |
| P3 | Data access and migrations | Drizzle ORM + drizzle-kit over node-postgres | https://orm.drizzle.team/docs/extensions/pg ; https://orm.drizzle.team/docs/migrations ; https://orm.drizzle.team/docs/kit-custom-migrations ; https://orm.drizzle.team/docs/get-started-postgresql ; https://github.com/drizzle-team/drizzle-orm | Apache-2.0. |
| P3 | Durable jobs and workflow engine | pg-boss plus workflow_instance table | https://github.com/timgit/pg-boss ; https://pgboss.io/api/jobs ; https://pgboss.io/api/queues ; https://pgboss.io/api/adapters ; https://pgboss.io/api/workers | MIT. |
| P3 | Authentication, sessions and admin-configurable RBAC | Better Auth (organization and admin plugins) | https://www.better-auth.com/docs/plugins/organization ; https://www.better-auth.com/docs/plugins/admin ; https://www.better-auth.com/docs/adapters/drizzle ; https://github.com/better-auth/better-auth | MIT. |
| P3 | Photo and document storage | Cloudflare R2 (S3 API) and sharp | https://developers.cloudflare.com/r2/api/s3/presigned-urls/ ; https://developers.cloudflare.com/r2/pricing/ ; https://sharp.pixelplumbing.com/ ; https://sharp.pixelplumbing.com/api-operation ; https://sharp.pixelplumbing.com/api-output | R2: 'Standard storage' and 'Infrequent Access storage' classes; a monthly free tier that 'only applies to Standard storage'; 'no charges for egress bandwidth for any storage class' (prices not quoted here). sharp: Apache-2.0. |
| P3 | Map renderer and street basemap | MapLibre GL JS v6 with OpenFreeMap styles | https://maplibre.org/maplibre-gl-js/docs/ ; https://github.com/maplibre/maplibre-gl-js ; https://maplibre.org/maplibre-gl-js/docs/examples/display-buildings-in-3d/ ; https://maplibre.org/maplibre-gl-js/docs/examples/add-a-raster-tile-source/ ; https://openfreemap.org/ ; https://openfreemap.org/quick_start/ | MapLibre GL JS: BSD-3-Clause. OpenFreeMap: MIT project; public instance free with no API key, donation-funded, 'no SLA'; offline downloads limited to 3,000 tiles or 50 MB per download with at most 4 parallel requests and a unique User-Agent; a 'Pro plan' is described only as possible later. |
| P3 | Conditional aerial imagery | Esri ArcGIS Basemap Styles v2 | https://developers.arcgis.com/rest/basemap-styles/ ; https://developers.arcgis.com/documentation/mapping-and-location-services/mapping/basemaps/introduction-basemap-styles-service/ ; https://location.arcgis.com/pricing/ ; https://www.esri.com/content/dam/arcgisonline/docs/tou_summary.pdf | Proprietary service under Esri's Master Agreement / ArcGIS Location Platform terms. Pricing page shows a free monthly allowance per service (basemap tiles, basemap sessions, static maps) then metered usage; exact figures intentionally not quoted. Attribution to Esri and data providers is mandatory. |
| P3 | Validation and shared types | Zod 4 | https://zod.dev/ | MIT (license badge on zod.dev). |
| P3 | Deterministic calculation modules | packages/calc | https://postgis.net/docs/ST_Area.html | n/a (first-party code). |
| P3 | Offline (plan item 20) | Workbox v7 PWA | https://developer.chrome.com/docs/workbox ; https://developer.chrome.com/docs/workbox/modules/workbox-background-sync ; https://github.com/GoogleChrome/workbox | MIT. |
| P3 | Hosting and operations | Render (primary) or Fly.io Machines and Managed Postgres | https://render.com/docs/compute-plans ; https://render.com/docs/postgresql-extensions ; https://render.com/docs/free ; https://docs.fly.io/mpg | Render plan IDs: web 'free', '0.5c-512mb' (starter), '1c-2g' (standard), '2c-4g' (pro)…; Postgres 'free', '0.1c-256mb' (basic-256mb), '0.5c-1g' (basic-1gb), '1c-4g' (pro-4gb)…. Fly Managed Postgres plans: 'Basic', 'Starter', 'Launch', 'Scale', 'Performance'. Prices not quoted. |
| P3 | Testing and CI | Vitest, Playwright, GitHub Actions | https://vitest.dev/ ; https://playwright.dev/docs/intro ; https://github.com/microsoft/playwright | Vitest: 'free and open source' (license not stated on the page loaded). Playwright: Apache-2.0. |

_Drafted by a writer agent from research results on 2026-11-02; reviewed before commit._
