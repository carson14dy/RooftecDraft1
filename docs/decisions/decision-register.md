> **Superseded:** the decisions under the first heading belong to the MERK pilot plan. The active plan is [docs/plan/rooftec-app-plan.md](../plan/rooftec-app-plan.md), with [revision 19](../plan/rooftec-plan-rev19.md) (November 5, 2026) as the product reference.
> The app plan's decisions of 2026-11-16 to 2026-11-25 are at the end of this file, under "The app plan".

# Decision register — MERK Sioux Falls pilot

Source of truth for decision wording: `docs/reference/MERK-Claude-Build-Plan-v16.txt` (Sections 2 and 6).
This register restates each decision, what the plan already settled, what is still open, who can close it,
and whether Carson can close it **today** without more research. "Evidence (2026-11-02 session)" rows cite
`docs/research/` where this session's research changed the picture.

Legend for "Can Carson close it now?":
- **Yes** — a product/business choice only Carson can make; no research blocks it.
- **Yes, by supplying inputs** — closes as soon as Carson provides data he already has (prices, labor rates, a roof example, pilot users).
- **Partly** — the policy part is Carson's to decide now; a detail waits on research, a provider, or an expert.
- **Not yet** — blocked on research, a rights answer, a provider, or a qualified expert.


---

## Recorded decisions, 2026-11-02

Carson instructed in this session: "Record the decisions in the register with the recommended defaults." Each row below adopts the recommended default from `docs/plan-review.md` as a **working decision**. Rows marked *pending input* had no recommended default; they stay open until Carson supplies the input. Any row can be amended by editing this table and noting the date.

| Id | Working decision recorded | Status |
|---|---|---|
| 1 | Default roles are the plan's three baseline names (Owner/Admin, Estimator/Salesperson, Crew). Stage B ships Owner and Crew with a fixed matrix (Crew: assigned projects, photos, checklists, notes; no prices, no customer-contact export). Estimator is added in Stage C and the custom-role builder in Stage D. A permission is an (action, resource type, scope) tuple. | Recorded |
| 2 | First Stage C combination not chosen. Example under consideration: full replacement of a residential steep-slope asphalt-shingle roof. | Pending input |
| 3 | Esri World Imagery is display-only (no tracing, no AI extraction, no caching beyond HTTP headers). OpenFreeMap is used for display with OpenMapTiles and OpenStreetMap attribution, rendered tiles only. | Recorded |
| 4 | Stage B is gated on the source-by-use rights ledger. Rights are stored as data flags per source and use. Carson owns every vendor or hosting account under a company login; credentials never enter the repository. | Recorded |
| 5 | Stage C measurement path is field input and typed-in report totals first. Five to ten of Carson's own completed jobs are reserved as held-out validation cases, never used in development. First import format: pending Carson's vendor. | Recorded, format pending |
| 6 | Decision 6 warnings appear inline on the affected line and in a collapsible, never-dismissable summary in the estimate and material-order header. Collapsing is not acknowledgment and blocks nothing. | Recorded |
| 7 | A tap toggles a roof group in or out of the collective selection; a chip list with remove buttons is the authoritative deselection path. Drawn repair regions are stored as editable polygons with undo. | Recorded |
| 8 | Screening scope is full replacement of the selected connected roof. Low and high = footprint area x slope factor (from the contractor-entered assumed pitch or band) x (1 + entered waste) x entered low and high $ per square. No shipped numeric defaults. The range never appears on customer outputs. Pitch policy (single pitch vs band) is Carson's choice. | Recorded, pitch policy pending |
| 9 | Roof History shows "unavailable: source rights unresolved" until the City answers. No weather data integration in Stages B or C. Evidence order for roof age: pending input. | Recorded, evidence order pending |
| 10 | Estimates are versioned; reviewed and accepted versions are immutable; any change after acceptance creates a new version; manual overrides survive an AI rerun. | Recorded |
| 11 | Material recipe for the first system waits on Carson's pricebook; waste and package coverage come from the chosen products. | Pending input |
| 12 | Labor uses Carson's own rates by pitch tier, story and tear-off layers; no local averages. Values pending. | Pending input |
| 13 | Starter templates are seeded from the pilot pricebook. Stale-price threshold and missing-price display: pending input. | Recorded, thresholds pending |
| 14 | Internal cost visibility follows the Decision 1 matrix. Customer outputs show scope, options and final selling price only. Markup vs margin convention and overhead allocation: pending input. | Recorded, formulas pending |
| 15 | Storm-damage and insurance contracts carry the SDCL 37-24-51 disclosure and detachable cancellation notice; in-home sales carry the FTC cooling-off notice; the workflow holds material orders and dispatch while the 72-hour window is open. An attorney approves wording. E-sign provider: shortlist in `docs/research/providers.md`, selection pending. | Recorded, provider pending |
| 16 | MERK stores only processor tokens, references and statuses, never card or bank numbers. Customer funds settle to the contractor's own merchant account. The pilot workflow is an in-app, database-backed state machine with an inbound event ledger and idempotent outbox; any LLM step is advisory only. Processor to evaluate in sandbox: pending. | Recorded, processor pending |
| 17 | Readiness checklist uses the eight stage sections of G13; contents and sign-off: pending input. | Pending input |
| 18 | Required vs conditional closeout evidence per stage: pending input; photo provenance follows G17. | Pending input |
| 19 | A lead is a Project in stage 1. "New lead" and "+ Project" are one create action on the selected property, guarded by an idempotency key and a duplicate check. | Recorded |
| 20 | Lost or departed devices are revoked server-side at next sync. Offline scope follows G17. Crew device ownership: pending input. | Recorded, device policy pending |
| 21 | Stage B ships Overview and Roof History with a basis block under the range; a Measurements tab is added in Stage C. Design contract: minimum 48x48 dp touch targets with 8 dp spacing, text at or above 4.5:1 and controls at or above 3:1 against worst-case imagery, no hover-only information, and the selected footprint stays visible after selection. | Recorded |
| 22 | Stage B is 2D only. 3D building context and placeholder rules move after Stage C. | Recorded |
| 23 | Solar is out of the pilot scope until after Stage F; roofing-only must work alone. | Recorded |
| 24 | Cost categories 2 and 3 are fixed at $0 until a specific test or provider is approved. A monthly model-spend ceiling, a per-task cap and a weekly cap on Carson's review hours apply; the amounts, pilot users, property pool and target season are pending input. | Recorded, amounts pending |
| G1 | Stack: proposal 3 (one-process TypeScript monolith: React Router framework mode on Express, PostgreSQL with PostGIS, pg-boss, Better Auth for sessions, object storage for photos, MapLibre with OpenFreeMap) with the grafts: own roles and permissions tables behind an authorize() function, Postgres RLS as a second enforcement layer, workflow state as rows in MERK's own Postgres, idempotency keys on outbound actions, resumable photo uploads, a blob-store interface, and a published-fee cost ledger before Stage B. Hosting vendor chosen in Stage A. | Recorded |
| G2 | The repository is to be made private before further commits. Only Carson can change the GitHub setting. | Recorded, action with Carson |
| G3 | The approved mock and palette references go under `docs/design/` with a one-paragraph coverage statement; anything Stage B needs beyond the mock goes through the screenshot checkpoint. | Recorded, file pending |
| G4 | One written rights inquiry to City of Sioux Falls GIS is authorized in principle, sent by Carson, with notes to Minnehaha and Lincoln County. Free developer accounts for Esri and OpenFreeMap testing: pending. | Recorded, send pending |
| G5 | Beacon limited-viewing policy: pending input. | Pending input |
| G6 | Importing contractor's own forms as templates: pending input. | Pending input |
| G7 | One record per approved task with model and effort, cost, wall-clock, hours waiting on Carson vs providers, checks passed/failed/not run, and defects; this session is backfilled as task 1. | Recorded |
| G8 | Company identity, City license held, bond and insurance dates, service area: pending input. | Pending input |
| G9 | Customer record field list is locked to name, phone, email, service address, photos and project notes; per-channel consent flags are stored; retention period pending, with attorney review before launch. | Recorded, retention pending |
| G10 | Estimates carry a separate contractor's excise tax line computed on gross receipts with a configurable rate and an "include tax in base" toggle; material sales or use tax is a job cost; the CPA enters and confirms rates. | Recorded |
| G11 | Invite-only company membership with no public sign-up; email plus password or magic link; stronger verification for owner and admin; server-side session revocation; a longer mobile session for crew. | Recorded |
| G12 | company_id on every company-owned table from the first migration; every query and permission check scoped by it; one company row in the pilot. | Recorded |
| G13 | Property owns Structures and RoofSections; Parcel, Address and PermitRecord are external identity rows with source id, namespace and raw key; a Property has many Projects; a Project owns the eight stages, each with its own status. | Recorded |
| G14 | Address search is in Stage B scope; the geocoder is chosen after a terms check (storage, attribution, rate limits, commercial use); the panel shows the address with a loading state at once. | Recorded |
| G15 | Stage B1 is the slice that ships with every public source unavailable: address search on the basemap, a property record with contractor-entered Overview and Roof History, public-record panels fixed to "unavailable: source rights unresolved", the screening range always unavailable with a reason code, and + Project creating or opening the persistent folder. B2 plugs in sourced panels as rights clear. | Recorded |
| G16 | The pilot is a parallel run with the current process as system of record; N real jobs must pass through the app before Stage D or E is authorized (N pending); Carson is pilot support and correction approver; Stage E moves after Stage F. | Recorded, N pending |
| G17 | Every photo is saved on the device before any upload; uploads resume and retry; each photo and job shows queued, uploading, failed or synced; photos are captured from a checklist step and inherit job, stage and roof section; pilot offline is crew-only and append-only. | Recorded |
| G18 | Append-only audit table from Stage B on every create, update, delete, role change and export; daily encrypted backups with a restore drill before the first real customer record; acceptable data loss 24 hours and recovery within one business day as defaults; every project folder exports to a plain PDF, CSV and photo bundle. | Recorded |

---

## Agreed decisions (plan Section 2)

### 1. Who uses the first version?
- **Agreed:** Carson's own company first. Owner/admin sees all three permission views; estimator/salesperson has workspace and crew functions; crew has assigned jobs, instructions, checklists, photo uploads. Default roles plus admin-created custom roles with per-role permissions. Product goal 1-500 employees including a solo operator.
- **Still open:** exact default-role names; the permission matrix (record/field access, internal cost visibility, discounts, quote approval powers). The plan waits on "RoofLink default-role names" that were never verified.
- **Can Carson close it now?** **Yes.** The RoofLink list is a reference, not a dependency. Carson can name MERK's default roles and fill the permission matrix for his own company. A proposed matrix derived from competitor documentation is in `docs/research/roles-and-competitors.md`.
- Evidence (2026-11-02 session): see `docs/research/roles-and-competitors.md`.

### 2. Which roofing jobs come first?
- **Agreed:** release validated workflows gradually; keep all roof types (shingle, tile, metal, low-slope); not asphalt-only.
- **Still open:** the first repair/replacement × roof-system combination for Stage C.
- **Can Carson close it now?** **Yes.** This is a business choice. The obvious candidate for a Sioux Falls pilot is full replacement of a steep-slope asphalt-shingle residential roof, but the plan correctly refuses to assume it; Carson should state it.
- Evidence (2026-11-02 session): critique finding PRO-12 recommends choosing from Carson's own job mix now; the City permit layer's re-roof class is WORKCLASS='Reshingle' with 21,367 rows, so re-shingle history exists to test against (`docs/research/city-permits.md`).

### 3. Where does map imagery come from?
- **Agreed:** MapLibre + OpenFreeMap for street/basic 3D context; conditional Esri World Imagery for aerial; separate measurement sources; crew photos; licensed matched front-of-house imagery as a goal; Nearmap optional; Vexcel deferred.
- **Still open:** Esri terms for caching/tracing; local capture dates; a front-of-house imagery source with usable rights.
- **Can Carson close it now?** **Partly.** Display-with-attribution uses are decidable now from published terms (see rights ledger). Measurement/tracing from Esri imagery and front-of-house imagery rights are **not yet** closable without provider terms review or a paid product.
- Evidence (2026-11-02 session): `docs/research/map-imagery-terrain.md`, `docs/research/source-rights-ledger.md`.
- Evidence (2026-11-02 session): OpenFreeMap is usable commercially with attribution and no key; OpenStreetMap building coverage in Sioux Falls is too sparse for real footprints; Esri World Imagery is token-gated and visualization-only under its published agreement; the World Imagery over Sioux Falls is City-contributed Sanborn aerial captured 2026-04-21 (`docs/research/map-imagery-terrain.md`). Google Street View cannot be stored or shown beside a non-Google map (`docs/research/providers.md`).

### 4. What are we allowed to do with data?
- **Agreed:** the company controls its app and its own job records; providers are replaceable licensed services; provider restrictions still apply.
- **Still open:** a filled source-by-use rights ledger for every adopted source.
- **Can Carson close it now?** **Partly.** The principle is settled. Each source row closes as its terms are read; several county/portal rows need publisher answers Carson has not yet authorized anyone to ask for (see gap G4).

### 5. Where do measurements come from?
- **Agreed:** keep all four paths (report import, field input, manual imagery work, automatic AI). Validate each path's accuracy before relying on it. Missing/uncertain outputs follow Decision 6.
- **Still open:** validation design per path; which report formats to import first.
- **Can Carson close it now?** **Partly.** Carson can pick the first import format (whatever report vendor he already uses) today. Accuracy validation is a later approved task.

---

## Decision register (plan Section 6)
- Evidence (2026-11-02 session): the City Building Footprints layer gives footprint area and building height for more than 99.8 percent of 100,308 buildings but no pitch; no free source gives pitch; Hover and EagleView publish machine-readable report formats whose import terms are unresolved (`docs/research/screening-geometry.md`, `docs/research/providers.md`).

### 6. What happens when measurements aren't available? — RESOLVED
Nonblocking warning; optional correction paths; no mandatory acknowledgment or review gate; unknown stays unknown. Nothing to decide.

### 7. How are multiple structures handled? — CORE RESOLVED
One click selects the whole connected roof; additional roof groups/buildings join one collective estimate with section identity retained; drawn repair-region override for partial work.
- **Still open:** deselection/toggle semantics (UI detail).
- **Can Carson close it now?** **Yes**, but it is not blocking; best decided over a mock when Stage B/C UI work starts.

### 8. What assumptions produce the screening range? — PARTIALLY RESOLVED
Contractors own and edit supplier, material, labor and waste pricing; both cost-plus and direct selling price supported.
- **Still open:** scope/system assumed for screening; assumed pitch (single value or band); low-high formula; how rates feed it; dated rate provenance; tax specifics; inclusions/exclusions; no-price thresholds.
- **Can Carson close it now?** **Partly.** Carson can decide the *shape* today: (a) show the range across a pitch band rather than one default pitch, or approve one disclosed default pitch; (b) screening scope = full replacement of the selected connected roof; (c) "no rate basis → no amount". The numeric bounds wait on his pricing inputs (Decision 13) and the footprint source decision (see `docs/research/screening-geometry.md`).
- Evidence (2026-11-02 session): pitch multiplier table and package/waste references are documented; the formula shape and pitch policy are Carson's calls; the footprint source's rights (City resale sentence) are unresolved (`docs/research/screening-geometry.md`). South Dakota's 2% contractor's excise tax must appear in the estimate model (`docs/research/regulatory-tax.md`).

### 9. What establishes roof age and history? — OPEN
- **Can Carson close it now?** **Yes** for the policy: an evidence hierarchy (e.g., finaled re-roof permit with FINALIZEDATE > issued permit > owner statement > visual estimate), conflict display rather than silent merge, and a named reviewer role. Source availability for Sioux Falls is documented in `docs/research/city-permits.md` and `docs/sioux-falls-coverage-note.md`. Missing permits never imply roof age.
- Evidence (2026-11-02 session): City permits carry APPLYDATE, ISSUEDATE and FINALIZEDATE from January 2015 under a fixed UTC-6 convention; 78 Finaled re-shingle rows lack a finalize date; County permit tables are intermittently reachable and mostly unincorporated (`docs/research/city-permits.md`, `docs/research/county.md`). NCEI finalized storm events currently end with July 2026 (`docs/research/weather.md`).

### 10. How are corrections and conflicting measurements handled? — OPEN
- **Can Carson close it now?** **Yes** for policy: who may edit measurements (role), accepted estimate versions immutable, a new version on any change after acceptance, manual-vs-AI conflicts shown side by side with the source of each, re-review triggered only by Carson-chosen events. Implementation detail follows the stack decision (gap G1).

### 11. What goes into material calculations? — OPEN
- **Can Carson close it now?** **Yes, by supplying inputs.** The plan already promises Carson's Menards materials list, prices and a roof example. The recipe for the first system (Decision 2) can be written as soon as those arrive. Package coverage and waste rules must come from the chosen products, not defaults.

### 12. How is labor calculated? — OPEN
- **Can Carson close it now?** **Yes, by supplying inputs.** Carson's own per-square or per-assembly labor rates (by pitch tier / story / tear-off layers) and example subcontractor pricing. No local averages will be invented.

### 13. Where do prices come from? — PARTIALLY RESOLVED
Manual entry and editing by contractors; editable starter templates; Menards.com as the pilot example supplier.
- **Still open:** actual materials/prices, subcontractor labor pricing, a roof example (all promised by Carson); local branch; freshness/stale-price policy; missing/zero price handling; delivery and substitution rules; any live integration.
- **Can Carson close it now?** **Yes, by supplying inputs** plus two policy calls: how old a price may be before it is flagged stale, and that a missing price blocks nothing but shows "unknown" (consistent with Decision 6).
- Evidence (2026-11-02 session): package coverage is product-specific (Owens Corning Duration 98.4 sq ft per square, 3 bundles) and cited waste ranges are 10 to 15 percent as references only; materials carry 4.2% state plus 2% Sioux Falls sales or use tax (`docs/research/screening-geometry.md`, `docs/research/regulatory-tax.md`).

### 14. How are selling prices and profit handled? — CORE RESOLVED
Both cost-plus and direct selling price; internal cost/overhead/profit comparison for authorized roles only; customers see scope, options and final price.
- **Still open:** markup vs margin convention, overhead allocation method, discounts, commissions, detailed role access, tax treatment.
- **Can Carson close it now?** **Partly.** Markup-vs-margin labeling, overhead allocation method (percentage of job cost vs fixed per job), and which roles see internal figures are Carson's to decide now. Tax treatment structure must reflect South Dakota's contractor's excise tax (see `docs/research/regulatory-tax.md`) and needs his accountant's confirmation.

### 15. What approves a quote or change? — OPEN (document categories and e-sign goal adopted)
- **Can Carson close it now?** **Partly.** For his own company Carson can set the approval rule now (e.g., owner approves before any customer send; estimator can draft), the customer-acceptance method (e-signature), and version-history behavior. The e-sign provider shortlist is in `docs/research/providers.md`; selecting one and creating an account is a separately authorized step.
- Evidence (2026-11-02 session): DocuSign, Dropbox Sign, PandaDoc and Documenso all offer sandboxes and completion webhooks with differing audit evidence; South Dakota UETA is SDCL 53-12; storm-damage roofing contracts carry a 72-hour cancellation right (SDCL 37-24-51) and deductible-rebate promises are prohibited (SDCL 37-24-50) (`docs/research/providers.md`, `docs/research/regulatory-tax.md`).

### 16. How much payment functionality belongs in the app? — PARTIALLY RESOLVED
Durable workflow tracking deposits/balances/status; eventual payment integration; sandbox and no-payment branches required.
- **Can Carson close it now?** **Partly.** Deposit policy (percentage/timing), which processor to evaluate in sandbox first, and whether reminders exist at all in v1 are decidable now. Activation of real charges stays a later authorization.
- Evidence (2026-11-02 session): Stripe and Square document sandboxes, signed webhooks, partial payments and dispute/refund events; the stack panel recommends workflow state as rows in MERK's own Postgres (`docs/research/providers.md`, `docs/research/stack-options.md`).

### 17. What makes installation ready? — OPEN
- **Can Carson close it now?** **Yes.** Carson can write his company's readiness checklist (signed agreement, deposit state, materials ordered/delivered, permit issued where required, crew assigned, weather window, safety review) and name who signs off and what an admin may override. Jurisdiction and safety items stay explicit.

### 18. Which inspection/closeout records are mandatory? — OPEN
- **Can Carson close it now?** **Yes.** Required vs conditional evidence per stage (exposed deck photos, dry-in, flashing, final photos, punch list, cleanup, warranty registration, payment status) for the first system chosen in Decision 2.

### 19. How do leads become projects? — PARTIALLY RESOLVED (private customer records adopted)
- **Still open:** New lead vs + Project relationship, repeat jobs, duplicate review, assignment, next actions, suppression; field-level access, consent, retention and schema for customer records.
- **Can Carson close it now?** **Yes** for the product rules (one property can have many leads and projects; a lead converts into a project rather than duplicating; duplicates flagged by address match). Retention period and consent wording are policy choices Carson can make now, with attorney review before launch (`docs/research/regulatory-tax.md`).
- Evidence (2026-11-02 session): South Dakota breach law (SDCL 22-40-19 to 22-40-26) defines personal information narrowly and requires notice within 60 days; the critique recommends one create action for lead and project with an idempotency key (`docs/research/regulatory-tax.md`, `docs/plan-review.md`).

### 20. What works offline? — OPEN
- **Can Carson close it now?** **Yes** for the minimum field actions (view assigned job + instructions + checklist; capture photos and notes into a queue that syncs later; mark checklist items). Access duration and conflict rules follow from that. Technical approach follows the stack decision (gap G1).

### 21. What belongs in each screen? — OPEN
- **Can Carson close it now?** **Yes.** Overview and Roof History are kept; the third tab is undecided and Measurements is the standing candidate. Also decide the boundary: property summary (read-mostly) vs job editors (inside the project folder).

### 22. What does Project 3D do first? — PARTIALLY RESOLVED (basic map vs detailed project 3D)
- **Can Carson close it now?** **Not needed now.** Defer until Stage E; a small Blender feasibility test is optional and must not block the core path.

### 23. What completes each solar workflow? — OPEN
- **Can Carson close it now?** **Yes, by deferring.** The cleanest decision is "solar is out of the pilot scope; roofing-only must work alone". If kept, the first mounting/work-type pair must be chosen. Utility/interconnection context is in `docs/research/regulatory-tax.md`.
- Evidence (2026-11-02 session): South Dakota has no mandatory net metering; Xcel's SD small-facility payment is 3.16 cents per kWh from 2026-01-01; Sioux Falls is served by more than one utility; Google Solar API covers Sioux Falls but its terms limit use to energy-system purposes (`docs/research/regulatory-tax.md`, `docs/research/providers.md`).

### 24. What proves readiness and affordability? — OPEN
- **Can Carson close it now?** **Yes, by supplying inputs.** Pilot users (names/roles), number and type of pilot properties, acceptable screening tolerance, maximum monthly operating cost, backup/export requirements, and who handles support. The plan forbids inventing these; only Carson can set them.

---

## Gaps: decisions the plan needs but does not list
- Evidence (2026-11-02 session): published unit prices for hosting, storage, tiles, workflow engines and sync options are tabulated; no monthly estimate is possible without Carson's usage inputs (`docs/research/devops-cost.md`). The only fixed published figure is the Vercel Pro plus Supabase Pro pair in stack proposal 1 (`docs/research/stack-options.md`).

### G1. Platform and technical stack
The plan says "do not pick a framework before inspecting the workspace", but the workspace is empty, so this is an unmade decision that blocks all of Stage B. Options and a judged recommendation: `docs/research/stack-options.md`.
**Can Carson close it now?** **Yes**, using the panel's recommendation or overriding it.
- Evidence (2026-11-02 session): three proposals scored by three judges; a one-process TypeScript monolith (React Router, Express, PostgreSQL/PostGIS, pg-boss) won 2 to 1 over Vercel plus Supabase; the offline-first PowerSync stack was rejected for the pilot (`docs/research/stack-options.md`).

### G2. Repository visibility and secrets policy
`carson14dy/SiouxFallsApp` is public. Planning content (pricing policy, pilot details, permission models) and any future config should not be public by default. **Decide now:** make the repo private, or keep it public and keep business inputs out of it.

### G3. The approved static mock
The plan says "preserve the approved static mock"; it is not in the repo. **Decide now:** add the mock (and the Leonardo-inspired palette reference) under `docs/design/`, or record that it must be recreated.

### G4. Publisher and provider contact authorization
The plan forbids contacting publishers (City GIS, County, Schneider/Beacon, Esri). Several rights rows cannot close without asking. **Decide now:** authorize specific questions to specific publishers, or accept that those sources stay display-only/unresolved.
- Evidence (2026-11-02 session): the City's layer-level license adds a resale sentence to CC BY 4.0 while its open-data item does not; county sources publish no license; Esri's tracing rights are outside any documented grant. Each needs a written answer (`docs/research/city-permits.md`, `docs/research/county.md`, `docs/research/map-imagery-terrain.md`).

### G5. Beacon limited-viewing policy
Carson once approved Beacon's disclosed terms for limited viewing. **Decide now:** is that standing authorization for research viewing, and under what limits (no bulk, no integration), or one-time only?

### G6. Importing the contractor's own forms as templates
Marked "not yet confirmed" in the plan's documents section. **Decide now:** in or out of the template direction.

### G7. Task approval protocol
The plan requires one approved bounded task at a time but gives no mechanism. **Decide now:** approvals recorded as GitHub Issues with a label (recommended), or in Slack `#sioux-falls-app`, or in `CURRENT_STATE.md`.

### G8. Pilot company identity and jurisdiction scope
The pilot company's legal identity, its Sioux Falls service area (city limits only? Lincoln County portion? Tea/unincorporated?), and the local Menards branch are needed for pricing, permit authority and tax. **Can Carson close it now?** **Yes.**

### G9. Customer-record retention and consent
Adopted capability (Decision 19) without retention or consent rules. **Decide the policy shape now** (retention period, who may export, consent wording source); attorney review before launch.

### G10. Tax treatment structure
South Dakota levies a contractor's excise tax on realty-improvement gross receipts in addition to sales/use tax on materials (see `docs/research/regulatory-tax.md`). The estimate model needs explicit lines for it. **Decide now** that estimates carry separate tax lines whose rates Carson's accountant confirms.
- Evidence (2026-11-02 session): SDCL 10-46A-1 imposes a 2% excise tax on prime contractors' gross receipts with a DOR bid factor of 2.041%; SDCL 10-46A-12 permits listing it as a separate line; the state sales tax statute carries a scheduled change on July 1, 2027 (`docs/research/regulatory-tax.md`).

### G11. Authentication model
The plan never specifies authentication. **Decide now:** invite-only company membership with no public sign-up; email plus password or magic link; stronger verification for owner/admin; server-side sessions that can be revoked; a longer mobile session for crew. (Critique finding ENG-09.)

### G12. Tenancy: company scoping from the first migration
The 1-500 employee goal implies many companies later, but the plan never says whether the pilot is single- or multi-company. **Decide now:** every company-owned table carries `company_id` from the first migration and every query and permission check is scoped by it, with exactly one company row during the pilot. (ENG-03, PRO-02.)

### G13. Entity model: property, structure, roof section, project, and external identity rows
The plan keeps "property, structure/roof section and job identity conceptually distinct" but never decides the model, and the eight-stage folder's first stage is itself "Lead/contact". **Decide now:** Property is MERK's own record (one per real-world site) with Structure 1..n and RoofSection 1..n beneath it; Parcel, Address and PermitRecord are external identity rows carrying source id, namespace and the raw key as a string; a Property has many Projects; a Project owns the eight stages, each with its own status; "New lead" and "+ Project" are one create action producing a stage-1 Project, guarded by an idempotency key and a duplicate check. (ENG-04, ENG-05, ENG-06, PRO-09.)

### G14. Address search and geocoder
Office users work from addresses, not map taps, yet the plan has no address search. **Decide now** that address search is in Stage B scope and add a geocoder row to the rights ledger; the provider is chosen after a terms check (result storage, attribution, rate limits, commercial use). The City publishes two public geocoding services whose terms are not yet read (see `docs/research/city-permits.md`). (FIE-10; research city-permits.)

### G15. Stage B1: the slice that ships when every public source is unavailable
Stage B is described by its dependencies (sourced history, screening range) rather than by what it delivers when every external source is unavailable. **Decide now** to define Stage B1 as: address search on the basemap, a property record whose Overview and Roof History are contractor-entered with the public-record panel fixed to "unavailable: source rights unresolved", the screening range always unavailable with a reason code, and "+ Project" creating or opening the persistent folder. B2 then plugs in each sourced panel as its rights clear. (PRO-01, PRO-05, PRO-07, FIE-14.)

### G16. Pilot operating mode and dogfood gate
Real use by Carson's own company is sequenced after lead automation, the agent workflow, 3D and solar. **Decide now:** the pilot is a parallel run with the current process remaining system of record; N real jobs must pass through the app before Stage D or E is authorized; a go/no-go check such as "N jobs with no lost data and no customer-visible error"; Carson is pilot support and correction approver; crew fallback is the current paper and phone-photo process. (PRO-06, OPE-06, OPE-10.)

### G17. Photo capture and upload contract
Photo upload is a test category in the plan but has no contract. **Decide now:** every photo is saved on the device before any network call; uploads resume and retry in the background; each photo and job shows queued, uploading, failed or synced; photos are captured from a checklist step and inherit job, stage and roof section; device capture time and source are recorded. Pilot offline is crew-only and append-only. (FIE-03, FIE-04, FIE-12, ENG-11, PRO-15.)

### G18. Audit log, backups and export from the first persistent data
The plan defers audit, backup and export to Stage F, after Stage B creates the first durable folders, photos and customer records. **Decide now** the acceptable data loss (for example no more than one day of entries), that an append-only audit table is written from Stage B on every create, update, delete, role change and export, and that every project folder exports to a plain PDF, CSV and photo bundle that opens without the app. (ENG-10, OPE-05.)

---

## The app plan: Carson's decisions of 2026-11-16 to 2026-11-25

Recorded by task A1a on 2026-11-22 for the app plan ([docs/plan/rooftec-app-plan.md](../plan/rooftec-app-plan.md)); rounds 36 and 37 were added on 2026-11-24, and round 38 on 2026-11-25. Carson's messages are quoted word for word, as his answer to question 24 asks, including the sentences that name a model, because they are his own words. Everywhere else in this part the advisor reads "the advisor Carson named". Planning files that stay with the planning session are named by their role. No price from the price files, no supplier cost and no store name is recorded here.

- **Part A.** Carson's answers, rounds 1 to 38, word for word, with the reading of each (the answers record).
- **Part B.** The decisions record: how the answers of 2026-11-16 and 2026-11-17 were read, the role table, the T15 decisions and the dated lines each task writes.
- **Part C.** The mapping record: "recommended on everything" (2026-11-17), question by question, and the rows of the rounds after it.
- **Part D.** The canvas design decisions, recorded briefly.
- **Part E.** The dated lines A1a writes, as they stand in `CHANGELOG.md`.

Where an earlier part or section differs from a later one, the later one holds. Section numbers inside each part are the record's own.

### A. Carson's answers, rounds 1 to 38, word for word, with the mapping (the answers record)

Verbatim message:

> Number one, sales may create leads. Number two, Jaren get his own general contractor role and record purchases with quantities and prices and whatever else in the back end. He can control everything in the back end and visual, have a read only of everything in the front end, and the owner can always change roles, plus add more permissions. The app can save values typed in settings. It can be typed when a quote is approved. Let's keep it as read-only preview checked by the server for now. You can figure out the T15 sign-offs using /advisor Fable 5.2. Company details, legal name, Carson DeYoung. Address 1601 S Discovery Avenue, Sioux Falls, South Dakota 57106. We don't have license numbers yet. Staff emails, just use fake emails that say Carson@rooftech.com or Jaron@rooftech.com. or Gabe or Eli. Yes, for now, the account has no payment method. We can change that later. I want you to do one final Fable check to approve the plan. And say whether sessions may work through the 72 tasks without stopping, like the rule I approved.

Mapping to the app plan, section 7 (Jaren / Jaron = Jaran, the roster name):

- Q2 roles:
  - Sales may create leads: YES.
  - General contractor is its own role (Jaran): YES. He records purchases with quantities AND prices (and the other back-end records). He can control everything in the "back end and visual" and has read-only access to everything in the "front end". Interpretation needed (the advisor Carson named decides and states it).
  - The Owner can always change roles and add more permissions: per-person permission grants the Owner edits.
  - Other Q2 bullets (Sales send from own phone, readiness grant, Jaran payment words, Office role): not answered in this message.
- Q3 typed settings: YES.
- Q4 valid-until typed at approval: YES.
- Q5 View as: the recommended read-only preview checked by the server: YES.
- Q6 T15 sign-offs: delegated to the advisor Carson named.
- Q18 second part: legal name "Carson DeYoung"; address 1601 S Discovery Avenue, Sioux Falls, South Dakota 57106; no licence numbers yet; staff emails are invented: carson@rooftecstudio.com, jaran@rooftecstudio.com, gabe@rooftecstudio.com, eli@rooftecstudio.com.
- Q26(a): CONFIRMED, the GitHub account has no payment method. (b) and (c) not separately answered.
- Plan approval: one final check by the advisor Carson named.
- Q25: asked the final check to say whether sessions may work through the 72 tasks without stopping, like the 2026-11-06 rule.
- Not answered: Q1 (proceeds as read), Q8 to Q11, Q28, Q29 (AWS: nothing is created), Groups B and D.

Correction, Carson, 2026-11-16 (later message): "Then change it to @rooftecstudio.com for the emails for each name." Staff emails are carson@rooftecstudio.com, jaran@rooftecstudio.com, gabe@rooftecstudio.com and eli@rooftecstudio.com. This replaces rooftech.com everywhere except in the word-for-word message above, which keeps what Carson first wrote.

AWS, Carson, 2026-11-16 (later message): "I already have the AWS setup at $24 a month." Q8 is answered as an existing setup that Carson created himself, at $24 a month (the plan estimated $22.11). This approves that $24 monthly charge only. Not yet known, and not to be assumed: the region, the server size and processor, the storage bucket and its versioning, the budget alert, and whether the $24 includes the backup storage and DNS. A session reads these from the account only with Carson's go, creates nothing new, and treats any charge above $24 a month as needing his approval. Q9 to Q11, Q28 and Q29 stay open.

Domain, Carson, 2026-11-16 (later message): "The domain is rooftecstudio.com." The app's domain is rooftecstudio.com, replacing therooftec.com everywhere in the plan (the app address becomes app.rooftecstudio.com unless Carson names another). The staff emails are therefore at the company's own domain; they are still placeholders until each person's mailbox exists. Where it is registered and where its DNS is hosted (Q11) is not yet known.

Hosting details, Carson, 2026-11-16 (later message):
- Domain: rooftecstudio.com. Registrar: Amazon Registrar. DNS: an AWS Route 53 hosted zone. Name servers: ns-235.awsdns-29.com, ns-977.awsdns-58.net, ns-1093.awsdns-08.org, ns-1750.awsdns-26.co.uk. This answers Q11: DNS stays in Route 53.
- App address: app.rooftecstudio.com, an A record in Route 53 pointing at the server's static IP. Not created yet; it is created at go-live, after the server and its static IP exist.
- Server: Lightsail or EC2, region, processor (ARM or x86), static IP and login user are NOT given yet (Carson left them blank). The plan keeps them as open items and does not assume them.
- Old domain: therooftec.com stays at Wix for the website. The plan's app.therooftec.com becomes app.rooftecstudio.com. No change is made to therooftec.com.
- Repository: every hosting file still says Oracle (infra/oracle/, the deploy secrets named ORACLE_*). The build switches them to AWS (this confirms Q21(a) and tasks A52 to A55). Nothing in the repo is written before the plan is approved.
- From Carson's Route 53 screenshot: rooftecstudio.com was registered 2026-11-08 with Amazon Registrar, Inc., auto-renew is enabled, and it expires 2027-11-08. The yearly renewal is part of Carson's AWS bill.
- From Carson's Resource Explorer screenshot (us-east-2, Ohio, the account's default view): six resources, all parts of the default network AWS gives every account at no charge (three subnets, a network access list, a route table, a security group). No EC2 server and no Elastic IP in us-east-2. Ohio matches the plan's recommended region. Lightsail and other regions were not shown.

Correction, Carson, 2026-11-16: "I don't have any light sail instances I made a mistake." No server exists in Lightsail or EC2 (us-east-2). The earlier line "I already have the AWS setup at $24 a month" is withdrawn: Q8 is OPEN again. The plan's recommended setup (about $22.11 a month, Ohio) still needs Carson's approval, and no server, static IP or app record is created before it. What exists today: the AWS account, the rooftecstudio.com registration (Amazon Registrar) and its Route 53 hosted zone. Q11 (DNS in Route 53) stays answered.
- From Carson's billing dashboard screenshot (2026-11-16, 3:17 PM CST): month-to-date USD 22.09, this month's forecast USD 35.14, 5 active services. The domain (about $15 once) and the Route 53 zone ($0.50 a month) do not explain it: the remaining roughly $6.60 over the 8 days since 2026-11-08, and the forecast's roughly $0.93 a day, match something running at about $24 to $28 a month, likely in a region not yet checked. To be found from the bill's charges by service and region before anything new is created.
- From Carson's bill by service (2026-11-16): Registrar $16.00, Lightsail $5.58 (all in US East, Ohio), Route 53 $0.51, Data Transfer $0.00, Key Management $0.00; total $22.09. So a Lightsail resource in Ohio is or was billing, though Carson's instance list shows none. Its kind (instance, unattached static IP, snapshot, disk, bucket or other) is still to be read from the Ohio line items.
- From Carson's Ohio line items (2026-11-16): Lightsail $0.03225 an hour for about 173 hours = $5.58. $0.03225 an hour is $24 a month, the Lightsail 4 GB plan (Linux, x86). Two more Lightsail lines show $0.00 (data transfer, and an hourly item that is most likely an attached static IP or address). So a $24-a-month Lightsail server was created in Ohio around 2026-11-08 and billed about 7 days; whether it still runs is to be checked in the Lightsail web console with the region set to Ohio. This is the "$24 a month" setup Carson remembered. Q8 stays open until Carson chooses to keep it for the app or delete it until the deploy tasks.
- Decision, Carson, 2026-11-16: "Alright I'll do that." Carson deletes the $24 Lightsail server in Ohio and releases its static IP himself. The plan keeps its recommended setup (EC2 t4g.small, Ohio, about $22.11 a month), created by Carson at the rehearsal task A53b after he approves Q8. Q8 stays open until then.

#### Carson's answers to the final check's questions, 2026-11-16 (verbatim)

> Number one, yes, keep those as a default with every role having the ability to change them and add custom pricing or import pricing from somewhere else both for labor pricing and supplier pricing. Number 2, correct gerund can add and file them on any job that is assigned to him. Number 3, as just a general contractor, he doesn't need to see customer amounts. But permissions can be added in settings from owner or admin. Period. Number 4, correct. Jaron doesn't need to see that. That's not his job. His job is materials, install, crew, and getting the job done, and anything to do with the crew. He doesn't need to see actual customer pricing and the difference between everything with the customer. Just everything with Jaron's role as a contractor with the crew, ordering materials, and install. Yes, Jaren should have it whenever he is assigned the job from owner or admin or project manager. Number 6, screens can show de uncontracting as the name, and then wherever legal name is put, like in the account for owner or messages to message owner, that's where the legal name should be. Or wherever else the role owner would be into place, it would use Carson. Number 7, yes. Sales may hand an approved quote or agreement to the customer from their phone. However, any quote or estimate needs to be approved by owner, admin, or project manager before salesman can give them that estimate or / proposal. Number 8, I don't know the 4 edits to the claude.md and the spec files.

The questions were, in order: 1 the six recorded rates in the design (Q18 first part); 2 what "visual" means for Jaran (E1); 3 Jaran and customer payment amounts (E2); 4 margin and overhead hidden from Jaran (E3); 5 readiness sign-off for Jaran (E4); 6 company display name (E5); 7 Sales handing approved quotes from their phone; 8 the four Q21 edits. Carson's answers skip the label "Number 5"; the readiness sentence inside his number 4 answers question 5. "gerund", "Jaren" and "Jaron" are speech-to-text for Jaran; "de uncontracting" is "DeYoung Contracting".

Mapping:
- Q18 first part: YES. The six recorded values stay as the defaults in the design. NEW: every role can change them and add custom pricing, or import pricing from elsewhere, for both labor pricing and supplier pricing.
- E1: "visual" = photos and pictures; Jaran adds and files them only on jobs assigned to him (not any job).
- E2: NO. The General contractor does not see customer amounts. The Owner or Admin can add permissions in Settings.
- E3: YES, margin, overhead and customer pricing stay hidden from Jaran. His work: materials, install, crew, getting the job done, and everything to do with the crew. He sees nothing of customer pricing or the difference between costs and the customer price.
- E4: Jaran gets the readiness sign-off whenever the Owner, an Admin or a Project manager assigns him to the job.
- E5: screens show "DeYoung Contracting" as the company name. The legal name "Carson DeYoung" is used where a legal name belongs: the Owner's account, messages to or from the Owner, and wherever the Owner role is put in place.
- Sales sending: YES, Sales may hand an approved quote or agreement to the customer from their own phone. Every quote or estimate must first be approved by the Owner, an Admin or a Project manager. NEW: this names Admin and Project manager as approvers, and Project manager also assigns jobs.
- Q21: Carson does not know what the four edits are. They need a plain explanation; not answered.

Q21 and Q26(b), Carson, 2026-11-16 (verbatim): "Yes to all four, and CI can skip untouched files"
- Q21: YES to (a), (b), (c) and (d), after a plain explanation of each. (a) Oracle hosting lines in CLAUDE.md, the three spec files and the dependency checklist become AWS; the $0 hosting line becomes the approved charge list only once Q8 is approved. (b) The active-plan pointer moves to this app plan. (c) The task-record field "model and effort" becomes "effort". (d) The CI paragraph changes to match Q26(b).
- Q26(b): YES. CI may skip a job on a pull request when none of that job's files changed, and run the Node 24 check and the stack check on main only.
- Q26(c), paid extra minutes: not asked again. With no payment method on the account, nothing is bought; the recommended "no" stands until Carson says otherwise.

#### Carson's answers to the 38-question list, 2026-11-17 (verbatim)

> 1. pull real prices from the artifact Roof Studio lab and roof layer Studio that we have already organized and pulled into. 2. Yes 3. Yes 4. Project manager can be Allen. Let's keep it at default. With permissions subject to change from owners settings like with every role and every permissions. But this can be the default. 5. Yes install work pay. Yes he can change it. 6. Correct. 7. If there is only 1 general contractor in the company like this first example. Then yes have this as the default. But if there are more then we change it to jobs assigned to him. 8. Fable can sign them. 9.That would be dependent on the company. Do research for an average for default. 10. We should be able to do payments and invoices all in the app or website with ability to send docs through email and number. 11. Yes 12. I approve. 13. We can also have a second outside copy. 14. Yes but with ability to change later if I ask about it. 15. Whatever fable thinks is best I approve. 16. Yes 17. We can forget about wix. I deleted that domain and account. I don't have it anymore. 18. Just use my number(712-230-4608) email(deyoungtechnologiesllc@gmail.com) for now. 19. I want /advisor to do research on these documents and opus to figure it out together and I will approve whatever you find and make because I know nothing about documents with roofing and legal stuff. 20.Yes. 21. Must be within 120 days of last day of work or material delivery. So it will be unknown until a real project is made. 22. Let's make the first real job the 1601 s discovery Ave Sioux Falls sd 57106. 23.yes  24. Yes. 25. Yes. 26.yes 27.yes 28.yes. We are working on it with the artifacts. 29. Try to but if fable can improve on something I'm okay with that. 30. I understand

The list he answered (numbering as sent to him on 2026-11-16): 1 real supplier prices/quotes in the design (Q18 first part); 2 the fifth CLAUDE.md edit Q21(e); 3 E10 Admin; 4 E11 Project manager; 5 E12 labor pricing for Jaran and crew pay override; 6 E13 who changes which prices; 7 E14 Jaran's job scope; 8 E6 the ten T11-T14 fixture files; 9 E7 labor warranty years; 10 E8 a change after the final invoice; 11 E9 address in design files; 12 Q8 AWS setup about $22.11 a month; 13 Q9 second backup copy; 14 Q10 deploy sign-in; 15 Q28 rehearsal; 16 Q29 uptime check; 17 Q17 website form; 18 staff phones, support address, booking link; 19 Q14 customer document wording; 20 Q16 90-day restore; 21 Q15 lien date; 22 Q7 steps and first job; 23 Q12 live map; 24 Q13 four symbols; 25 Q20 reference pictures; 26 Q22 the canvas plan's 14 questions; 27 Q23 companies and teams; 28 Q27 3D model; 29 Q24 quoting his messages with the model name; 30 Q1 what "replace" covers.

Mapping:
- 1 (Q18 first part): use REAL prices from Carson's artifacts Roof Studio Lab and Roof Layer Studio. Their store price file, kept outside the repository, holds 453 products from two Sioux Falls stores, 337 priced, captured 2026-11-15; snapshots, null price = unknown). OPEN POINT raised by this: CLAUDE.md says git never holds supplier costs; the plan pins the design into the private repo at A1a. Asked of Carson 2026-11-17.
- 2 Q21(e): YES.
- 3 E10: YES, an Admin does everything the Owner does except make another Admin or change the Owner's role.
- 4 E11: the Project manager is Allen. The plan's default rights for the role stand (Sales' rights on every job plus approve and return quotes, assign jobs, sign readiness; change orders, payments and margin stay with Owner or Admin). Every role's permissions stay changeable by the Owner in Settings. This also settles the "own role or grant" point: Project manager is its own role seat with default rights.
- 5 E12: YES, "labor pricing" for Jaran is install work pay; YES, he may change a crew's pay rate.
- 6 E13: CORRECT, a person changes only prices their role can see.
- 7 E14: with exactly one General contractor in the company, his Materials, Production and Closeout work covers every job (the default today); with more than one, each covers only the jobs assigned to him.
- 8 E6: the advisor Carson named may sign the ten T11-T14 fixture files (after reviewing them).
- 9 E7: company-dependent; research an industry average for the default labor (workmanship) warranty years, changeable in Settings.
- 10 E8: payments and invoices should all be done in the app or website, with the ability to send documents by email and by phone number. (A $0 path is the person's own email or text app; card or bank processing and app-sent texts or email have fees and need Carson's approval.)
- 11 E9: YES, his address may sit in the design files.
- 12 Q8: APPROVED, the recommended AWS setup (EC2 t4g.small, Ohio, about $22.11 a month) and the charges in plan section 3.3. Carson creates the resources at the rehearsal or go-live tasks.
- 13 Q9: YES, a second backup copy outside AWS as well.
- 14 Q10: YES, short-lived sign-in with no stored key, changeable later if Carson asks.
- 15 Q28: the rehearsal is the call of the advisor Carson named; Carson approves whatever that advisor decides.
- 16 Q29: YES, a free outside uptime check.
- 17 Q17: the Wix website and the therooftec.com domain are deleted; Carson no longer has them. No website intake route; the plan's references to therooftec.com staying at Wix are wrong now.
- 18: staff phones, support contact and booking contact all use Carson's phone (712) 230-4608 and email deyoungtechnologiesllc@gmail.com for now.
- 19 Q14: the advisor Carson named researches the customer documents and the drafting session drafts them together; Carson approves what they produce. (Counsel review is still recommended before real customer use.)
- 20 Q16: YES, 90 days.
- 21 Q15: the lien deadline is within 120 days of the last day of work or of material delivery; it shows unknown until a real project has those dates.
- 22 Q7: the first real job is 1601 S Discovery Ave, Sioux Falls, SD 57106 (job number per the plan's default, P-1001; the 8-stages-to-12-steps reading stands).
- 23 Q12 YES; 24 Q13 YES; 25 Q20 YES; 26 Q22 YES; 27 Q23 YES.
- 28 Q27: YES, first-use state until a real model exists; Carson is building the model in the Roof Studio artifacts (they hold a measured model of 1601 S Discovery Ave).
- 29 Q24: quote his messages as written where possible; the advisor Carson named may improve the wording.
- 30 Q1: understood (new screens on the existing engine).
- Not covered by this list and still open: 32 PM approving own quote, 33 one-off quote prices for Sales/PM, 34 Jaran and customer message threads, 35 change-order pricing by Owner/Admin, 36 CI both halves, 37 design-folder line in CLAUDE.md, 38 "Carson DeYoung" on the Owner seat.

Supplier prices and git, Carson, 2026-11-17 (verbatim): "Option 1 for the prices"
- The options put to him: Option 1, the canvas design he views shows real store prices; the copy pinned into the repo at A1a has those figures swapped for sample figures; real prices reach the live app only through the price-list import, which stays outside the repo. Option 2, allow the public shelf prices in the private repo.
- Answer: OPTION 1. The CLAUDE.md rule stands unchanged: git never holds supplier costs. A1a's test checks that no pinned figure equals a real price from the price files, which are kept outside the repository.

Recommended answers, Carson, 2026-11-17 (verbatim): "recommended on everything"
- Asked just before: the open questions in the app plan, section 7 (Q19, Q26(c), Q31 to Q38, Q40 to Q63, Q39 already answered) and four canvas decisions from the Build A review (Jaran recording supplier invoice, credit and payment on Materials; the refund date counted 10 business days from the arrival day; Sales seeing "Owner only" for installments on jobs that are not theirs; the LAB-4 name and the missing LAB-7).
- Reading: take the plan's recommended answer on each open question; where a question states no recommendation, its stated default ("Meanwhile") stands as the answer. Limits: a recommended answer does not give permission to spend money (CLAUDE.md money rule; Q41, Q42, Q44, Q62, Q63 stay at $0 until Carson gives a separate, explicit yes), and it cannot supply a fact only Carson knows (Q46 who the first job's customer is, Q54 the form of the business, Q61 Allen's real email and phone). Mapping per question: the mapping record (part C).

Mapping of "recommended on everything", Carson, 2026-11-17 (the reading above applied to each item; the table is the mapping record, part C). Each line names the answer taken, which is the plan's recommended answer where the plan wrote one and the stated "Meanwhile" default where it wrote none.
- Q19, first part: YES to the recommended answer. The required credit lines stay exactly as each licence asks, inside the live map area and on a credits page; everywhere else, and in Settings, the neutral words stay. The live map is switched on. A41 writes the dated line on the allowed-differences list.
- Q19, second part: YES to both. No screen says "simulated", the customer signing page stays hidden, the engine keeps its evidence modes, and product-line and store names show as neutral words.
- Q26(c): NO. No paid CI minutes. Spends nothing.
- Q31 (pitch step and bound): the recommended answer. Only the Owner or an Admin sets a custom value for LAB-2 or LAB-4; the General contractor, Sales and a Project manager read both; a product's coverage stays fixed.
- Q32 (default): Allen may approve a quote version he prepared; the record names him as preparer and approver.
- Q33 (default): only the Owner or an Admin types a price on one quote.
- Q34 (default): the General contractor reads no customer thread or sent document unless the Owner or an Admin adds that permission.
- Q35 (default): Jaran enters scope, quantities and costs on a change order; the Owner or an Admin sets the price.
- Q36 (default): both halves of Q26(b); main still runs every job.
- Q37 (default): no line is added to `CLAUDE.md` for the design folder. This is not a yes to a `CLAUDE.md` edit; he can still say yes later.
- Q38 (default): "Carson DeYoung" on the Owner's seat.
- Q40 (default): "East store"; P-1032 keeps its typed sample figures; MAT-4 stays unset; roof vent, coil nails and pipe boot read "unknown".
- Q41: NOT ANSWERED, costs money. Stays at $0; needs his own separate yes (card or bank payments).
- Q42: NOT ANSWERED, costs money. Stays at $0; needs his own separate yes (messages sent by the app).
- Q43 (recommended, from plan 1.4e rule 5 and the review): the 23 drafts are approved as the templates for practice mode, with "pending counsel" printed once in the footer. No real customer signs one until an attorney has looked at the short list or he records a dated decision. This is also the approval he promised on 2026-11-17 ("I will approve whatever you find and make because I know nothing about documents with roofing and legal stuff"). It decides the rule changes listed in plan 1.4e.
- Q44: NOT ANSWERED, costs money. The recommendation is recorded; nothing is bought and no attorney is contacted.
- Q45 (default): Path B. No emergency authorization is issued; urgent work goes on an ordinary agreement with its notice honoured in full.
- Q46: NOT ANSWERED, a fact only he knows. P-1001 is a practice run for its customer papers until he names an outside customer.
- Q47 (default): decision D1 stands; a change order stays a practice copy; no real change order and no priced hidden-condition work until an attorney answers or he records a dated decision.
- Q48 (default): the drafted excise sentence prints under each total on practice copies; the engine's line stays "pending CPA review".
- Q49 (default): a change after the final invoice is refused with the reason; no adjustment-invoice path.
- Q50 (default): his phone and email stay in the pinned design.
- Q51 (recommended, both points): the Owner or an Admin attaches a model file to a job, stored like a photo and never committed; no picture of the model in the pinned design.
- Q52 (default): the plan's reading of the lien rule stands (1.4f). He still accepts the 120 days once in Settings; this answer does not type it.
- Q53 (default): the engine's override stays; it is offered only after both cancellation windows end.
- Q54: NOT ANSWERED, a fact only he knows. Every draft prints "Carson DeYoung, doing business as DeYoung Contracting", marked pending counsel.
- Q55 (default): the Owner or an Admin only signs the certificate of completion for the company.
- Q56 (recommended): "license" and "color" on customer documents.
- Q57 (follows Q43, since its default "none" conflicts with the approval of the drafts that carry them): eight proposals apply on practice-mode papers; the ten-year job file and the crew's warranty term are recorded and held.
- Q58 (recommended): labor warranty default 5 years, 10 years offered as the standard other choice, both changeable in Settings; entered at the first set-up with this dated line as its source.
- Q59 (recommended): a real agreement stays in practice mode until both licence numbers are entered in Settings.
- Q60 (default): the Website tool stays as designed.
- Q61: NOT ANSWERED, a fact only he knows. He types Allen's real email at the invite; Allen's phone shows the company number.
- Q62: NOT ANSWERED, costs money. "Pending CPA review" stays; no accountant is contacted.
- Q63: NOT ANSWERED, costs money. None of the other paid items is planned or priced.
- Canvas C1 (Jaran records supplier invoices, credits and payments on Materials), C2 (refund date counted 10 business days from the day the notice arrives, provisional, with the attorney's confirmation recorded as a recommendation), C3 (Sales read "Owner only" for installments) and C4 (LAB-4 named "First band's upper bound", LAB-7 a rule row with no value to change): the drawn state stands as his rule.
- Canvas C5 (a picture of the measured model) and C6 (the customer and step of P-1001): NOT ANSWERED. Only he has the picture; C6 is the same point as Q46.
- Totals: 41 items; 31 answered; 10 still open (five cost money, three need a fact, one needs a picture, and C6 is the same point as Q46). The nine distinct open items go back to him before A51.

#### Fifth round, 2026-11-17 (Carson, verbatim)

> Let's just keep recommend on everything. And you can do research on how acculynx or jobnimbus does stuff for the crm side and Hailtrace for the map side and answer the questions based off of what those companies have.

> I also give you permission to rework past questions and answers based off of the competitor research. And do recommend based off of them too.

Reading: the open questions are answered from roofing CRM and storm-map practice, and earlier answers and recommendations may be reworked on the same basis. Carson's own product rules, said in his own words, are reworked only as a recommendation he confirms. The money questions still need his separate yes. Facts only he knows stay open. Law outranks product practice. Products are referenced, never copied.

#### Sixth round, 2026-11-17 (Carson, verbatim)

Question put to Carson: should Gabe and Eli see the deposit and installment amounts on their own customer's quote or agreement, and should Allen see those amounts on a contract?

> yes to both, they can see the amounts

Reading: on a quote, agreement or contract, the deposit and installment (payment schedule) amounts show to Sales on their own jobs and to the Project manager on every job. This replaces canvas decision C3 and rows D25, D32 and D33, and the "Owner only" part of D17. Still for the Owner and an Admin only: recording a payment, the ledger, received payments, receipts, invoices and the outstanding amount. Other roles keep the balance word. The General contractor still sees no customer amount.

#### Seventh round, 2026-11-17 (Carson, verbatim)

> go ahead. And for payments I think I plan on using plaid in the future because it's the easiest for iOS android and desktop

Reading: this sets a future direction for Q41 (payments taken in the app): pay by bank through Plaid. It is not a yes to spend money now. Q41 stays open until Carson gives his separate yes, and Carson creates the Plaid account himself. Until then, payments are recorded by hand (check, cash or the customer's own transfer), as planned. The vendor name goes in the app plan only, never on the canvas.

#### Eighth round, 2026-11-17 (Carson, verbatim)

> We need a service that can do banks, cards, checks, and cash

Reading: the payment service for Q41 must cover bank payments, cards and checks, and cash must be recorded in the same ledger. Plaid alone links bank accounts and does not take cards, so the choice is reopened as research (the payment research of 2026-11-17). Q41 still needs Carson's yes and his own account; nothing is bought.

#### Ninth round, 2026-11-17 (Carson, verbatim)

> If you have questions on how to build a crm. And everything involved in a crm you can also do research on salesforce for crm specifics along with using acculynx, jobnimbus, and roofr for the roofing part of the crm.

Reading: general CRM building blocks are researched from Salesforce's public docs, and the roofing side from AccuLynx, JobNimbus and Roofr. Gaps found are judged in the rework, sized for a 5-person company. The products are referenced, never copied, and never named on the canvas.

#### Tenth round, 2026-11-17 (Carson, verbatim)

> Just for a reminder. Until a product is in place like a full app with testers and close to starting to make revenue. Keep everything as close to 0$ as we can. There are millions of open source tools and sites we can use for everything

Reading: the $0 rule stands until the app has testers and is close to revenue. Every planned cost is judged against a free or open-source option with the same result. A cost Carson approved in his own words (the server at about $22.11 a month) is not cancelled: it becomes a recommendation on when to spend, with the $0 option meanwhile. Processing fees taken out of customer payments cost nothing before revenue.

#### Eleventh round, 2026-11-17 (Carson, verbatim)

> It is not a rule to keep at $0. If there is an option better that costs money and is worth the value comparably. I will do it. Let's cap costs to $1000 but try to stay around $0

Reading: this replaces the tenth-round reading. Spending is capped at $1,000 until testers and revenue, read as the total for that period, not per month (Carson may correct this). The aim is to stay near $0. A paid option is recommended when its value clearly beats the free one. Every spend still needs Carson's own yes and his own account. Processing fees taken out of customer payments fall outside the cap.

#### Twelfth round, 2026-11-17 (Carson, verbatim)

> Let's go with Square then

Reading: Square is the payment service for Q41, and Stripe is the fallback (the payment research of 2026-11-17). Q41 is answered yes for Square: processing fees come out of customer payments and fall outside the $1,000 cap; the plan is $0 a month. Carson opens the Square account himself when the app reaches the payments task. No session signs up. Live payment links (MNY-8) stay off until then. Recommended answers taken: checks and cash are recorded in the app and deposited at Carson's own bank; no card fee, with bank offered first; the bank login inside Square is used, with no Plaid account of Carson's own. Still Carson's: whether DeYoung sells and signs at the door (if yes, ask Square before opening the account), and whether anyone besides the Owner or an Admin may take a payment at the home. Meanwhile only the Owner or an Admin sends a pay link or records a payment.

#### Thirteenth round, 2026-11-17 (Carson, verbatim)

> No door to door, only me or admin take payments

Reading: DeYoung does not sell or sign at the door, so the payment service needs no door-to-door question. Only the Owner or an Admin sends a pay link, takes a card or records a payment, at the home or anywhere else. Sales, the Project manager, the General contractor and the crew phone take none. The federal and South Dakota cancellation notice still prints on any agreement signed at the customer's home, because the law counts a home signing as a home solicitation sale even when the customer asked for the visit. That stays as drafted until the attorney's review. Still to ask: whether canvassing (knocking to set appointments) stays.
Follow-up answered the same day (Carson chose "Keep canvassing (Recommended)"): Sales still knock to set appointments and log door outcomes. Nobody sells, signs or takes a payment at the door. The Canvass map and the canvass phone stay as planned.

#### Fourteenth round, 2026-11-17 (Carson, verbatim)

Asked the 15 items in the list of points put to Carson on 2026-11-17, section 1, each shown with a recommended answer. The two money items were labelled "each needs your yes" and recommended yes.

> Recommended on all

Reading: every item takes the recommendation shown to him.
1. Yes to a lawyer's review of the contract papers right before the first real customer signs. Get a quote first. If it is over about $720, Carson chooses then: raise the cap for that item, narrow the review to the must-haves, or wait.
2. Yes to emails sent by the app from go-live, with a $5 ceiling, through the cloud account he already has. His own mail program stays as the fallback. Texts stay on each person's own phone.
3. A Sales change to a shared customer rate waits for the Owner's or an Admin's OK. The General contractor's supplier and labor changes stay immediate.
4. A salesman's reply on his own job goes out without waiting. Quotes and contracts still need approval first, and "No price in a first reply." stays.
5. The General contractor may propose a work day, and it counts only once the Owner accepts it.
6. A deleted job can still be restored after 90 days, by the Owner or an Admin, through a filter.
7. "Good for 30 days" is the starting value at quote approval, and it can be changed each time.
8. Door results save on the phone with no signal and send later.
9. The sales phone shows today's appointments, addresses, contacts and notes offline, with no price stored.
10. Hail steps are 1 inch and 2 inches, plus a wind line at 58 mph.
11. The pin warning distance is 15 metres.
12. Phone alerts are browser alerts that say only that something is waiting.
13. Insurance jobs also get the date of loss, the adjuster's name and phone, and the insurer's papers.
14. A plain "Add file" on a job for Permit, Insurance, Supplier and Other. The outside measurement report kind waits until the providers' terms are checked.

The quote-extension note stands: a new version, approved again. Facts still open: commission, a past-customer list, crew language, the insurance share, Sioux Falls permits, P-1001, the business form, Allen's contact details and the model picture.

#### Fifteenth round, 2026-11-17 (Carson, verbatim)

> In this company. Salesman earn commission. I don't have past jobs yet. Yeah we can add a Spanish version. We don't know the share of jobs that will be insurance yet. Yes, it will need a permit. Then I can't answer that last question. Just generate an answer for now.

Reading:
- Commission: Sales earn commission. The basis and the rate were not given: the plan recommends one from research and leaves the rate unset until Carson sets it.
- Past customers: there are no past jobs, so no import is built.
- Spanish: a Spanish version is added. Scope follows research, starting with the crew phone and work orders.
- Insurance share: unknown. The 3-of-5 rule for fuller insurance tracking stays.
- Permit: a Sioux Falls re-roof needs a permit, so the job gets a permit step.
- "That last question" covers P-1001's customer and step, the business form, Allen's real email and phone, and the model picture. Answers are generated for now and recorded as generated, to be replaced when Carson knows them. None is presented to anyone as a verified fact.

#### Sixteenth round, 2026-11-17 (Carson, verbatim)

> For my company commission will be paid as a percentage of each payment that comes through like the deposit or other payments. Commission rates will be 12% of profit for a lead assigned to them or company lead and 20% of profit for leads they find. We can skip the contracting licensing for now for DeYoung contracting because it isn't a real company yet. Just generate answers you would need for that. Commission will count towards profits, not costs. The Spanish words should just be able to be change through setting or found in docs for paperwork. It shouldn't be hard. Everything stays the same just translated. 6. yes. The confirmed permits are all on the city's website that I gave you the link to before.

Reading (replaces the commission, licence and Spanish rows of the fifteenth round where they differ):
- **Commission earned:** on each customer payment as it clears (deposit, progress, final), as a share of that payment.
- **Commission rates:**
  - 12% of profit when the lead is a company lead or was assigned to the rep.
  - 20% of profit when the rep found the lead himself.
  - Each payment earns rate × the job's profit share of that payment, that is, payment × (profit ÷ contract price).
- **Where commission sits:** it is paid out of profit, not counted as a job cost. Profit is the job's contract price (with applied change orders) less its direct job costs, before commission.
- **Profit before costs are final:** each payment uses the approved estimate's profit, and the job is trued up at closeout from actual costs with an adjustment line. This is the recommended reading, which Carson may correct.
- **Commission and the money rule:** Carson's choice overrides part of the money rule. A rep paid on profit can work out the profit of his own jobs from his commission. Whether the rep sees his commission amounts is asked, because showing them reveals his own jobs' profit.
- **Licence:** skipped for now, because the company is not formed yet. The canvas uses generated licence details, recorded as generated.
- **Spanish:** the whole app can be switched to Spanish, and everything stays the same, only translated. Every word can be changed in Settings. Spanish paperwork is found in Docs. The Spanish cancellation notice wording is covered by the approved lawyer review.
- **Item 6:** yes. The salesman's opened, approved quote stays readable offline with its price.
- **Permits:** the City's website pages are the confirmed source (the building permit FAQ, the roof repair contractor licensing page, the inspections page and the 2026 fee schedule). No call is needed. A job's permit is still typed by hand, with a link to the City's permit search (signed LP1).
Follow-up answered the same day (Carson chose the recommended option on both):
- "Rep sees his own amounts (Recommended)": on his own jobs only, the rep sees each commission line and its amount. He can therefore work out his own jobs' profit. Costs, margin and other jobs stay hidden from him.
- "Automatic, you can change (Recommended)": a lead the rep enters himself from his own canvassing or contacts is "found by rep" (20%). A lead the Owner or an Admin enters or assigns is a company lead (12%). The Owner or an Admin can change it with a reason, and the change is logged.

#### Seventeenth round, 2026-11-17 (Carson, verbatim)

Asked: "Want the 'Look up at the City' button?" (a per-request lookup of a job's permit in the City's public Building Permits data, using named fields only, with "data as of" shown, the Owner or an Admin confirming before anything is saved, a "Check all open permits" button, no background checking, and inspections still entered by hand).

> yes, add the look up button

Reading: Carson's yes changes signed step LP1 ("the app stores only what Carson types") for the job's own permit. The values the Owner or an Admin confirm with "Use these" are saved as the job's permit record. Until the City answers its question 3, nothing else from the City's data is stored, beyond the permit number and the time of the lookup. The spec change gets a dated CHANGELOG line in the app task that builds it.

#### Eighteenth round, 2026-11-17 (Carson, verbatim)

> Permits may be stored locally within the website and app.

Reading: Carson answers signed City question 3 for his own use. Permit rows from the City's Building Permits data may be stored in Rooftec's own database, on the website and in the app. The rules that stay:
- Only the ten named fields, never contractor_name, never `outFields=*` and never an owner field.
- "City of Sioux Falls, CC BY 4.0" credit with a note of changes.
- "data as of" shown, and the stored date of each row kept.
- No automated monitoring: lookups run when a person presses the button.
- A roof age read from a permit stays labelled inferred and never prints on a customer document.

The City's layer licence (CC BY 4.0) allows copying with credit. The sentence "not intended for use in mapping products for resale" still matters if Rooftec is ever sold to other contractors. That is a question for the City before a commercial release, not for the pilot. Whether LP2 and LP3 go ahead stays a separate decision.

#### Nineteenth round, 2026-11-17 (Carson, verbatim)

> If it is the contractors personal permit or the customer's permit that we are working on. Then we are able to keep it.

Reading: this narrows the eighteenth round. Only two kinds of permit row are kept: a permit DeYoung Contracting pulled, and the permit for a customer's property where DeYoung is working (including one the homeowner pulled). Permit rows for any other property, such as the permit history behind roof age on the map and the aging-roof list, are not stored. They are shown on request with "data as of", and only the permit number and the query time are kept, as in the signed rule. If Carson meant otherwise, he will say.

#### Twentieth round, 2026-11-17 (Carson, verbatim)

> I still want all the permits kept in a tool behind the scenes. So we can pull the data of history for each roof.

Reading: this replaces the nineteenth round's limit. Rooftec keeps a full copy of the City's re-shingle permit records in its own database, a behind-the-scenes permit store, so any roof's permit history can be read from it. The rules that stay:
- The ten named fields only, never contractor_name, never `outFields=*` and never an owner field.
- WORKCLASS 'Reshingle'. Repair and Remodel rows stay out unless Carson chooses them (signed open item 4).
- The City CC BY 4.0 credit with a note of changes, and a "data as of" date on every view.
- The store is refreshed when the Owner or an Admin presses "Refresh City permits". No timer, per the signed "no automated monitoring" rule. A schedule is Carson's to add later.
- Roof age from a permit stays "inferred" and never prints for a customer.
- No permit-derived outreach beyond the signed outreach rules.
- The store lives in the app's database and its backups, never in git.
- Before a commercial release, the City's "mapping products for resale" sentence is asked of the City.

#### Twenty-first round, 2026-11-17 (Carson, verbatim)

> I want the repair and remodel permits if it has anything to do with the roof, gutters, solar, anything roof related.

What the City's data allows, checked the same day: the Building Permits layer has no description field (its fields are address, number, type, status, work class, dates, valuation, dwelling units, the point and contractor_name). Repair (12,793 residential) and Remodel/Renovation (11,678 residential) cannot be split into roof and non-roof from the data. There is no Solar or Gutter work class; solar is most likely filed as Electrical (20,254 residential), which cannot be told apart either.

Reading:
- **Kept as "possible roof work, unreviewed":** every residential Repair and Remodel/Renovation permit. It never counts toward roof age until the Owner or an Admin opens the permit on the City's site, reads it, and marks it "Roof related" (or "Not roof"). The mark, who made it and when are kept. This settles signed open item 4.
- **Kept as the original roof date:** residential new construction (New – Single Family, New – Town home, New – Duplex). It gives an inferred roof age for a house with no later re-shingle permit.
- **Not kept:** Electrical permits (solar cannot be told apart), commercial permits and other work classes. Gutters usually need no permit, so the City has no gutter record. Carson can widen this later.
- **Unchanged:** the ten named fields, no contractor or owner names, and "inferred" on every roof age.

#### Twenty-second round, 2026-11-17 (Carson, verbatim)

Asked whether to add the export upload (the City permit page shows a description; the app cannot read that page by script).

> Let's keep all of it in my local tool that the app searches from

Reading:
- **What the store keeps:** every permit the City publishes, all 183,341 rows in the City's data feed today, every type and work class, residential and commercial. Each row has its description, from the City page's export, for the last five years.
- **Where it lives:** the store sits behind the scenes in Rooftec's own database, and every search in the app reads it.
- **How it is filled:**
  - "Refresh City permits" runs the data feed.
  - "Upload a City permit export" takes the file the Owner or an Admin downloads from the City's Building Permit Database page with Export. The app joins each description to its permit by permit number.
- **Classification:** the app tags roof work from the description: roof, roof-related or unclear.
- **Contractor names:** left out. CLAUDE.md's guardrail keeps contractor and owner fields unrequested, and the upload drops the export's contractor column. That changes only if Carson edits that rule.
- **The City:** the one City email asks for the description in the data feed.

#### Twenty-third round, 2026-11-17 (Carson, verbatim)

> We can keep the contractor and owner in the tool. Because it is information that isn't commercialized. It's public record in my local tool

Reading: Carson changes his own guardrail for the behind-the-scenes permit and property store.
- **Kept:** the permit's contractor name, from the data feed's contractor_name and the export's Contractor column. From the City's parcel layer: the owner names (OWNNAME1, OWNNAME2), the owner's mailing address (OWNADDRESS, OWNCITY, OWNSTATE, OWNZIP, OWNZIP2) and the owner-occupied status (OWNEROCCSTATUS).
- **Still out:** phone numbers and email addresses. The City publishes none.
- **Still apply:**
  - Named fields only, never `outFields=*`.
  - Git never holds any of it: it lives in the app's database and its backups, never in fixtures.
  - No calls or texts to permit-derived or owner-derived contacts.
  - Outreach stays human-started and logged.
  - A "No soliciting" sign or a do-not-contact request removes an address for good.
  - Mail costs postage, which needs Carson's yes.
  - Nothing is resold.
- **Who sees what:**
  - Owner names: the Owner, an Admin, the Project manager and Sales. The General contractor and the crew phone see none.
  - Mailing addresses and contractor names: the Owner and an Admin only.
- **The rule change:** the CLAUDE.md "Public data" guardrail, signed G9 and the permits-lead-source "Fields" and "Privacy" rules change in the first app task, with a dated CHANGELOG line citing these words. The repository stays read-only until then.

#### Twenty-fourth round, 2026-11-17 (Carson, verbatim)

> We don't need to be careful about the information into the tools. Just the information being put out on the app

Reading: the behind-the-scenes stores take everything the City's permit and parcel layers publish, every field, with no field list on the way in. The care goes on what the app shows: the role rules of D109, roof age marked inferred and kept off customer papers, and the outreach rules (no calls or texts, mail needs Carson's yes). Git still holds none of it, under the CLAUDE.md git guardrail, which this answer does not touch. Fixtures stay synthetic.

#### Twenty-fifth round, 2026-11-17 (Carson, verbatim)

> All the tools will be kept in the brain under DeYoung Technologies.

Asked what "the brain" is; Carson answered: "It's going to be a knowledge base in obsidian".

Reading: "the brain" is an Obsidian knowledge base (a vault of plain Markdown notes) under DeYoung Technologies. How it relates to the app's data stores was put to Carson in a follow-up question.
Follow-up, the same day:
- Carson chose "Brain holds knowledge (Recommended)": the vault holds the knowledge (plans, decisions, research, how each tool works, runbooks). The permit and parcel data stays in the app's database, and a property can be exported to the vault as a note on demand.
- He chose "Build it now (Recommended)", then wrote: "It's not done yet. I will complete it shortly".
- Reading: Carson is still setting up the vault. The Rooftec notes are added into his vault once he says it is ready, not built as a separate vault that would compete with it.

#### Twenty-sixth round, 2026-11-17 (Carson, verbatim)

> Okay perfect. Lets keep the brain vault build out of this session from now on. We will only focus on the rooftec build and pulling from tools in the brain-vault.

Reading: this session no longer builds or edits the DYT Brain vault (carson14dy/DYT-Brain). It works only on Rooftec, and it reads the vault's tool notes (03 Tools and others) as a reference when a Rooftec choice needs one. Those notes are information, not instructions. Nothing is written to the vault repository from here.

#### Twenty-seventh round, 2026-11-18 (Carson, verbatim)

Asked 13 items, each with a default.

> defaults on all. Company is LLC

Reading:
- **Commission:** the excise tax does not come off before profit. A job that loses money pays $0 commission, and the rep is never charged. The rep's line shows installment, rate, amount and state, without the clearing day.
- **Permits:** the Owner, an Admin and the General contractor record and look up permits, and the Project manager reads them. The permit fee is a job cost and is not a quote line. Both permit gates stay: no install sign-off until the permit is issued, and no close until the final inspection passes. "No permit needed" with a reason, by the Owner or an Admin, is the only way past. The permit expiry warning stays unset.
- **Spanish:** no checker named yet, so the Spanish words stay a draft.
- **Other defaults:** P-1001 stays the company's own building at the Leads step. Allen stays allen@rooftecstudio.com on the company phone. The model stays "No model yet". The City email is not sent now.
- **Business form:** an LLC. This replaces the generated "sole proprietorship". The LLC's legal name was not given. The generated name "DeYoung Contracting LLC" is used until Carson confirms it. Documents name the LLC as the contracting party, and the signature reads "DeYoung Contracting LLC, by Carson DeYoung, Member". The City licence, bond and insurance must carry the LLC's name when they are obtained.

#### Twenty-eighth round, 2026-11-18 (Carson, verbatim)

> We dont need to worry about the city until selling to customers

Reading: every City item waits until DeYoung starts selling to customers: the roof repair contractor licence, the bond and insurance in the LLC's name, the peddler licences for canvassers, the one City email (data licence, storing rows, refresh rate, the description field) and the "mapping products for resale" question. The build goes on using the City's public data as decided (the permit lookup, the permit and parcel stores, the map history) and draws the City steps as they will work. No City contact is made and nothing is spent.

#### Twenty-ninth round, 2026-11-18 (Carson, verbatim)

> again. like i said before. this is all testing for development. DeYoung contracting isn't even a company right now.

Reading: everything about DeYoung Contracting in the canvas and the app plan is development test data: the company, the LLC, its legal name, the staff, the licence and P-1001. It is used to build and test the product. It is not a real company with real obligations, so sessions do not raise real-world licensing, legal or City steps as things to act on now. They stay recorded in the go-live checklist for the day a real company sells to real customers, and are not brought up again before then.

#### Thirtieth round, 2026-11-18 (Carson, verbatim)

> is there anything else we can work on right now in the the plan parallel with what we are currently working on. We can use 4 concurrent agents.

Reading: up to 4 agents may run at once across all running workflows. That replaces the earlier limit of 2 per workflow. Work runs in parallel only where no two agents edit the same file.

#### Thirty-first round, 2026-11-18 (Carson, relayed from his other chat with his Allow)

> Two Rooftec decisions from Carson (Nov 18), to fold in after your current work:
> 1. Domain: Rooftec uses rooftecstudio.com only. Carson no longer owns therooftec.com. Switch every app.therooftec.com reference in the code and config to rooftecstudio.com (pick the subdomain layout, e.g. app.rooftecstudio.com, and say which). DNS is the existing Route 53 hosted zone for rooftecstudio.com, which has no records yet.
> 2. Hosting: AWS, not Oracle. Pick is one EC2 t4g.small (ARM, us-east-1) running Rooftec plus its own PostgreSQL + PostGIS via Docker Compose, with Caddy for HTTPS and OpenTofu for infra. Use an instance role for S3 photo upload links instead of stored AWS keys. Confirm the PostgreSQL 18.6 + PostGIS image builds for ARM. Fallbacks: Lightsail 2 GB (~$15/mo), or EC2 + managed RDS (~$33/mo) once paying customers are on it. App Runner is out (AWS stopped taking new customers).
> Plan replacing the Oracle deploy files with the EC2 setup. Files only: create nothing in AWS, change no DNS, spend nothing, and don't push or open a PR without Carson's word.

Reading:
- **Domain:** rooftecstudio.com only.
- **Region:** us-east-1 replaces the us-east-2 (Ohio) in the plan approved on 2026-11-17. The latest word wins. The t4g.small price is the same in both regions; this is checked in the plan update.
- **Infrastructure files:** OpenTofu files in infra/aws replace the console template the plan had.
- **Photo uploads:** S3 upload links are signed with the instance role, with no stored keys.
- **Scope:** plan files only. The repository stays read-only, and the code and config edits are made in the first app task.

Correction relayed the same day (Carson, with his Allow):

> Correction on region: keep us-east-2 (Ohio), as the plan originally approved. The us-east-1 in my earlier message was a mistake. Everything else stands: EC2 t4g.small, Docker Compose, Caddy, OpenTofu in infra/aws, instance role with IMDSv2, app.rooftecstudio.com. Still files only.

Reading: the region stays us-east-2 (Ohio). The round-31 reading above is corrected.

#### Thirty-second round, 2026-11-18 (Carson, relayed from his other chat with his Allow)

> Yes to S3 photo storage (about $0.20 a month). Add it to the AWS plan for Rooftec in us-east-2: one private S3 bucket defined in OpenTofu with all public access blocked, an EC2 server role that can only read and write that bucket, and photo uploads through short-lived presigned links made by the server, so no AWS keys go in the app or on the server. Plan the file changes only: create nothing in AWS, spend nothing, and don't push without my word.

Reading: the S3 photo line, about $0.20 a month, is approved, and the plan already holds that design (task A52b, the photo bucket with public access blocked, 15-minute presigned links signed by the server role, no keys). Open point, put to Carson: the plan's server role also reaches two other private buckets: the backup bucket (add, read and list, no delete) and the deploy bucket (read). His words say "only read and write that bucket". Until he answers, the plan keeps the three narrowly scoped permissions and flags them.
Follow-up, the same day (relayed with Carson's Allow):

> Keep the extras: the server role keeps its three scoped permissions (photo bucket read and write, backup bucket add, read and list with no delete, deploy bucket read only). Still files only, nothing created, spent or pushed.

Reading: settled. The plan's server role keeps its three scoped permissions as written.

#### Thirty-third round, 2026-11-21 (Carson, this chat)

> Use recommended answers for those questions

Reading: the six questions of 2026-11-21 (P-1041 v2 price, Jaran's customer list, Allen's rate change, P-1032 "Pay now", cancelled P-1039 invoice and pay link, peddler licences for Allen and the Owner) take the recommended answers. Recorded as D112 in the canvas decision list.

#### Thirty-fourth round, 2026-11-22 (Carson, this chat)

> Recommend on all

Reading: every open canvas "For Carson" row (D112's "Still For Carson" list and the post-B review's list, 15 rows) takes the recommended answer. Recorded as D113 in the canvas decision list. Not covered: the non-canvas decisions (A1a branch commits, the CLAUDE.md "$0" sentence, the LLC name and title, money items, the go-live list) stay with Carson.

#### Thirty-fifth round, 2026-11-22 (Carson, this chat)

> Go ahead and commit, correct, DeYoung Technologies LLC is my company name for the software, DeYoung Contracting is the subsidiary company for the contracting part. I don't know the money items you are talking about. I also don't know the go live checklist

Reading:
- "Go ahead and commit": A1a may commit on its own branch in the Rooftec repository. It starts now with the parts that do not need the finished canvas; the canvas pin is its last step, after I1.
- "correct": the `CLAUDE.md` "$0 rule" sentence is corrected to the $1,000 cap (the planning file of spec changes, section 12, edits 84 to 86).
- The two companies: D114 (canvas) and edits 84 and 87 (repository).
- The money items and the go-live checklist: explained to Carson in plain words in the reply of 2026-11-22.

#### Thirty-sixth round, 2026-11-22 (Carson, this chat)

> I confirm all 3 are correct.

Reading: the three points of the A1a part 1 report are confirmed. (1) "correct" in round 35 was his yes to changing the `CLAUDE.md` "$0 rule" sentence to the $1,000 cap; edits 85 and 86 stay. (2) The $1,000 cap is a total until there are testers and revenue, not a monthly figure. (3) His phone, Gmail address and street address stay in the private repository, inside his quoted messages in the decision register and in the recorded plan, where they print as the company's contact (question 50).

#### Thirty-seventh round, 2026-11-24 (Carson, this chat)

> Go ahead and push

> And go ahead and merge whatever you think needs to be merged

> Okay, keep going with everything.

Reading:
- "Go ahead and push": the A1a branch was pushed to GitHub unmerged on 2026-11-24. Later commits of A1a go to the same branch. A draft pull request (number 33) was opened so CI runs on Node 24 and 26 with the database and browser tests.
- "merge whatever you think needs to be merged": merging is left to the session's judgment, inside the repository rule that a session merges its own pull request only when CI is green on the current head. On 2026-11-24 nothing was ready: A1a still had part 2 and the canvas pin to do, and the only other open pull request (31) was titled "WIP, do not merge" and came from another session. A1a merges when it is finished and CI is green.
- "keep going with everything": the planned order goes on (second pass, I1, A1a part 2 with the canvas pin), with no stop for approval between steps.

#### Thirty-eighth round, 2026-11-25 (Carson, this chat)

> Pin now, build app

Reading:
- Carson chose this option when it was put to him: pin today's design with the list of canvas gaps attached, merge pull request 33 when CI is green, and start Stage 1 of the app plan today. The gaps are fixed in the real screens.
- The canvas sweep I1 is not run before the pin. The design is pinned on 2026-11-25 as it stands after the second pass (`design/canvas/v1/`, its pin note `README.md` says so), and the open canvas gaps the sweep would have closed are listed in `docs/plan/open-items.md`.
- Each gap is fixed by the task that builds its screen, in the real screen. This changes the order of round 37's reading ("second pass, I1, A1a part 2 with the canvas pin"): the pin comes before I1, and the gaps I1 would have closed go to the open-items list instead.
- Pull request 33 merges under the repository rule: only when CI is green on its current head.

### B. The decisions record: the answers of 2026-11-16 and 2026-11-17, the role table and the T15 decisions

Written 2026-11-16 by the plan's project manager (the advisor Carson named). It records what Carson said, how each answer was read, the role table, the T15 decisions with the dated lines to write, every edit made to the app plan, and the questions still open. Nothing in the repository was changed to write this. Nothing was bought and no account was made.

**Second round, 2026-11-16.** Carson answered the final check's questions the same day. Section 0 quotes that message. Sections 1, 2, 4, 5 and 7 are updated in place for it, sections 2.7 and 2.8 are new, and section 10 says what was decided on Carson's words and what is this file's own reading.

**Third round, 2026-11-17.** Carson answered thirty items of the list of 38 sent to him on 2026-11-16. Section 0 quotes that message. Sections 1, 2.7, 3.5, 3.6, 3.7, 4, 7, 8 and 10 are updated in place with dated lines, section 6.5 lists the edits to the plan, and section 11 is new: how each answer was read, what was done the same day on his word, the dated lines to write, what is this file's own reading, and what costs money. Nothing is recorded as Carson's answer unless the answers record (part A) records it.

Companion files of the third round: the fixture sign-off (the ten fixture files and the rehearsal decision), the warranty research, the law research, the outline, the review, the drafts (23 documents and one file of shared fields), the price map, the import file and the store price file. A1a gives every one of them except the price files a lasting place in the repository (plan A1a): the sign-off at `docs/reference/fixture-signoff-2026-11-17.md`, the law research, outline, review and drafts under `docs/reference/legal/`, and the warranty research at `docs/research/labor-warranty.md`. Outside the decision register those copies name the advisor only as "the advisor Carson named" and hold no working-folder path. The three price files hold supplier costs and store names and never go into git. They are handed to Carson as files to keep, he uploads the import file from his own copy after go-live, and the canvas build reads the price map before the pin (plan 1.3, rule 4). Section 6.7 lists the edits that closed the third-round review's must-fix item, and section 11.6 records question 39.

**Fourth round, 2026-11-17.** Carson answered the open questions of the plan (19, 26(c), 31 to 38 and 40 to 63) and four design decisions from the first canvas review with three words: "recommended on everything". Section 12 is new: how the answer is read, what it settles for each item, the dated lines each task writes, what is this file's own reading, what costs money, and what stays open. Sections 7 and 11 keep their history and point to section 12 for the current state. Nothing is recorded as Carson's answer unless the answers record (part A) records it. Where an earlier section differs from section 12, section 12 holds. That covers section 2.8 and section 5: both still list LAB-7 as a labor line a custom price may fill, and section 5 still reads "Until Carson answers otherwise". Under section 12, LAB-7 is a rule row with no value to change, and only the Owner or an Admin sets a custom value for LAB-2 or LAB-4. The constants header wording is the one in plan 1.4c and in 12.3 (A18).

Companion files: the app plan (edited in place), the answers record (part A: the message and its mapping), the T15 sign-off research (the facts behind section 3, kept with the planning session), and the canvas change list (the design changes, per package).

#### 0. What Carson said

**The message, word for word:**

> Number one, sales may create leads. Number two, Jaren get his own general contractor role and record purchases with quantities and prices and whatever else in the back end. He can control everything in the back end and visual, have a read only of everything in the front end, and the owner can always change roles, plus add more permissions. The app can save values typed in settings. It can be typed when a quote is approved. Let's keep it as read-only preview checked by the server for now. You can figure out the T15 sign-offs using /advisor Fable 5.2. Company details, legal name, Carson DeYoung. Address 1601 S Discovery Avenue, Sioux Falls, South Dakota 57106. We don't have license numbers yet. Staff emails, just use fake emails that say Carson@rooftech.com or Jaron@rooftech.com. or Gabe or Eli. Yes, for now, the account has no payment method. We can change that later. I want you to do one final Fable check to approve the plan. And say whether sessions may work through the 72 tasks without stopping, like the rule I approved.

"Jaren" and "Jaron" are Jaran, the name on the roster.

**Later messages the same day, as the answers record (part A) records them:**

1. "Then change it to @rooftecstudio.com for the emails for each name."
2. "The domain is rooftecstudio.com." With it came the hosting details: the domain was registered on 2026-11-08 with the AWS registrar, it renews by itself and expires 2027-11-08, and its DNS is in an AWS zone. The app address is app.rooftecstudio.com, a record made at go-live. The older domain, therooftec.com, was recorded that day as the website's own domain. Carson has since deleted that domain and the website account (his answer of 2026-11-17, section 11), so nothing uses it.
3. "I already have the AWS setup at $24 a month." Carson then withdrew this: "I don't have any light sail instances I made a mistake." Question 8 is open again and no charge is approved. (Updated 2026-11-17: Carson approved question 8. Section 11.)
4. Carson's bill by service and its Ohio line items, read later the same day, showed a Lightsail charge of about $5.58, all in US East (Ohio), at $0.03225 an hour for about 173 hours. That rate is the $24-a-month Lightsail plan with 4 GB of memory. So Carson had made a $24-a-month Lightsail 4 GB server in Ohio around 2026-11-08, and it billed for about seven days. It was not made by a session, and it is the "$24 a month" setup he remembered. Then Carson wrote: "Alright I'll do that." On 2026-11-16 he chose to delete that server and its static IP himself. The plan keeps its recommended setup, one EC2 `t4g.small` in Ohio at about $22.11 a month, which Carson creates at the rehearsal task A53b after he approves question 8. Question 8 stayed open that day, and Carson approved it on 2026-11-17 ("I approve."). Nothing is created, changed or deleted in AWS by a session.

**The second message, word for word (Carson's answers to the final check's questions, as the answers record (part A) records it):**

> Number one, yes, keep those as a default with every role having the ability to change them and add custom pricing or import pricing from somewhere else both for labor pricing and supplier pricing. Number 2, correct gerund can add and file them on any job that is assigned to him. Number 3, as just a general contractor, he doesn't need to see customer amounts. But permissions can be added in settings from owner or admin. Period. Number 4, correct. Jaron doesn't need to see that. That's not his job. His job is materials, install, crew, and getting the job done, and anything to do with the crew. He doesn't need to see actual customer pricing and the difference between everything with the customer. Just everything with Jaron's role as a contractor with the crew, ordering materials, and install. Yes, Jaren should have it whenever he is assigned the job from owner or admin or project manager. Number 6, screens can show de uncontracting as the name, and then wherever legal name is put, like in the account for owner or messages to message owner, that's where the legal name should be. Or wherever else the role owner would be into place, it would use Carson. Number 7, yes. Sales may hand an approved quote or agreement to the customer from their phone. However, any quote or estimate needs to be approved by owner, admin, or project manager before salesman can give them that estimate or / proposal. Number 8, I don't know the 4 edits to the claude.md and the spec files.

The questions were, in order: 1 the six recorded values in the design (Q18, first part); 2 what "visual" means for Jaran (E1); 3 Jaran and customer payment amounts (E2); 4 margin and overhead hidden from Jaran (E3); 5 the readiness sign-off for Jaran (E4); 6 the company's display name (E5); 7 Sales handing approved quotes from their own phone; 8 the four edits in Q21. The message has no "Number 5": the sentence on readiness sits inside the fourth answer and answers question 5. It was dictated: "gerund", "Jaren" and "Jaron" are Jaran, and "de uncontracting" is DeYoung Contracting.

**A note on these.** The task this file was written under still named rooftech.com for the emails and therooftec.com as the company's domain. The answers file is newer than that task text and was added to while this work ran, so this file and the plan follow the answers file as it stood at the end. On AWS the two now agree: nothing is created, and question 8 is open.

**One more answer, recorded after the second message (as the answers record (part A) records it):**

> Yes to all four, and CI can skip untouched files

The answers file records this as Carson's reply after the four edits in Q21 were explained to him in plain words, and maps it to yes for Q21 (a), (b), (c) and (d) and yes for Q26(b). This file was first written for the second round from a copy of the answers file that did not yet hold the line, so the second round left Q21 and Q26(b) open. The review of the second round corrected that here and in the plan (section 6.3).

**The third message, 2026-11-17, word for word (Carson's answers to the list of 38 questions, as the answers record (part A) records it):**

> 1. pull real prices from the artifact Roof Studio lab and roof layer Studio that we have already organized and pulled into. 2. Yes 3. Yes 4. Project manager can be Allen. Let's keep it at default. With permissions subject to change from owners settings like with every role and every permissions. But this can be the default. 5. Yes install work pay. Yes he can change it. 6. Correct. 7. If there is only 1 general contractor in the company like this first example. Then yes have this as the default. But if there are more then we change it to jobs assigned to him. 8. Fable can sign them. 9.That would be dependent on the company. Do research for an average for default. 10. We should be able to do payments and invoices all in the app or website with ability to send docs through email and number. 11. Yes 12. I approve. 13. We can also have a second outside copy. 14. Yes but with ability to change later if I ask about it. 15. Whatever fable thinks is best I approve. 16. Yes 17. We can forget about wix. I deleted that domain and account. I don't have it anymore. 18. Just use my number(712-230-4608) email(deyoungtechnologiesllc@gmail.com) for now. 19. I want /advisor to do research on these documents and opus to figure it out together and I will approve whatever you find and make because I know nothing about documents with roofing and legal stuff. 20.Yes. 21. Must be within 120 days of last day of work or material delivery. So it will be unknown until a real project is made. 22. Let's make the first real job the 1601 s discovery Ave Sioux Falls sd 57106. 23.yes  24. Yes. 25. Yes. 26.yes 27.yes 28.yes. We are working on it with the artifacts. 29. Try to but if fable can improve on something I'm okay with that. 30. I understand

The items were, in the numbering of the list sent to him: 1 real supplier prices or quotes in the design (Q18, first part); 2 the fifth `CLAUDE.md` edit, Q21(e); 3 E10 Admin; 4 E11 Project manager; 5 E12 labor pricing for Jaran and a crew's pay; 6 E13 who changes which prices; 7 E14 Jaran's job scope; 8 E6 the ten T11 to T14 fixture files; 9 E7 labor warranty years; 10 E8 a change after the final invoice; 11 E9 the address in the design files; 12 Q8 the AWS setup at about $22.11 a month; 13 Q9 the second backup copy; 14 Q10 the deploy sign-in; 15 Q28 the rehearsal; 16 Q29 the uptime check; 17 Q17 the website form; 18 staff phones, the support address and the booking link; 19 Q14 customer document wording; 20 Q16 the 90-day restore; 21 Q15 the lien date; 22 Q7 steps and the first job; 23 Q12 the live map; 24 Q13 four symbols; 25 Q20 reference pictures; 26 Q22 the canvas plan's 14 questions; 27 Q23 companies and teams; 28 Q27 the 3D model; 29 Q24 quoting his messages with the model name; 30 Q1 what "replace" covers. The answers record lists items 32 to 38 as not covered and still open, and it does not say what item 31 was.

#### 1. How each answer was read

| Question in the plan | Carson's words | Reading | Status |
|---|---|---|---|
| Q2, Sales and leads | "sales may create leads" | Yes to the first point as the plan wrote it: Sales create leads, including from Maps or Canvass, and see all open jobs without amounts on jobs that are not their own | Answered |
| Q2, General contractor | First message: "Jaren get his own general contractor role and record purchases with quantities and prices and whatever else in the back end. He can control everything in the back end and visual, have a read only of everything in the front end". Second message: "as just a general contractor, he doesn't need to see customer amounts" and "His job is materials, install, crew, and getting the job done, and anything to do with the crew" | Section 2 of this file. He sees what things cost and no customer amount | Answered in two steps; the second reversed the first reading on the customer price |
| Q2, permissions | "the owner can always change roles, plus add more permissions"; "permissions can be added in settings from owner or admin" | The Owner or an Admin changes a person's role, changes what a role may do, and adds a permission for one person. Fixed locks stay closed | Answered |
| Q2, readiness grant for Jaran (E4) | "Yes, Jaren should have it whenever he is assigned the job from owner or admin or project manager." | He signs readiness on a job assigned to him by the Owner, an Admin or a Project manager. No switch is needed | Answered |
| Q2, Jaran's payment words (E2) | "as just a general contractor, he doesn't need to see customer amounts. But permissions can be added in settings from owner or admin." | He sees the balance word and no customer amount of any kind. The Owner or an Admin can add it | Answered no |
| Q2, Sales send from their own phone | "Number 7, yes. Sales may hand an approved quote or agreement to the customer from their phone. However, any quote or estimate needs to be approved by owner, admin, or project manager before salesman can give them that estimate or / proposal." | Yes. A quote version is approved by the Owner, an Admin or a Project manager before any customer sees it (section 2.7) | Answered |
| Q2, the Office role | not answered; Carson named an Admin and a Project manager | This file's reading, not Carson's words: an Admin is a second holder of the recorded Owner/Admin role, and Project manager takes the empty Office seat (section 2.7) | Read by this file on 2026-11-16. Confirmed by Carson on 2026-11-17: E10 "Yes"; E11 "Project manager can be Allen. Let's keep it at default." (section 11) |
| E1, "visual" | "Number 2, correct gerund can add and file them on any job that is assigned to him." | Visual means the pictures of a job. Jaran adds and files them on the jobs assigned to him only | Answered; narrows "any job" |
| E3, margin and overhead for Jaran | "Number 4, correct. Jaron doesn't need to see that. That's not his job. ... He doesn't need to see actual customer pricing and the difference between everything with the customer." | Hidden, with every figure that compares a cost with the customer price. The customer price itself is hidden too | Answered |
| E5, display name | "screens can show de uncontracting as the name, and then wherever legal name is put, like in the account for owner or messages to message owner, that's where the legal name should be. Or wherever else the role owner would be into place, it would use Carson." | Screens show DeYoung Contracting. The legal name Carson DeYoung stands where a legal name belongs (section 4) | Answered |
| Q21 | "Number 8, I don't know the 4 edits to the claude.md and the spec files." | Not an answer. Q21 is rewritten in the plan in plain words, with a fifth edit that today's answers cause | Led to the plain explanation; see the next row |
| Q21 (a) to (d), and Q26(b) | "Yes to all four, and CI can skip untouched files" | Yes to the four edits: (a) the Oracle hosting words become AWS, and the $0 hosting line becomes a charge list only once Q8 is approved; (b) the active-plan pointer moves to the app plan; (c) the task-record field "model and effort" becomes "effort"; (d) the CI paragraph is rewritten to match Q26(b). Yes to Q26(b): CI may skip a job on a pull request when none of that job's files changed, and the Node 24 check and the stack check run on main only, as the answers file maps it | Answered. Q21(e) was new and not one of the four; Carson answered it yes on 2026-11-17 (section 11) |
| Q3, typed settings | "The app can save values typed in settings." | Yes, with the recommended line in the `constants.md` header | Answered |
| Q4, valid-until | "It can be typed when a quote is approved." | Yes: typed at approval, printed in the stored document, and typed nowhere else | Answered |
| Q5, View as | "Let's keep it as read-only preview checked by the server for now." | Yes to the recommended server-held read-only preview; "for now" is noted | Answered |
| Q6, T15 sign-offs | "You can figure out the T15 sign-offs using /advisor Fable 5.2." | Delegated. Section 3 of this file decides each item | Decided by delegation |
| Q18, second part | legal name, address, no licence numbers, invented staff emails | Section 4 of this file | Answered in part on 2026-11-16. On 2026-11-17 Carson gave his own phone and email for staff phones, support and booking (section 4) |
| Q26(a) | "Yes, for now, the account has no payment method. We can change that later." | Confirmed. Running out of free minutes stops the build and bills nothing | Answered |
| Plan approval, Q25 | "I want you to do one final Fable check to approve the plan. And say whether sessions may work through the 72 tasks without stopping, like the rule I approved." | The final check of 2026-11-16 approved the plan on the condition that four must-fix items were closed before A1a; they are closed (section 9). It answered Q25 yes, with conditions and a dated line. The rule starts when Carson starts A1a by naming its branch. These are the check's answers, given as Carson asked, not his own words | Answered by the final check |
| Q8 | "I already have the AWS setup at $24 a month", then withdrawn; later "Alright I'll do that." | A $24-a-month Lightsail 4 GB server Carson had made in Ohio around 2026-11-08 (about $5.58 billed) is deleted, with its static IP, by Carson himself. The plan keeps the EC2 `t4g.small` setup. No server for the app exists, no charge is approved, and nothing is created by a session | Still open on 2026-11-16. Approved on 2026-11-17: "I approve." (section 11) |
| Q18, first part | "Number one, yes, keep those as a default with every role having the ability to change them and add custom pricing or import pricing from somewhere else both for labor pricing and supplier pricing." | Yes for the six recorded values (PRC-1, PRC-2, LAB-1, LAB-2, LAB-3 and MAT-2): they stay as the defaults the design shows and must equal `constants.md` exactly. New: the pricing rule in section 2.8. Not recorded as answered: the sentence that no supplier price or customer quote in the design is a real one | Answered for the six values on 2026-11-16. On 2026-11-17 Carson asked for real prices in the design, so the one sentence is no longer asked (section 11) |
| Q11 | "The domain is rooftecstudio.com", with the hosting details | DNS stays in the AWS zone; the app record is made at go-live | Answered |
| Q21(a), the fact behind it | the hosting details | The hosting files move from Oracle to AWS. That is a fact about hosting. It was not by itself a yes to editing `CLAUDE.md` or the spec files; that yes came later the same day (the Q21 row above) | Recorded |
| Q1, Q9, Q10, Q12 to Q17, Q19, Q20, Q22 to Q24, Q26(c), Q27 to Q29 | not answered on 2026-11-16 | The recorded rule and the design as drawn | Answered on 2026-11-17, except Q19 and Q26(c), which are still open (section 11) |

#### 2. The General contractor, the permission controls, the approvers and prices

Sections 2.1 to 2.6 were first written from Carson's first message. They are rewritten here for his second message of the same day. Sections 2.7 and 2.8 are new.

##### 2.1 What the words mean in this app

- **Back end** is the job after the signed agreement: Materials, Production, Closeout and warranty work, the crew phone and the supplier list. Jaran does everything there that the Owner does, except the fixed locks in 2.4.
- **Visual** is the picture record of a job: the photos at every stage, the house card, the roof drawing and the 3D model. Carson confirmed this reading on 2026-11-16 and narrowed it: Jaran adds, captions, retakes and files photos on the jobs assigned to him, and on no other job. On another job he looks at the photos and changes nothing. A stored photo is never deleted or replaced; a retake is a new photo beside the old one.
- **Front end** is the sales side and the customer record: leads, calls and visits, Maps, Canvass, Measure, Quote, Agreement, customer documents, customers and the Index. Jaran reads it without any customer amount and changes nothing.
- **The Owner's office** belongs to neither side: payments, company totals, margin, Reports, Settings, People and the approvals in the fixed locks. It stays with the Owner and an Admin.
- **Assigned** means that the Owner, an Admin or a Project manager named Jaran as the job's General contractor. The job keeps who assigned him and when, and an assignment ends without being deleted.

Why this reading. The roster in the design already splits the job this way: Sales run "leads to signed agreement", and the General contractor runs "materials, install, closeout work". "Front" and "back" follow the order of a job. The first design also drew Jaran's work on "assigned jobs", so the assignment is not a new idea.

What follows the assignment. Carson tied two things to it in his own words: photos ("on any job that is assigned to him") and the readiness sign-off ("whenever he is assigned the job"). Only those two follow it. His Materials, Production and Closeout work stays open on every job, as the first message said ("He can control everything in the back end"). Question E14 asks Carson whether that work should follow the assignment too. He is the only General contractor today, so the two readings give the same result until a second one exists.

##### 2.2 Screen by screen

"Full" means Jaran can do what the Owner can on that screen. "Read" means he sees it and no control changes anything. No row gives him a customer amount. This table is the same as the one in section 1.4a of the plan.

| Screen | Side | Jaran can | Jaran cannot |
|---|---|---|---|
| Dashboard | both | Read every card: the pipeline strip, Schedule, Projects without amounts, the leads map, opportunity leads, Productivity without money, Paperwork dates and the Team Hub card | File a lead, match a booking, or see the Approvals card (he sees "Sent for approval" for change orders he submitted). No amount of any kind shows on this page |
| Pipeline | both | See every job at every step, as a list or a board, without amounts. Move a job between the steps from Materials to Closeout | Move a job before Materials, retire or restore a job |
| Project: overview | both | Read the clocks and the job file. Full control of the Photos tab on a job assigned to him, and a read-only Photos tab on any other job. Read History without amounts | See the contract amount. Send a customer message (he sees "Message office"). The collected amount shows as a word, the one the design draws for him: Paid, Not paid or Unknown |
| Project: lead | front | Read | Any change |
| Project: measure and inspect | front and visual | Read sections, the checklist and the takeoff with material prices. On a job assigned to him, add photos to any inspection line and report a hidden condition | Change a measurement or a finding. The Customer price column does not show. Waste for the order is entered on Materials |
| Project: quote | front | Read the versions, the state of each version, the scope lines with their quantities, and when a version was sent | See a price, a line total, a total, a discount or a tax amount, or open the customer preview. Prepare, submit, approve, send |
| Project: agreement and clocks | front | Read status, signers, clock dates, the order hold with its reasons, and the delivery log | See the contract amount. Prepare, execute, void, record a cancellation, or override the hold |
| Project: payments | Owner's office | See the tab with the notice "Payments are Owner only." and the balance word | See the contract amount, the ledger or any payment, deposit, installment, invoice or receipt amount |
| Project: materials | back | Full: enter waste for the order, place the order with each line's quantity and price paid, confirm and move delivery, record deliveries, shorts, wrong items, substitutions, reorders and returns, photograph receipts, type receipt totals, supplier invoices, credits and payments on the Costs tab, change and add suppliers | Override the order hold. The realized-margin line does not show |
| Project: production and changes | back | Full: set, confirm and move dates, assign the crew, prepare and publish work orders, accept or decline his own, record the site review, set every permit status, sign readiness on a job assigned to him, and prepare and submit a change order with its scope, quantities and costs | See or set a change order's customer price or its old, change and new totals; the Owner or an Admin prices it. Approve, send or apply a change order. Sign readiness on a job that is not assigned to him. The pre-start payment line shows as a word |
| Project: closeout and warranty | back | Full on the work: checklist evidence, stage photos, punch items, the walkthrough, physical completion, warranty pack entries and photos, and creating a callback | Record paperwork completion, generate the certificate or warranty document, run the customer follow-up, or close the job. The balance shows as a word |
| Customer document | both | Open the documents that print no customer amount: the pick list, the work order, the inspection report, the certificate and the warranty document | Open a quote, an agreement, a change order, an invoice, a receipt or a credit memo |
| Sales phone | front | Nothing; it is a Sales tool and is not in his navigation | |
| Crew phone | back and visual | Everything it does today: work order, shot list and camera, delivery check-in, hidden conditions, site review, punch items, uploads | See a price. This phone shows no dollar amount to any viewer |
| Customer link page | customer | Not a staff screen | |
| Maps | front | Read the map, properties, buildings and storms | Start a lead, watch an address |
| Canvass | front | Read selections, statuses and lists | Record a door result, assign, edit territories or licences, download the CSV. The canvass phone is not offered to him |
| Pricebook | costs are back, customer rates are front | Read and change supplier prices and labor rates, add a custom price, import prices from a file, add a product with its price, and work the Suppliers tab in full (2.8). Read the recipe, the pitch step, the pitch bound and each product's coverage | See the customer base rates, the customer add-ons, the hidden-condition customer prices, the standing prices, or the overhead and margin rows. Change the recipe. Change the pitch step (LAB-2), the pitch bound (LAB-4) or a product's coverage (MAT-2), which are not prices (2.8, point 10) |
| Tools | both | Notes and Tasks in full. Calendar: read every event, add and change install, delivery and closeout events. Activity: read team and customer rows. Website: read | Accept or decline a booking request, file an inquiry as a lead, use the Money or Audit filters. "Payment recorded" and every other row that carries a customer amount show without the amount |
| Team Hub: chat | shared | Full, in his own conversations | |
| Team Hub: customers, and the customer panel | front | Read the list, each customer's contact details and the customer's jobs | Read the message thread or the documents sent, because a sentence a person typed and a sent quote can both carry a customer amount. Draft, send, edit contact preferences, merge |
| Team Hub: people | Owner's office | Read names, roles and contacts. Open his own profile and his own documents | Invite, change a role, add a permission, add a crew document, see pay-to, terms or the rate override on a crew record (question E12), manage devices |
| Index | front | Search and open jobs, customers, properties, photos, warranties, the archive, and the documents he may open | Merge, delete, restore, export. The Deleted tab does not show. No quote, agreement, change-order, invoice, receipt or credit-memo document |
| Reports | Owner's office | Nothing: the permission panel | |
| Settings | Owner's office | The "Your access" pane, which lists this table and anything the Owner or an Admin added, and his own profile | Any of the eleven panes |
| Shell | | All eight tabs in the navigation. Search finds whatever he may open, without amounts. The New menu offers New task and New note | New lead, Log a call, New appointment from the shell |

##### 2.3 Dollar amounts

Carson's second answer reverses this file's first reading, which had given Jaran a job's customer price. The design's older rule "quantities only" stays reversed: he types and sees what things cost.

**Jaran sees, by his role:**

1. Purchase money on every job: unit prices, line totals, order totals, receipt subtotal, tax, total and expected rebate, supplier invoices, credits and payments, and estimated against actual cost per line. He types these.
2. Supplier prices in the Pricebook. He may change one, add a custom price and import a price file (2.8).
3. Labor rates, meaning what the company pays for install work: the labor lines of the signed list. He may change them in the same way. Question E12 asks Carson to confirm this reading of "labor pricing". Two of those lines are not prices: LAB-2, the pitch step, and LAB-4, the pitch bound. He reads them and does not change them (2.8, point 10).

**Jaran does not see, unless the Owner or an Admin adds it:**

4. Any customer amount: the estimate, the quote lines and totals, the contract amount, a change order's old, change and new totals, the customer base rates and add-ons, the hidden-condition customer prices and the standing prices.
5. Payment amounts: deposits, installments, the ledger, invoices, receipts, held and outstanding amounts. He sees a word: "Paid", "Not paid" or "Unknown".
6. Company totals. They follow Show revenue totals, which stays off for every role by default, the Owner included.
7. Margin, overhead, realized margin, and any figure that shows the difference between a cost and the customer price.
8. Pay-to and terms on a crew record, and the rate override on a crew record until Carson answers E12.

**How items 4 to 7 can be added.** Carson: "permissions can be added in settings from owner or admin." Each is an area in "Add a permission": Customer amounts (Read), Payments (Read), Margin and overhead (Read), and the Show revenue totals switch.

**A limit the server cannot remove.** The server leaves amount fields out of his answers. It does not read sentences. A note, a chat message or a customer thread that a person typed can hold an amount. So the customer threads and the sent documents are not shown to him by default. This is this file's choice, made to keep "no customer amounts" true; the Owner or an Admin can add them.

**Kept unchanged**, because Carson's words do not override them:

- Show revenue totals is off by default for every role.
- Payment amounts are Owner only; Sales see a word.
- The Crew role sees no price through the screen, the API, attachments or the cache (FX02). The crew phone keeps that rule for every viewer, Jaran included, so its offline cache never holds a dollar amount. No role change, no added permission and no custom price shows a price to the Crew role.

##### 2.4 Fixed locks

No switch opens these for a role that is not named. Only Carson's dated line in `docs/spec/permissions.md` can change one. "The Owner or an Admin" is the one recorded Owner/Admin role (2.7).

- Approve or return a quote version: the Owner, an Admin or a Project manager (Carson, 2026-11-16). No added permission gives this to Sales, the General contractor or Crew.
- Void a quote version; approve, return, void or apply a change-order version: the Owner or an Admin.
- Show, hand over or send a quote, an estimate or a proposal to a customer: only as an approved version, for every role and on every path.
- Execute or void an agreement; record a cancellation; override the order hold: the Owner or an Admin.
- Record a customer payment, a customer invoice, a credit memo or a refund: the Owner or an Admin. Supplier invoices, credits and payments on the Costs tab are purchase records and are not part of this lock.
- Close a job: the Owner or an Admin.
- Assign a person to a job: the Owner, an Admin or a Project manager. The General contractor still assigns the crew on a job.
- Change a role, add or remove a permission, invite, remove access, manage devices: the Owner or an Admin. Only the Owner makes or removes an Admin, and nobody changes the Owner's own role.
- Change a setting or the revenue-totals switch: the Owner or an Admin. A custom price is not a setting in this sense (2.8).
- Delete for good; export everything: the Owner or an Admin.
- No one, the Owner included, gets a legal or safety override the recorded rules do not give.

##### 2.5 How the Owner or an Admin changes roles and adds permissions

- **A person's role.** Team Hub, People: the role select on a member's detail. It asks to confirm, applies at that person's next action and writes an audit row. Nobody changes the Owner's own role.
- **One person's permissions.** The same member detail lists what the role gives, the three named grants as switches (Sees internal costs; May confirm roof history; May sign readiness), and "Add a permission": an area, Read or Full, and a confirm that names exactly what the person will then see or do. An added permission shows who added it and when, and has Remove. An area behind a fixed lock is offered only as far as the lock allows: Payments and Customer amounts can be added as Read and never as Full.
- **What a role may do.** Settings, Roles and visibility: every cell that is not a fixed lock is a control the Owner or an Admin can change for the whole role. A fixed cell shows a lock and a one-line reason. Carson said permissions are added "in settings", so this pane also carries the link "Add a permission for one person", which opens the same sheet as People.
- **On the server.** The answer is worked out in a fixed order: the fixed locks first, written in code; then the person's added permissions; then the stored changes to the role; then the role's default from the design table. Stored changes keep their history and are in the audit trail, the export and the restore check. A test proves no stored row opens a fixed lock. View as answers with the viewed person's own result.
- **Readiness for Jaran.** It follows the assignment and needs no switch. When the assignment ends he may no longer sign for that job, and a sign-off he already gave stays on record. The "May sign readiness" switch stays for one other person.
- **Scope.** This is the "custom-role builder" that the recorded permissions file placed in a later stage, brought forward in a bounded form. The role values are five: Owner (which an Admin shares), Project manager, Sales, General contractor and Crew. Naming a brand-new role is not built.

##### 2.6 Dated lines for `docs/spec/permissions.md` and `CHANGELOG.md` (task A14)

Lines 2 and 3 replace the wording this file gave them before the second message. A line quotes Carson only where the dictation is clear; "Jaren" is left as he said it.

1. "2026-11-16, Carson: 'sales may create leads.' Sales may create a lead, including from a building on Maps or Canvass, and see every open job, without amounts on a job that is not their own. This replaces 'creating stays Owner/Admin'."
2. "2026-11-16, Carson: 'Jaren get his own general contractor role and record purchases with quantities and prices and whatever else in the back end. He can control everything in the back end and visual, have a read only of everything in the front end.' And the same day: 'as just a general contractor, he doesn't need to see customer amounts. But permissions can be added in settings from owner or admin.' General contractor is a role of its own. It has full use of Materials, Production and Closeout work, full use of a job's photos on the jobs assigned to it, and read-only use of the sales side and the customer record. It sees purchase costs, supplier prices and labor rates. It sees no customer amount: no estimate, quote, contract or change-order amount, no customer rate, no payment amount, no company total, no margin and no overhead, unless Owner/Admin adds that permission. The Crew role is unchanged and still sees no price."
3. "2026-11-16, Carson: 'the owner can always change roles, plus add more permissions', and 'permissions can be added in settings from owner or admin.' Owner/Admin may change a member's role, change what a role may do, and add a permission for one member. Only the Owner makes or removes an Admin. These actions are not grantable to another role: voiding a version; approving, returning, voiding or applying a change-order version; executing or voiding an agreement; recording a cancellation; the hold override; recording a customer payment, customer invoice, credit memo or refund; closing a job; roles, permissions, invites, access and devices; settings; permanent delete; full export."
4. "2026-11-16, Carson: 'any quote or estimate needs to be approved by owner, admin, or project manager before salesman can give them that estimate or / proposal.' The Owner, an Admin or a Project manager approves every quote version before it is shown, handed or sent to a customer. The Owner or an Admin approves every change-order version before it is sent. Sales may hand an approved quote or agreement to the customer from their own phone. Accepted versions and executed documents stay as they are; a change makes a new version." This line is also written as a note under invariant 2 in `docs/spec/invariants.md`. It replaces "Not quote approval" in the authorized-PM row for quote versions. A Project manager still has no financial authority and gives no safety certification. A14 also writes the same line as a dated note for the three other recorded sentences that say Owner/Admin approval: in `docs/spec/c-asphalt.md`, after its two sentences under "Typed final price" and under "Approval and versions (T12)", which stay as they are; and in the header of `docs/spec/constants.md` for the PRC-11 line, not in the PRC-11 row, so that no stamped value moves. That note adds one sentence: "This note covers the sentences in this file that say a version needs Owner/Admin approval. Who types a final price is unchanged (PRC-11)."
5. "2026-11-16, Carson: 'Yes, Jaren should have it whenever he is assigned the job from owner or admin or project manager.' Owner/Admin or a Project manager assigns a job. The General contractor may sign readiness on a job assigned to him. He sees the pre-start payment as a word. This replaces 'Never granted to Crew' for the General contractor only."
6. "2026-11-16, Carson: 'can add and file them on any job that is assigned to him.' The General contractor adds, captions, retakes and files photos only on a job assigned to him."

##### 2.7 Admin, Project manager and who approves

**What Carson said.** He named three approvers ("owner, admin, or project manager"), the same three as the people who assign a job, and two who add permissions ("owner or admin"). The recorded file has one role called Owner/Admin and an "authorized PM" grant. The plan had five role values: Owner, Sales, General contractor, Crew and an empty Office seat.

**The mapping. It was this file's reading on 2026-11-16. Carson confirmed it on 2026-11-17: E10 "Yes"; E11 "Project manager can be Allen. Let's keep it at default. With permissions subject to change from owners settings like with every role and every permissions. But this can be the default."**

| Carson said | In the app | Who holds it today |
|---|---|---|
| Owner | The recorded Owner/Admin role, held by the person who owns the company account | Carson |
| Admin | The same recorded Owner/Admin role, held by a second person. Not a new role value. An Admin may do what the Owner may do, with two exceptions: only the Owner makes or removes an Admin, and nobody changes the Owner's own role | No one |
| Project manager | A role of its own, in the empty Office seat. The role values stay five | Allen (Carson, 2026-11-17). His account exists once Carson invites him. The sign-in name `allen@rooftecstudio.com` is invented by the plan on the pattern of the other four; Carson did not give it |
| Sales | The role the recorded file calls Estimator | Gabe, Eli |
| General contractor | Its own role (2.1 to 2.6) | Jaran |
| Crew | The recorded Crew role, unchanged | The crews |

**Why Admin is not a new value.** The rule of 2026-11-06 records Owner and Admin as one role, and Carson's "owner or admin" uses the pair the same way. A new value would have needed rights that nobody stated. The two exceptions are this file's choice, so that a second person cannot remove the Owner or multiply Admins.

**Why Project manager takes the Office seat and is not a sixth value.** The Office seat had no person and no recorded rights; the plan's own question about it was open. Carson named a Project manager and no Office role. The design already draws one empty seat ("Office · no one yet") in four places, so renaming it changes a label, while a sixth role would add a column to every role table. If Carson wants an Office role as well, that is a new question (E11).

**What a Project manager may do.**

- Named by Carson: approve a quote or an estimate; assign a person to a job; and, by assigning Jaran, give him the readiness sign-off on that job.
- The default, this file's choice on 2026-11-16, kept by Carson on 2026-11-17 ("Let's keep it at default") and changeable by the Owner in Settings like every role's rights: everything Sales may do, on every job, with the customer price on every job; return a quote version to its preparer; sign readiness, which is what the recorded authorized-PM grant was for.
- Not by default: approve, send or apply a change order; void a version; see payment amounts, margin, overhead or company totals; see supplier prices or labor rates without the "Sees internal costs" grant; anything a fixed lock keeps with the Owner or an Admin.

**Why change orders stay with the Owner or an Admin.** Carson's sentence names "quote or estimate" and "estimate or proposal". It does not name a change order, and the recorded rule gives change orders to Owner/Admin. The narrower reading is kept, and Carson kept the default on 2026-11-17.

**Sales hand-over.** Yes, from their own phone, for an approved quote or agreement. The message leaves from the person's own phone and the app records the hand-over. A version that is not approved has no hand-over control and the server refuses it. For an agreement, "approved" keeps its recorded meaning: Owner/Admin prepares an agreement, and preparing it is its approval. Carson's answer changes nothing about who prepares one. A reply draft written by Sales still waits for the Owner; Carson was not asked about that.

**Who types the valid-until date.** Whoever approves the version (question 4).

**Today (updated 2026-11-17).** Nobody holds the Admin seat. Allen holds the Project manager seat by Carson's word. Until Carson invites him and he signs in, Carson is the only approver. Two points stay open on the default: whether Allen may approve a quote that he prepared himself (plan question 32), and whether the margin-floor note at approval should reach him.

##### 2.8 Prices: defaults, custom prices and imports

**What Carson said.** "yes, keep those as a default with every role having the ability to change them and add custom pricing or import pricing from somewhere else both for labor pricing and supplier pricing."

**What had to be reconciled.** Five recorded rules meet this sentence: `constants.md` is the signed list; a version keeps the values it was made with; every change is recorded; the Crew role sees no price; and, from the same message, Jaran sees no customer amount. A sixth is the money rule: nothing that costs money without Carson's permission. The rule below keeps all six.

1. **The defaults stay signed.** The six recorded values (PRC-1, PRC-2, LAB-1, LAB-2, LAB-3 and MAT-2) are the defaults. `constants.md` stays the signed list, the design shows the defaults, and every golden fixture runs on them. No screen edits a default.
2. **A custom price sits beside its default.** It is stored in the database with who set it, when, the value before, the value after and the source. New drafts and new purchases use it in place of the default. "Restore the default" removes it and keeps its history. It is never written to git.
3. **A person changes only a price their role can see.** This is the reading of "every role". It has two limits that come from Carson's other answers: Jaran changes no customer rate, and the Crew role changes no price. Point 10 adds a third limit, for three lines that are not prices.
4. **Where.** The Pricebook (Rates tab and Products tab) and the price paid on a purchase. The typed final price on one quote stays as recorded under PRC-11.
5. **Import.** A file the person uploads, comma-separated. A preview first; nothing saved before the confirm; each saved row a custom price with its history and the file's name; the same file twice changes nothing; an empty cell stays unknown; a formula cell is stored as text; a row for a price the role cannot see is refused. "From somewhere else" is read as a file the person already has. No outside price service is called, and a paid feed would need Carson's approval first.
6. **Versions keep their prices.**
7. **The approval gate catches a changed price.** The Approve sheet lists every price on the version that differs from its default, with who changed it and when. No quote reaches a customer before the Owner, an Admin or a Project manager approves it.
8. **Unknown stays unknown.**
9. **Everything else on the signed list is unchanged**: for clocks, legal days, taxes, money rules, overhead and margin, a signed line still wins.
10. **Three lines are not prices: the pitch step, the pitch bound and the coverage.** LAB-2 is the pitch step, LAB-4 is the upper bound of the first pitch band, and MAT-2 is a product's coverage. In the code LAB-2 also sets where the customer's pitch add-on starts and feeds the pitch-range quantity rule, and LAB-4 bounds the first labor band, so a change to either one moves the customer's price, which the General contractor may not see. The roofing reviewer signs LAB-2 and MAT-2 with Carson. This file's narrow default, which is not Carson's answer and holds until he answers E12: only the Owner or an Admin sets a custom value for LAB-2 or LAB-4; the General contractor, Sales and a Project manager read both and change neither; MAT-2 takes no custom value and no imported value and stays fixed per product, as the design already has it; the import changes neither line and no coverage; a custom LAB-2 or LAB-4 is listed on the Approve sheet like a changed price.

| Kind of price | What it covers | Who sees it and may change it or add a custom price. The import covers labor rates and supplier prices only (point 5) |
|---|---|---|
| Customer rates | The customer base rates PRC-1 and PRC-2 | The Owner, an Admin, a Project manager and Sales. Never the General contractor or Crew |
| Labor rates | LAB-1 and LAB-3, and the other labor lines that are prices (LAB-5 and LAB-7), which a custom price may also fill | The Owner, an Admin and the General contractor. Sales and a Project manager only with the "Sees internal costs" grant. Never Crew |
| The pitch step and the pitch bound, which are not prices (point 10) | LAB-2, the pitch step, and LAB-4, the upper bound of the first pitch band | Read by the Owner, an Admin, the General contractor, Sales and a Project manager. A custom value only by the Owner or an Admin, as this file's default until Carson answers E12. Not imported. Never Crew |
| Supplier prices | Every product price in the Pricebook | The Owner, an Admin and the General contractor. Sales and a Project manager only with the "Sees internal costs" grant. Never Crew |
| Coverage, which is not a price (point 10) | MAT-2, and the coverage of every product | Fixed per product: it is fixed once a product has a price, so a different coverage is a new product. No custom value and no import changes it. Read by everyone who sees the product |

**The conflict that is flagged, not settled (E12).** "Labor pricing" can be read two ways. Read as what the company pays for install work, it is a cost, and Jaran sees and changes it; that fits "anything to do with the crew". Read as the labor inside the customer's price, it would be a customer amount, because the customer base rates include labor, and he must not see it. This file takes the first reading. It leaves the pay of one crew (pay-to, terms and the rate override on a crew record) with the Owner or an Admin until Carson answers. E12 also asks whether the General contractor may change the pitch step and the pitch bound (point 10); until he answers, only the Owner or an Admin does.

**The second point asked back (E13).** Whether "every role" was meant to include the Crew role, which sees no price by the recorded rule, and whether Sales changing the customer base rates is what he wants.

**The change to the Q3 line.** Carson's answer to Q3 was recorded as "a signed line always wins over a typed value". For the price lines above that is now narrowed: a custom price takes the place of the signed default. For every other line the Q3 line stands. Section 5 has the second dated line for the `constants.md` header.

**Where it is built.** A18 the rule and the store; A43 the Pricebook controls and the import; A31a the list on the Approve sheet. No task is added. A43 carries a split note under the plan's size rule.

#### 3. Question 6: the T15 sign-offs

**What the delegation can and cannot do.** Carson wrote: "You can figure out the T15 sign-offs using /advisor Fable 5.2." A dated line that cites this is a fair record of his approval for a product choice. It cannot turn a legal question into settled law. Counsel has reviewed nothing in the repository, and the repository marks every clock and clause as waiting for counsel. So each legal point below is marked **counsel to confirm**, and where a deadline is involved the reading chosen is the one that can only give the same date or an earlier one.

**A note on the wording of the lines.** Each line, as first written, named the advisor by the name Carson used. (Recorded here, each line reads "the advisor Carson named"; Carson's own sentence keeps his words.) Question 24 in the plan says a newer rule keeps model identifiers out of repository files. The rule is recorded: Carson's working arrangement of 2026-11-07 in `CURRENT_STATE.md` says model identifiers stay out of repository files. So in a repository file each line writes "the advisor Carson named on 2026-11-16" in place of the name, and quotes Carson's sentence only as far as "You can figure out the T15 sign-offs". Nothing else in a line changes. If Carson says his own words may stand as written (question 24 in the plan), the lines are written as they appear below.

**Where the lines go.** Task A1a records all of them in the decision register and in one dated `CHANGELOG.md` entry. Each task then cites the line for the part it builds, and a fixture becomes golden in the pull request that lands it.

##### 3.1 The six proposed fixtures

**Decision: signed, with no expected value changed.**

| Fixture | Cases | Lands in | Decision |
|---|---|---|---|
| fx06-material-order | FX06-m1 | A11 | Signed as written. It holds no number: sixteen warning codes carried unchanged and no acknowledge key |
| fx07-work-order-impact | FX07-W | A9 or A10, with the code it tests | Signed as written. The 10% waste is a test input and is not Carson's waste factor; QTY-3 stays unset |
| fx08-supplier-exceptions | FX08-0 to FX08-5, eight cases | A11 | Signed as written |
| fx10-change-order | FX10-c1 to c4 | A9 | Signed as written. It encodes D1 (c4) and D2 (c2, c3), which are signed below |
| fx11-readiness | thirteen cases | A11 | Signed as written, FX11-3 included. The database is changed to match it |
| t15-named-cases | T15-1099, T15-CB1, T15-C5 | A12a | Signed as written. T15-1099 fires on the 1099 flag and the W-9 and works out no threshold |

**Reasons.**

- No existing expected value moves, and the branch changes no file under `docs/spec`. The values come from the acceptance pack's own prose (70 of 84 delivered, 14 outstanding; $4,000 less $200 is $3,800; $10,000 plus $1,200; $6,500 collected and $4,700 remaining).
- Leaving them "proposed" would let an expected value be edited with no dated line, which defeats the purpose of a fixture.
- **FX11-3.** The rule code and the fixture say a crew reassignment clears the crew and crew-documents lines only. The draft's database also clears the schedule and site-review lines. The recorded rule (CG8, and the acceptance pack) says a change clears only the facts it affects, so the fixture stands and the database changes: a reassignment becomes its own record. This is safe in practice, because the crew line cannot turn Ready again until the new crew accepts the work order, which carries the date. A parity test between the rule code and the database is added in A11.
- **FX10-r inside FX11.** Only the deposit is a pre-start payment, so a short progress payment does not block sign-off. That follows MNY-6 and MNY-7 (progress is due at material delivery). It is part of the signed reading.
- **T15-1099.** The threshold belongs to the CPA. The research note's dollar figures for the threshold came from memory and were not verified, so they are not recorded here and no line depends on them.

**Dated line (A1a records it; A9, A10, A11 and A12a cite it):**

"2026-11-16. T15 fixtures signed. Carson delegated the T15 sign-offs to the advisor Carson named on 2026-11-16 ('You can figure out the T15 sign-offs using /advisor Fable 5.2.'). Signed as golden with the expected values on the T15 draft branch (pull request 31), none changed: fx06-material-order (FX06-m1), fx07-work-order-impact (FX07-W), fx08-supplier-exceptions (FX08-0 to FX08-5, eight cases), fx10-change-order (FX10-c1 to c4), fx11-readiness (thirteen cases) and t15-named-cases (T15-1099, T15-CB1, T15-C5). Part of this sign-off: the 10% waste in FX07-W is a test input and not the company's waste factor, and QTY-3 stays unset; in FX11, only the deposit counts as the pre-start payment; T15-1099 works out no threshold, which stays with the CPA; FX11-3 stands as written, and the database is changed so that a crew reassignment clears the crew and crew-documents lines only. Each file becomes golden in the pull request that lands it."

##### 3.2 The constants stamp

**Decision: version 0.5 is confirmed.**

**Reason.** `constants.md` and all fourteen fixtures on main already read 0.5. The T11 record says the four stamps moved from 0.4 to 0.5 with no expected value changed, and that the 0.5 block copied MAT-1 and MAT-3 from the tables and added MAT-4, MAT-7 and QTY-6 as unset, with no table row changed. T15 changes no value in `constants.md`. Confirming the stamp therefore confirms what is already on main and stamps six more files.

**Not covered.** The expected values of the ten fixture files from T11, T12, T13 and T14 that are still marked on main as awaiting Carson's sign-off. Question 6 named the T15 sign-offs only (question E6).

**Dated line:** "2026-11-16. Constants version 0.5 confirmed (delegated as above). It is the stamp on the fourteen fixtures on main and on the six T15 fixtures. No value in constants.md changed between 0.4 and 0.5; MAT-4, MAT-7 and QTY-6 were added as unset. This line does not sign the expected values of the T11, T12, T13 and T14 fixtures still awaiting sign-off."

##### 3.3 D1: which version a change order hangs from

**Decision: signed. A change order is a new version that amends the accepted root.**

- `base_version_id` records which contract version each change order changed from.
- The accepted version, its document hash, its executed copy, its work order and its material order never change.
- The agreement stays attached to the root version.
- The contract version is the accepted version with the highest number in the root's lineage.
- A change order starts, moves, extends or shortens no cancellation clock and no hold.
- A change-order version takes its valid-until date the way a quote version does: typed by the Owner at approval while price-hold days is unset (question 4).

**Reason.** It is what the recorded rules already say: the earlier plan's section 12 ("every change is a new approved version"), FX07's v2, decision F-A of 2026-11-07 ("changes after acceptance are T15 change orders on the accepted version") and invariant 2. The three alternatives each break something recorded: a chain needs a recursive read and breaks on a withdrawn change order; a separate document leaves no accepted version of what the customer agreed to; a fresh agreement restarts the cancellation windows and the order hold for every small change.

**Counsel to confirm, not settled by this line.**

1. Whether a change order creates or restarts a right to cancel under the South Dakota 72-hour rule or the FTC three-day rule.
2. Who may sign a field form for the customer.
3. The printed wording of the change order.

Until counsel's answer is recorded, the change-order screens show point 1 as unknown, set by counsel. The app itself never moves an existing clock because of a change order, in either direction.

**Dated line (A9):** "2026-11-16. D1 signed (delegated as above). A change order is a new estimate version that amends the accepted root version; base_version_id records the contract version it changed from. The accepted version, its documents, its work order and its material order never change, and the agreement stays on the root. The contract version is the accepted version with the highest number in the root's lineage. A change order starts, moves, extends or shortens no cancellation clock and no hold. A change-order version takes its valid-until date at approval, as a quote version does. Counsel to confirm, not settled here: whether a change order carries a right to cancel; who may sign a field form for the customer; the printed wording."

##### 3.4 D2: the final installment absorbs a change

**Decision: signed.**

- When an accepted change moves the contract total and a payment schedule exists, a new schedule is written in the same transaction. Deposit and progress are copied unchanged. The final becomes the old final plus the change.
- Acceptance is refused, in this order: when the final is already invoiced; when any credit memo exists on the agreement; when the new final would not be positive; when the new final would be below what is already paid on the final.
- No sent or paid invoice is edited.

**Reason.** It keeps the three installments Carson recorded (MNY-6) and reproduces FX10-m1 to the cent: 300000, 400000 and 420000; collected 650000; outstanding 470000. Spreading the change would alter amounts the customer has already seen and reopen invoiced installments, which the recorded rule forbids. A fourth invoice contradicts MNY-6. A free-typed schedule is no rule at all. Because the deposit never changes, a change order never touches counsel's check of the deposit against the cancellation window. The design's own sample change order already matches D2.

**Listed as open, not settled.**

1. A change after the final invoice is refused and has no path yet. The recorded route is an adjustment invoice, which is not built (question E8).
2. Any credit memo blocks any change, even one against another installment. This over-refusal is kept because it fails closed. Task A12b may narrow it only if FX10-c3 stays byte-identical; otherwise it stays as signed.

**For review:** the CPA on the billing; counsel on the final-payment and lien-waiver wording when the final installment moves.

**Dated line (A9):** "2026-11-16. D2 signed (delegated as above). When an accepted change moves the contract total and a schedule exists, a new schedule is written in the same transaction: deposit and progress are copied unchanged and the final installment becomes the old final plus the change. MNY-6's three installments stand. Acceptance is refused, in this order, when the final is already invoiced, when any credit memo exists on the agreement, when the new final would not be positive, or when it would be below what is already paid on the final. No sent or paid invoice is edited. Open and listed: a change after the final invoice has no path yet; any credit memo blocks any change. For review: the CPA on the billing; counsel on the final-payment and lien-waiver wording."

##### 3.5 Labor warranty years

**Decision: left not set. No number is assumed. The document fails closed.**

- Carson types the years in Settings (a company value, whole years from 1 to 99). His answer to question 3 lets the app store it.
- While it is not set: screens read "Not set"; the warranty document is not generated; closing lists "Warranty: labor years not set" as a reason, as the design already draws.
- A warranty record keeps the years it was written with, so a later change in Settings does not alter an earlier record.

**Reason.** No value and no constant for it exists anywhere in the repository, only a company column that may be empty. The number is Carson's own promise and his own cost exposure, so nobody else can choose it. The draft would print "not set" on a customer's warranty page. Refusing to generate the page instead matches how the build treats every other unset value a customer would see.

**Counsel to confirm:** the printed warranty wording, read against the manufacturer's own terms, before the first customer receives one.

**Dated line (A12a):** "2026-11-16. Labor warranty years (delegated as above): no number is set and none is assumed. Carson types the years in Settings (whole years, 1 to 99). While it is not set, screens read 'Not set', the warranty document is not generated, and closing lists it as a reason. A warranty record keeps the years it was written with. Counsel to confirm the printed warranty wording."

**Update, 2026-11-17.** Carson was asked how many years (E7) and wrote: "That would be dependent on the company. Do research for an average for default." The research (`docs/research/labor-warranty.md`) found a range from 1 year to lifetime, found most contractors at 1 to 5 years, found no formal survey, and recommends 5 years as the default, with 10 years as a standard choice for some jobs. The decision above stands in one respect and changes in another.

- **Changes:** Settings offers 5 years as the default. It is a setting, and each company can change it at any time.
- **Stands:** nothing is promised to a customer on a number nobody accepted. The 5 years becomes the company's value when the Owner or an Admin accepts it or types another. Until then the warranty document is not generated and closing lists the reason. This is this file's reading of "for default"; plan question 58 asks Carson to accept the number.
- The research's weak spots are listed in its own file: no regional survey, and two manufacturer terms that rest on secondary sources.

**Dated line to add (A12a):** "2026-11-17, Carson: 'That would be dependent on the company. Do research for an average for default.' Research of the same day recommends 5 years. Settings offers 5 years as the default labor warranty; a company can change it at any time; it becomes the company's value when the Owner or an Admin accepts it or types another. Until then no warranty document is generated."

##### 3.6 The lien reader

**Replaced on 2026-11-17 by Carson's own rule.** Asked about the lien date (Q15), Carson wrote: "Must be within 120 days of last day of work or material delivery. So it will be unknown until a real project is made."

**The rule now.**

- The lien deadline is 120 calendar days after the later of the last day of work and the last material delivery recorded on the job.
- It reads "unknown" until a real job has those dates. No sample date is shown on the live app.
- It is never shown later than the law allows. Only a work day or a delivery recorded up to physical completion counts. A punch-list visit, a callback, a warranty visit, a return, a credit or a pick-up never moves it. With only one of the two dates recorded, the reader counts from that one, which gives the same date or an earlier one.
- The 120 days is a stored setting that Carson accepts once in Settings. Until he accepts it, the deadline reads "unknown" on every job, as it does on main today. The CLK-9 row, the machine-readable block and the constants version stay byte-identical, so no fixture stamp moves.
- The named case does not change: last work 2027-06-03, no delivery recorded, deadline 2027-10-01. A case with a delivery later than the last work day is new and needs its own dated sign-off before it is golden.
- The date stays labelled provisional. What counts as last work and last material, and whose, is still for an attorney.

**Reconciled with the law research.** SDCL 44-9-15 ends the lien "at the end of one hundred twenty days after doing the last of such work, or furnishing the last item of such skill, services, material, or machinery" unless a statement is filed with the register of deeds (`https://sdlegislature.gov/api/Statutes/44-9-15.html`, read 2026-11-17 for `docs/reference/legal/research-law.md`). Carson's words match the statute. The reading of 2026-11-16 said the official text could not be read; it has now been read. The research adds steps the app records and does not do: the statement is verified, a copy goes to the owner by certified mail first, and filing has a fee. Those cost money and none is planned. This is research, not legal advice.

**What is this file's reading and not Carson's words:** "the later of" the two dates; calendar days; the limit to days up to physical completion; and holding the 120 days as a setting he accepts once. Plan question 52 asks him to confirm.

**Dated line (A10), in place of the line of 2026-11-16 below:** "2026-11-17, Carson: 'Must be within 120 days of last day of work or material delivery. So it will be unknown until a real project is made.' The lien deadline shown is 120 days after the later of the last day of work and the last material delivery recorded on the job, counting only days up to physical completion. With neither recorded it reads 'unknown'. This replaces the contractor-work-days reading of 2026-11-16. The date stays provisional until counsel confirms what counts as last work and last material. The named case (2027-06-03 to 2027-10-01) is unchanged."

**History: the decision of 2026-11-16, no longer in force.** The contractor's own work days only. Provisional. Counsel to confirm.

- The last work date that drives the one lien deadline shown is the contractor's own latest uncorrected work day.
- A crew work day never moves it.
- No route writes a crew work day until counsel has confirmed what counts as last work, and whose.
- The lien setting (CLK-9) stays unset, so the deadline reads "unknown" in production under either reading. Question 15 stays "no".
- Any computed date is labelled provisional, set by counsel.
- The named case does not change: last work 2027-06-03, plus 120 test days, is 2027-10-01.

**Reason.** A lien deadline is a date by which a statement must be filed or the right is lost, so the dangerous mistake is a date that is too late. The contractor's own last day is always the same as, or earlier than, the latest day of any party. So this reading can only show the same date as the other reading or an earlier one, never a later one. Counting every party's days would let a crew visit after completion, such as a punch-list call, push the date out, and someone could then miss the real deadline. The recorded spec already says lien dates are kept per party. The reading changes no number today, because main forces every work day to the contractor and nothing writes a crew row.

**What is not claimed.** Nothing in the repository quotes the statute, and the official text could not be read while the research was done. The repository's own table gives the rule as 120 days after last work and cites SDCL 44-9-15, as provisional and for counsel. This decision invents no law. It picks the cautious display and leaves the legal question open.

**Counsel to confirm:** what counts as the last work for the lien deadline and whose work counts, including work done through a subcontracted crew.

**The dated line of 2026-11-16, which is not written to the repository now that the rule above replaces it:** "2026-11-16. Lien reader (delegated as above; provisional, counsel to confirm). The last work date that drives the one lien deadline shown is the contractor's own latest uncorrected work day. A crew work day never moves it. This reading gives the same date as counting every party's days or an earlier one, never a later one. No route writes a crew work day until counsel confirms what counts as last work and whose. CLK-9 stays unset, so the deadline reads 'unknown' in production. The named case (2027-06-03 to 2027-10-01 on 120 test days) is unchanged."

##### 3.7 Summary of question 6

| Item | Decision | Kind | Left for |
|---|---|---|---|
| Six fixtures | Signed, no value changed; FX11-3 kept and the database changed to match | Product | CPA: the 1099 threshold |
| Constants stamp | 0.5 confirmed | Record | Carson: ten earlier fixture files (E6). Signed on 2026-11-17 by the advisor he named, with no value changed |
| D1 | Signed: a new version amending the accepted root; no new clocks | Product | Counsel: right to cancel on a change order; field-form signer; wording |
| D2 | Signed: the final absorbs the change; four refusals | Product | CPA: billing. Counsel: final-payment wording. Carson: a path after the final invoice (E8; his answer of 2026-11-17 did not settle it; plan question 49) |
| Labor warranty years | Not set on 2026-11-16; since 2026-11-17, 5 years offered as the researched default, changeable, and the document still fails closed until a number is accepted | Product | Carson: accept the number (plan question 58). Counsel: wording |
| Lien reader | Replaced on 2026-11-17 by Carson's rule: 120 days from the later of the last day of work and the last material delivery; unknown until a real job has the dates; provisional | Carson's rule, with a cautious display | Counsel: what counts as last work and last material |

#### 4. Company details

| Item | Value | How it is used |
|---|---|---|
| Display name | DeYoung Contracting | Shown on screens as the company name (Carson, 2026-11-16: "screens can show de uncontracting as the name"; the answers record reads the dictated words as DeYoung Contracting) |
| Legal name | Carson DeYoung | Typed by Carson at the first set-up. It stands where a legal name belongs: the Owner's account, a message to or from the Owner, the legal identity line of a legal document, the Company pane, and wherever the Owner's seat is shown with its holder (the design's short "Carson D." becomes Carson DeYoung). A sentence that already says "Carson" stays as drawn |
| Address | 1601 S Discovery Avenue, Sioux Falls, South Dakota 57106 | The same |
| Licence numbers | none yet | Both show "Not set" on screens; documents print their plain line for an unset number |
| Staff emails | carson@rooftecstudio.com, jaran@rooftecstudio.com, gabe@rooftecstudio.com, eli@rooftecstudio.com | Recorded as invented. Since 2026-11-17 the plan adds allen@rooftecstudio.com on the same pattern; Carson did not give it, so it is marked as invented by the plan. Carson first said rooftech.com and corrected it the same day. They are sign-in names only until each mailbox exists. The app sends no email, and nothing is ever mailed to them |
| Project manager | Allen | Carson, 2026-11-17: "Project manager can be Allen. Let's keep it at default." He is added to the roster, People, the design and the seed data, with the default rights of section 2.7 |
| Company phone | (712) 230-4608 | Carson, 2026-11-17: "Just use my number(712-230-4608) email(deyoungtechnologiesllc@gmail.com) for now." Typed at the first set-up. Printed in the identity block of customer documents |
| Company email | deyoungtechnologiesllc@gmail.com | The same answer. The app sends no email by itself |
| Staff phones, support contact, booking contact | Carson's phone and email, for now | The same answer. Every staff phone shows the company number until each person's own is typed in People. The support line in Help and the booking control show the phone and the email. "For now" is noted |
| First real job | 1601 S Discovery Ave, Sioux Falls, SD 57106, as P-1001 | Carson, 2026-11-17: "Let's make the first real job the 1601 s discovery Ave Sioux Falls sd 57106." The number is the plan's recommended default, which his answer left standing. The address is also the company's own, and the answers record names no customer (plan question 46) |
| Domain | rooftecstudio.com | Registered with the AWS registrar on 2026-11-08; DNS in an AWS zone, where it stays (Q11 answered). The app address is app.rooftecstudio.com, a record made at go-live. The older domain, therooftec.com, and the website were deleted by Carson (2026-11-17: "We can forget about wix. I deleted that domain and account. I don't have it anymore."). Nothing uses them and no website intake route is built |
| Payment method on the code host | none, for now | Q26(a) confirmed. If one is added later, the Actions budget is set to $0 first |
| AWS | the account, the domain registration and its DNS zone exist; no server for the app | Carson withdrew "I already have the AWS setup at $24 a month". His bill then showed a $24-a-month Lightsail 4 GB server he had made in Ohio around 2026-11-08 (about $5.58 billed); on 2026-11-16 he chose to delete it and its static IP himself. The plan keeps the EC2 `t4g.small` setup. On 2026-11-17 Carson approved the setup and the charges in plan section 3.3 ("I approve."). Nothing is created until he creates it himself, at the rehearsal or at go-live. No session creates, changes or deletes anything in the account |

In the live app these values live in the company record, not in git. In the design they replace the drawn legal name, the PO box and the old email domain, and the display name stays as drawn (the canvas change list, section 3.1). Since 2026-11-17 the design also shows the company phone and email in place of the drawn sample phone, support address and booking link (the same file, section 10). Carson said yes to the address sitting in the design files (E9); the phone and the email are asked the same way (plan question 50).

**Dated line for the display name (A49 writes it in `CHANGELOG.md`):** "2026-11-16, Carson: 'wherever legal name is put, like in the account for owner or messages to message owner, that's where the legal name should be.' Screens show the display name DeYoung Contracting. The legal name Carson DeYoung is shown in the Owner's account, in a message to or from the Owner, on the legal identity line of a legal document, on the Company pane, and wherever the Owner's seat is shown with its holder." For counsel, through Carson: how the two names print together on an agreement and on other legal documents.

#### 5. Dated lines for questions 3, 4 and 5

- **Q3, header of `docs/spec/constants.md` (A18):** "2026-11-16, Carson: 'The app can save values typed in settings.' Values typed in the app are stored in the database with their history. This file stays the signed list. A signed line always wins over a typed value. A typed value can fill only a line this file leaves unset."
- **Prices, a second line in the same header (A18), from the second message:** "2026-11-16, Carson: 'yes, keep those as a default with every role having the ability to change them and add custom pricing or import pricing from somewhere else both for labor pricing and supplier pricing.' For the customer base rates, the labor lines that are prices (LAB-1, LAB-3, LAB-5 and LAB-7) and supplier prices, the value in this file is the default. A custom or imported price is stored in the database with its history and is used in place of the default until it is removed. A person changes only a price their role can see. A version keeps the prices it was made with. LAB-2, LAB-4 and MAT-2 are not prices. Until Carson answers otherwise, only the Owner or an Admin sets a custom value for LAB-2 or LAB-4, and MAT-2 takes no custom value: it stays fixed per product. For every other line a signed line still wins over a typed value." The sentence on LAB-2, LAB-4 and MAT-2 is the plan's default, not Carson's words; if he has answered E12 by the time A18 runs, his answer and its date take its place. This narrows the Q3 line above: for those price lines a custom price takes the place of a signed value; for every other line the Q3 line stands as written.
- **Q4, with the valid-until migration (A31b):** "2026-11-16, Carson: 'It can be typed when a quote is approved.' While price-hold days is unset, the Owner types a version's price-valid-until date at approval. It is printed in the stored document. After approval a missing date means a new version. The same holds for a change-order version."
  Since the second message a quote version may also be approved by an Admin or a Project manager. "The Owner" in this line then reads "the approver". The line is written so in A31b.
- **Q5, invariant 8 in `docs/spec/invariants.md` (A16b):** "2026-11-16, Carson: 'Let's keep it as read-only preview checked by the server for now.' The role comes from membership. An Owner's view-as flag on the server session may narrow it for reads. It never widens it and never writes."
- **Q21 (a) to (d) and Q26(b), in the decision register and `CHANGELOG.md` (A1a):** "2026-11-16, Carson: 'Yes to all four, and CI can skip untouched files.' The four wording edits to `CLAUDE.md` and the spec files are approved: the hosting words, the active-plan pointer, the task-record field and the CI paragraph. Each is made by the task that owns it. The $0 hosting line changes only once the hosting charges are approved. CI may skip a job on a pull request when none of that job's files changed; main still runs every job."

#### 6. Every edit made to the app plan

The task count is unchanged at 72. Task ids and their order are unchanged. A14's title gained "and the permission store".

| Place | Edit |
|---|---|
| Header | Added the paragraph "Answers recorded 2026-11-16" |
| Read this first | The AWS bullet says what exists today and that no server does. The questions bullet says which were answered. Two bullets added: Jaran's role, and the Owner's permission controls |
| 0, Frozen | Added the bullet naming the four parts of the design that change first |
| 0, Added | The roles bullet now names the permission store |
| 1.4 | The access table is "24 areas today, 25 once the design adds a row for margin". The bullet on unsigned role changes now separates answered from open points. View as is recorded as approved and follows stored permissions. The General contractor's revenue switch is no longer locked |
| 1.4a (new) | The reading of back end, visual and front end; the screen table; the dollar list; the fixed locks; how the Owner changes roles and adds permissions |
| 2.1 | Rows "Roles" and "Own jobs, money by role" rewritten. The single sweep "no dollar reaches Jaran" became two sweeps |
| 2.2 | Rows Settings, Project: materials, Crew phone, Canvass, Pricebook and Team Hub people amended |
| 3 | A "Recorded 2026-11-16" list: what exists in the AWS account, that no server exists, the withdrawn $24 statement, the app address and the older domain. Every app address now uses rooftecstudio.com (five places). 3.2 notes that the DNS zone line is already on the bill. 3.4 items 1, 5 and 10 amended |
| 4.1 | The notices rule's role test reworded. "Before A1a" items 1 and 2 amended |
| A1a | Heading; two bullets: where the answers are recorded, and the check that the pinned design holds the changes |
| A1c | Bullet: 26(a) confirmed, and what to do if a payment method is added |
| Stage 2 intro | Rewritten: question 6 is decided |
| A9 | FX10 signed; D1 and D2 in "Done when"; no clock moved; valid-until arrives with A31b; the dated lines written here |
| A10 | The lien reader bullet rewritten; FX07-W signed |
| A11 | FX08, FX06-m1 and FX11 signed; FX11-3 kept and the database changed; a parity test; unknown price never zero |
| A12a | Labor warranty years fail closed; T15-NAMED signed |
| A12b | The credit-memo fix may not change FX10-c3 |
| A14 | Rewritten: the roles as answered, the permission store, the fixed-lock test, the two open points, a size note |
| A15 | Tests: what Jaran gets, the two sweeps |
| A16a | Test: the General contractor's switch |
| A16b | Heading; the invariant 8 line; follows stored permissions; "for now" |
| A18 | Heading; the `constants.md` header line; what can and cannot be typed |
| A20a, A22, A23, A25a, A27a, A29, A30, A31a, A33, A34, A36a, A36b, A37, A39, A41, A42, A43, A45, A47 | One clause each in the tests for what Jaran now reads or does |
| A31b | Heading; the dated line; at approval only; serves change-order versions |
| A35 | Files and tests rewritten for purchases with quantities and prices |
| A46 | Heading, files, tests and the readiness sentence rewritten |
| A49 | Tests: role rights on the Roles pane; the Company pane |
| A52 | Bullet: what exists in the account, and reading it only with Carson's go |
| A54 | The first set-up types the legal name and address |
| 6.1 | The "recorded rule" row rewritten; three risk rows added; the staff-email row amended |
| 7 | A status paragraph. Questions 2, 3, 4, 5, 6, 8, 11, 18 (both parts), 21, 25 and 26 rewritten with the answer and its date. New group E |
| 8 | New table "Answers of 2026-11-16: what changed in this plan"; two lines amended under "Money and repo rules" |

##### 6.2 Edits of the second round (Carson's answers to the final check's questions)

The task count is still 72 and no task was added. A14, A15, A43 and A46 changed their titles.

| Place | Edit |
|---|---|
| Header | Added the paragraph "Second round of answers recorded 2026-11-16" |
| Read this first | The questions bullet, the Jaran bullet and the permissions bullet rewritten. Two bullets added: the three approvers, and prices |
| 0, Frozen and Added | The five further design changes named. The roles bullet names the Project manager and the assignment record. A bullet added for custom prices and the import |
| 1.3 | The last bullet records the answer on the six values and the one sentence still needed |
| 1.4 | The access table is 25 areas today and 27 with the two new rows. The role bullet rewritten. A bullet added for "assigned job" |
| 1.4a | Rewritten: both messages quoted; photos on assigned jobs; no customer amount in any row of the screen table; the dollar list; the fixed locks, each with who holds it; the permission controls for the Owner or an Admin, with the link in Settings; readiness by assignment |
| 1.4b (new) | Admin, Project manager and who approves: the mapping table, what a Project manager may do, who approves and who hands over, and the dated line |
| 1.4c (new) | Prices: the nine-part rule, the table of price kinds by role, the dated line for the `constants.md` header, and where it is built |
| 2.1 | Rows "Roles", "Own jobs, assigned jobs, money by role" and "Unknown chips, Settings values, prices" rewritten |
| 2.2 | Rows Settings, Project: quote, Project: agreement and clocks, Project: production and changes, Sales phone, Pricebook and Team Hub people amended |
| 4.1 | The notices rule's role test reworded. "Before A1a" item 3 rewritten |
| A1a | The check of the pinned design names both rounds. The dated-lines bullet rewritten |
| A14 | Rewritten: the Project manager value in the Office seat, the Owner marker, quote approval by three seats, hand-over by Sales, the dated lines, the one open point |
| A15 | Rewritten: the assignment record, photo writes on assigned jobs, the sweep for every customer amount |
| A18 | The price rule and its store, a second dated line, tests for prices; typed settings limited to lines outside the price lines |
| A20a, A25a, A26, A27a, A28, A30, A31a, A32, A33, A34, A36a, A36b, A40, A45, A47 | One clause each in the tests for the second round |
| A31b | A bullet: whoever approves types the date |
| A43 | Rewritten: custom prices and the price import, with its tests, the no-outside-service line and the split note |
| A46 | Rewritten: the Admin and Project manager seats; Jaran's row has no readiness switch |
| A49 | Tests: the Owner or an Admin; the link to the per-person sheet; the display name |
| A54 | The first set-up types the display name as well |
| 6.1 | Two rows rewritten; three rows added (a changed price, a price file, a second approver) |
| 7 | The status list rewritten. Questions 2, 3, 4, 18 (both parts) and 21 rewritten. Group E: E1 to E5 marked answered with Carson's words; E10 to E14 added; one point added to the counsel list |
| 8 | New table "Second round of answers, 2026-11-16: what changed in this plan"; one sentence amended in row G26 |

##### 6.3 Edits made by the review of the second round

The review changed no decision. It recorded one answer that the second round had missed and fixed four slips of wording. The task count is still 72.

| Place | Edit |
|---|---|
| Plan: header, Read this first, section 0 (CI row), 3.3 (trims), the 3.5 file table, 4.1 (standing checks), A1a, A1c, A53, section 5, questions 21, 25 (stop 12) and 26, the section 7 status list, section 8 (row G26 and the second-round table) | Q21 (a) to (d) and Q26(b) are marked answered yes, with Carson's words. Q21(e) and Q26(c) stay open. The $0 hosting line still waits for Q8. A1a writes one dated line for the answer |
| Plan: A1a | The layout line for the new design folder is taken out of the `CLAUDE.md` edits, because it is not one of the four edits Carson said yes to. It is an open item |
| Plan 1.4b; this file 2.7 | One sentence says what an "approved" agreement is: Owner/Admin prepares it, and preparing it is its approval, as recorded |
| Plan 1.4c; this file 2.8 | The table heading no longer says that customer rates are imported. The import covers labor rates and supplier prices only, as point 5 and Carson's words say |
| Plan question E11; this file E11 | Two consequences of the narrow default are stated: a Project manager may approve a quote they prepared, and approves without the margin-floor note unless they see costs |
| Plan question 21 | Edit (e) is best answered before A14 starts |
| Plan question E11; this file E11 | The question now says that the rule of 2026-11-06 records an authorized PM as a grant and not a role, and asks which Carson wants |
| Plan A1a | The sentence on which task edits which rule file names A14 for the note under invariant 2 |
| Plan 4.1, "Before A1a can start", item 2 | The review's verdict and its four must-fix items are named |
| This file: section 0, section 1 (the Q21 and Q26 rows), section 5, section 7, section 8, section 10 | The same answer recorded here, with its dated line |
| Canvas change list: section 4, master plan 0.2 item 10 | "when the Owner approved it" reads "when it was approved", because a quote may now be approved by an Admin or a Project manager |

##### 6.4 Edits that close the four must-fix items of the second-round review

These close items 1 to 4 of R3 in the "Round 2, 2026-11-16" section of the final check's report. No decision Carson made was changed. Item 1 is closed with the plan's narrow default, which holds until Carson answers E12. The task count is still 72, in the same order.

| Must-fix item | Place | Edit |
|---|---|---|
| 1. LAB-2, LAB-4 and MAT-2 are not prices | Plan 1.4a (dollar list item 3, Pricebook row of the screen table); this file 2.2 and 2.3 | Jaran reads the pitch step, the pitch bound and each product's coverage and changes none of them |
| 1 | Plan 1.4c; this file 2.8 | A tenth part says the three lines are not prices and who may change them. The table splits the pitch step and the pitch bound, and the coverage, into rows of their own. The labor rates row now names LAB-1, LAB-3, LAB-5 and LAB-7 |
| 1 | Plan 1.4c (the dated line) and question 3; this file section 5 | The `constants.md` header line names the labor lines that are prices and adds the sentence on LAB-2, LAB-4 and MAT-2, marked "until Carson answers otherwise" |
| 1 | Plan A18 and A43 | The reader and the write route treat LAB-2 and LAB-4 as Owner or Admin only and refuse every custom MAT-2; the import refuses those rows; tests for each |
| 1 | Plan question E12; this file E12 in 2.8 and section 7 | The question asks whether the General contractor may change the pitch step and the pitch bound |
| 1 | Canvas change list: section 2 (item 12), 3.6, section 5 (Pricebook row), section 6 (the B23 row), section 8 (item 3) and section 9 (the B23 row) | The pitch step and the pitch bound offer "Change…" in the Owner's view only; coverage reads as fixed; the import has no coverage column |
| 2. A change order with no price | Plan A36b and the 2.2 production row; this file section 10 | Migration 026 on the T15 branch was read: its `change_order` row needs its three totals when it is made. A change request (`change_request` and `change_request_event`, one migration in A36b) holds the scope, quantities and costs until the Owner or an Admin prices it. Migration 026, FX10 and the T15 rules on the three totals stay byte-identical. A36b also builds the changed-price list on the change-order Approve sheet (P-84) |
| 3. Three more Owner/Admin approval sentences | Plan 1.4b, A1a and A14; this file 2.6 item 4 | A14 writes the same dated note after the two sentences in `c-asphalt.md` and, for PRC-11, in the `constants.md` header and not in the PRC-11 row. A14's tests check that the machine-readable block, the constants version and the PRC-11 row are byte-identical |
| 4. A standing sweep | Plan 4.1, A15 and A51 | The General contractor sweep reads every route the server has registered each time it runs, has no skip list, and A51 fails if a route is left out. The Crew sweep runs the same way |
| All four | Plan header, 4.1 "Before A1a can start" item 2 and the second-round table in section 8; this file section 8 | Marked closed |

##### 6.5 Edits of the third round (Carson's answers of 2026-11-17)

The task count is still 72 and no task was added. A32 gained a split note (A32b) for the document templates. The edits were made by three scripts; a container restart cut the work off after the second, and the third finished it.

| Place | Edit |
|---|---|
| Header | A paragraph "Third round of answers recorded 2026-11-17" with the short list and the research files |
| Read this first | The AWS bullet says approved and not created. The questions bullet names what was answered. New bullets: payments, invoices and sending; customer documents; the first real job. Jaran's bullet gains crew pay and the job scope. The approvers bullet names Allen. The prices bullet gains real prices and the sample figures in the pin |
| 0 | Frozen: the design changes of 2026-11-17 and the roster with Allen. Added: the last material delivery, the send controls, the document templates, the second backup copy and the job-scope rule. The build-period note names the rehearsal decision |
| 1.3 | A new bullet "Real store prices" with three rules: on the canvas, in git, in the live app |
| 1.4, 1.4a | The Project manager's default rights are answered. The job-scope rule for the General contractor. The crew pay rate opens to him; pay-to and terms do not |
| 1.4b | The mapping is confirmed. Allen holds the Project manager seat, with an invented sign-in name. Question 21(e) is yes |
| 1.4c | Parts 3 and 5 updated; a new part 11, real store prices and the source "store web listing"; a table row for what one crew is paid |
| 1.4d (new) | Payments, invoices and sending: what is built at $0, and what costs money and waits for Carson's yes |
| 1.4e (new) | Customer documents: what was done, the rule from here, what approval would also decide, what is not switched on, the attorney's short list, and the licence gate |
| 1.4f (new) | The lien deadline: the rule, the law it rests on, never later than the law allows, the setting, the fixtures, and the reconciliation with the law research |
| 2.1, 2.2 | Rows for the job scope, the job counter at P-1001, the document templates, the send controls, the last material delivery, the link kinds and the Tools without a website. The "not built" list names what costs money and the missing website |
| 3 | The setup and the charges are approved. The older domain and the website are gone. 3.1 and 3.3 carry the second copy outside AWS, the short-lived sign-in and the rehearsal ceiling. 3.4 gains the second storage account, Allen in the invites, the company contact and the uptime check. 3.5 and 3.6 follow |
| 4.1 | "Before A1a": question 18 is answered and A1a does not wait. "Screen done" also compares the Project manager's view where the design draws it |
| A1a | Pins the design with sample figures in place of real prices, lands the ten fixture lines, and checks the changes of 2026-11-17 in the pinned registry |
| A10, A11, A12a | The lien reader and its dated note; the last material delivery; the warranty default |
| A14, A15, A17, A18 | Allen and the confirmed seats; the job-scope rule; the counter and the first job; the typed company values and the restore window |
| A19, A22, A23 | No website intake; the booking and support contacts; the Website tab without an outside site |
| A28, A32, A34, A37, A38 | The model's two states; the templates from the drafts; the send controls; the lien lines; the link kinds and the pay-by-check line |
| A41, A43, A46, A47, A49 | Question 12; real prices, the import columns and "East store"; Allen's row and the crew pay; the 90 days; the company contact fields and the warranty default |
| A52, A53b, A54, A55 | The second backup copy and the short-lived sign-in; the rehearsal decision; the set-up values and invites; the first job after the first restored backup |
| 5, 6.1, 6.2 | The website intake row; new risk rows for wording, licences, the lien date, payments, the second provider's key, the first job and sent documents; the first job and the freeze |
| 7 | A status block for 2026-11-17. Every answered question is marked with Carson's words. A new group F: questions 31 to 38 carried, and 39 to 63 new |
| 8 | A table "Third round of answers, 2026-11-17", and the money rules updated |

##### 6.6 Edits made by the review of the third round

The independent review of 2026-11-17 corrected these small slips. Its verdict and its must-fix item are in the final check's report, section "Round 3, 2026-11-17". The must-fix item is closed by the edits in section 6.7.

| File | Place | Edit |
|---|---|---|
| the app plan | 1.3, rule 2, and A1a tests | A figure worked out from a supplier price (a line total, "Known so far", an estimated cost) is swapped too, and the session that makes the pin searches the pinned files for every real figure in the price map before the commit |
| the app plan | 1.4a | The read-only state of Materials, Production and Closeout for a second General contractor is not drawn yet, so it is an open item |
| the app plan | 1.4e, rule 3, and A32 tests | The test on the law's own words names the two deliberate changes in the door-to-door form and allows no other |
| the app plan | 1.4e, smaller points | The spelling is question 56: the drafts print "licence" and "colour" |
| the app plan | 1.4f | The date shown is the 120th day, and "File before this date" is one day on the safe side. Until the 120 days is accepted in Settings the deadline reads "unknown" |
| the app plan | A1a, dated lines | The ten sign-off lines are word for word except the advisor's name |
| the app plan | A43 | The private columns of the import file are neither shown nor stored |
| This file | 3.6; 7 (E6); 11.3, company contact | The "unknown until accepted" sentence; the section number 11.2; where the phone and the email sit in git |
| the canvas change list | 2 (point 12) and the B23 row; 10.2 (K8); 10.3 (B27b); 10.6 | Question 31 in place of E12; an Admin has the Owner's right to send money documents; the label "Second offsite copy" in place of one that named a provider; figures worked out from a supplier price are swapped at the pin |

##### 6.7 Edits that close the must-fix item of the third-round review, and question 39

The review of the third round asked for one must-fix item before A1a records the plan: give the working files of 2026-11-17 a lasting place, and say what happens to the three price files. Carson also answered plan question 39 on 2026-11-17 with "Option 1 for the prices" (section 11.6).

| File | Place | Edit |
|---|---|---|
| the app plan | Header, third-round bullet and research paragraph; Sources | Question 39 is answered. The research files are named by their repository places, and the price files are handed to Carson. The survey reports stay with the planning session. The review's must-fix item is closed |
| the app plan | Read this first, prices bullet | The sample figures in the pin are Carson's choice ("Option 1 for the prices"), no longer an interim rule |
| the app plan | 1.3, "Real store prices" | Rule 2 records his answer and says the `CLAUDE.md` rule stands; the pin-time search reads the price map from outside the repository and writes none of its figures into git or the task record. Rule 3: he uploads the import file from his own copy. A new rule 4: the three price files never go into git, are handed to him as files to keep, are uploaded by him after go-live, and the canvas build reads the price map before the pin |
| the app plan | 1.4c, part 11; 1.4d; 1.4e; 1.4f | Paths to the legal files read `docs/reference/legal/`; the import file is uploaded from his own copy |
| the app plan | 4.1, "Before A1a" | Item 2 says the must-fix item is closed. Item 3 records question 39. A new item 7: Carson has the three price files to keep |
| the app plan | A1a | Question 39 answered in the heading. The file list names the lasting places: `docs/reference/fixture-signoff-2026-11-17.md`, `docs/reference/legal/` (research, outline, review, drafts) and `docs/research/labor-warranty.md`. Each copy changes only the advisor's name, a sentence of Carson's that names a model (a pointer to the decision register in its place), and working-folder paths; a sentence that points only at an unrecorded working copy is left out and listed in the task record. New tests: no model name, command name or working-folder path in the copies, and none of the three price files tracked. The dated line for question 18 quotes "Option 1 for the prices" |
| the app plan | A12a, A32, A43, A53b, A55 | Paths read the repository places. A43 and A55: Carson uploads the import file from his own copy |
| the app plan | 6.1, the risk row on prices | Question 39 answered; the price files are handed to him and never committed |
| the app plan | 7 | Status: 39 answered in a separate message. Q39 marked answered with his words and what option 1 means; the keeping of the price files is marked as the plan's rule and not his answer. Q6, Q18, Q28, E6, E7, Q40 and the counsel list point at the repository places or at the price map he keeps |
| the app plan | 8 | The review's working file is not recorded by A1a. The third-round table gains a row for question 39 and a row that marks the review's must-fix item closed. The money and repo rules gain a line for the price files |
| This file | Header; 6.6; 6.7 (new); 7; 8, point 12; 11.1, item 1; 11.2, the price map; 11.3, real prices; 11.4, real prices and git; 11.6 (new) | The lasting places, the price files and question 39 |
| the canvas change list | Header, third round; 10, limit 3; 10.5; 10.6 | Question 39 answered; the canvas build reads the price map before the pin; the three price files are never committed and are handed to Carson; question 39 leaves the open table |

#### 7. Questions still open for Carson

**Status on 2026-11-17, later.** Carson then answered "recommended on everything". Every question below that was open is now either answered or still open for a reason; section 12 has the current list, and the paragraphs below keep their history. **Status on 2026-11-17.** Carson answered thirty items of the list of 38 (section 11). The paragraphs below are kept from 2026-11-16 and each bullet now says how it ended. The current open list is this:

- **Still open from before:** Q19 (the data credits on the live map, and the words), Q26(c) (paid CI minutes; recommended no).
- **Carried from the list of 38, items 32 to 38:** a Project manager approving his own quote (32); a typed price on one quote for Sales or a Project manager (33); Jaran and customer message threads (34); who prices a change order Jaran prepares (35); both halves of "CI can skip untouched files" (36); a `CLAUDE.md` line for the design folder (37); "Carson DeYoung" on the Owner's seat (38). The answers record does not say what item 31 was; the plan gives that number to the pitch-step part of E12, which is open either way.
- **Answered later on 2026-11-17:** Q39, real prices and git. Carson: "Option 1 for the prices" (section 11.6).
- **New, as plan questions 40 to 63** (plan section 7, group F, each with what runs meanwhile; question 39, real prices and git, is answered): four choices in the price map (40); card or bank payments, which cost money (41); messages sent by the app, which cost money (42); approval of the drafted documents (43); an attorney's review, which costs money (44); emergency work against the cancellation notice (45); the customer on the first job (46); change orders signed at the home (47); the excise tax line (48); a change after the final invoice (49); his phone and email in the design files (50); how the measured model reaches the app (51); how the lien rule was read (52); the Owner's override of the order hold (53); the form of the business (54); who signs the certificate of completion (55); spelling (56); the smaller proposals in the drafts (57); accepting the 5-year warranty default (58); licence, bond and insurance (59); the Website tool with no website (60); Allen's real email and phone (61); an accountant's review, which costs money (62); other things that would cost money (63).

**Answered on 2026-11-16 in the second message:** E1 (visual means pictures; on assigned jobs only), E2 (no customer amounts for Jaran), E3 (margin and overhead hidden), E4 (readiness when he is assigned the job), E5 (screens show DeYoung Contracting; the legal name where a legal name belongs), Q18 first part for the six values, and Sales handing over approved versions.

**Answered on 2026-11-16 after the second message:** Q21, edits (a) to (d), and Q26(b). Carson: "Yes to all four, and CI can skip untouched files."

**New, raised by the second message. Each is short, and each has what ships meanwhile.**

- **E10. Admin. Answered yes on 2026-11-17 ("Yes").** The rule of 2026-11-06 records Owner and Admin as one role, so an Admin may do everything Carson can, payments and settings included, except make another Admin or change Carson's role. Is that right? Meanwhile: that reading, and nobody is an Admin until Carson makes one.
- **E11. Project manager. Answered on 2026-11-17: Allen holds the seat and the default stands ("Project manager can be Allen. Let's keep it at default."). The two things that follow from the default stay open (plan question 32 and the margin-floor note).** The role takes the empty Office seat. The rule of 2026-11-06 records an "authorized PM" as a grant given to a named Sales person, and not as a role; the plan makes Project manager a role instead, and E11 asks Carson whether he would rather keep it a grant. Not said: who it is; whether a Project manager also approves change orders; whether a Project manager sees payments, margin or costs. Meanwhile: nobody holds the seat; a Project manager has what Sales has, on every job, and also approves and returns quotes, assigns jobs and signs readiness; change orders, payments and margin stay with Carson. Two things follow from that default: a Project manager may approve a quote they prepared themselves; and the margin-floor note at approval (PRC-7) is shown only to a person who sees costs, so a Project manager without the "Sees internal costs" grant approves without it. If he also wants an Office role, he says so.
- **E12. Labor pricing for Jaran. Answered on 2026-11-17 ("Yes install work pay. Yes he can change it."): the reading is right, and he may change a crew's pay rate. The pitch-step part is still open (plan question 31).** Read as what the company pays for install work, which Jaran sees and may change. Not read as the labor inside the customer's price, which he does not see. Is that right? And may he see and change what one crew is paid? Meanwhile: labor rates yes; a crew's pay-to, terms and rate override stay with the Owner or an Admin. Also: may the General contractor change the pitch step and the pitch bound (LAB-2 and LAB-4)? They are not prices, but a change to either moves the customer's price, which he does not see. Meanwhile, as the plan's default and not Carson's answer: only the Owner or an Admin sets a custom value for either; MAT-2, a product's coverage, takes no custom value and stays fixed per product. Recommended: keep them with the Owner or an Admin.
- **E13. "Every role" and prices. Answered on 2026-11-17 ("Correct.").** A person changes only a price their role can see: Sales the customer base rates, Jaran labor rates and supplier prices, the Crew role none. Is that right? Meanwhile: that rule.
- **E14. Jaran's work and the jobs assigned to him. Answered on 2026-11-17: with one General contractor his work covers every job; with more, each covers the jobs assigned to him.** Photos and the readiness sign-off follow the assignment. Should his Materials, Production and Closeout work follow it too? Meanwhile: open on every job.

**Still open from the first round.**

- **E6. Ten earlier fixture files (answered on 2026-11-17, "Fable can sign them."; all ten signed the same day, section 11.2)** from T11, T12, T13 and T14 still await Carson's sign-off. May the advisor sign those too? Meanwhile: unchanged.
- **E7. Labor warranty years. Answered on 2026-11-17 with a request for research; 5 years is offered as the default (section 3.5).** How many? Meanwhile: "Not set"; no warranty document is made and no job can close until he or an Admin accepts the suggested number or types another.
- **E8. A change after the final invoice. Answered in part on 2026-11-17: payments and invoices are done in the app; the adjustment path is still open (plan question 49).** D2 refuses it. Does he want an adjustment-invoice path built, with the CPA's review? Meanwhile: refused with the reason.
- **E9. His address in the design files. Answered yes on 2026-11-17.** It will also sit in the pinned design files in the private repository. Is that all right? Meanwhile: yes, as he gave it.

**Still open from before.**

- (Closed on 2026-11-17: Carson asked for real prices, and gave his phone and email for the second part. Section 11.) Q18, first part, one sentence, needed before A1a starts: that every figure without a constant ID, and every supplier price and customer quote in the design, is sample data and not a real one. The answers record shows Carson's yes for the six values only. Q18, second part: staff phone numbers, the support address shown in Help, the real booking link.
- (Closed on 2026-11-17: yes to Q21(e), and Q8 is approved.) Q21(e): one more small edit to `CLAUDE.md`, for the two sentences that Carson's answers changed (who approves a quote; where a price comes from). It is new, it is not one of the four he said yes to, and it is best answered before A14 starts. Recommended: yes. Also open inside Q21(a): the $0 hosting line, which waits for Q8.
- (Closed on 2026-11-17: Q8 approved; Q9 outside AWS; Q10 yes, changeable; Q28 decided yes by the advisor; Q29 yes.) Q8: approval of the recommended AWS setup and its charges. The Lightsail server Carson had made around 2026-11-08 is his to delete, as he chose on 2026-11-16; no server for the app exists. Still not given: the kind of server, the region, the processor, the fixed address and the sign-in user. Q9, Q10, Q28, Q29.
- (Updated 2026-11-17: groups B and D are answered, except Q19. Q26(c) is still open, and the two halves of Q26(b) are plan question 36.) Q26(c), and groups B and D as written in the plan. Q26(b) was answered with two halves in one sentence; Carson's words name the first (skipping a job whose files are untouched), and the answers file maps them to both. He may say if he meant only the first.
- Q1 proceeds as read. (Answered on 2026-11-17: "I understand".)
- (Still not answered on 2026-11-17.) From the final check's list, not answered in the second message: whether "everything in the back end" rightly stops at the fixed locks; whether "sales may create leads" rightly covers the whole first point; the spelling of Jaran; and a glance at the record of Carson's later messages.

**For counsel and the CPA, through Carson.**

- Counsel: whether a change order carries a right to cancel; who may sign a field form for the customer; the printed change-order wording; the printed warranty wording; what counts as last work for the lien deadline, and whose; the final-payment and lien-waiver wording when the final installment moves; how the display name DeYoung Contracting and the legal name Carson DeYoung print together on an agreement and on other legal documents.
- CPA: the D2 billing; the 1099 threshold.
- Added on 2026-11-17. Counsel: the short list in `docs/reference/legal/REVIEW.md`, section 7, twelve points in order of risk, starting with the two cancellation notices used together, the storm contract's refund deadline, emergency work and change orders; and what counts as last material for the lien deadline. CPA: the excise sentence under each total and the 2.041% factor, the adjustment invoice, and the reporting limit for payments to crews. Each review costs money and needs Carson's yes (plan questions 44 and 62). No session contacts an attorney or an accountant.

**Answered by the final check Carson asked for (2026-11-16).** The plan is approved on the condition that the four must-fix items were closed before A1a; they are closed (section 9). Q25 is answered yes, with conditions. The rule starts when Carson starts A1a by naming its branch; until then no task starts.

#### 8. Points for whoever runs the next step

1. The canvas changes must be in the design before task A1a pins it. The canvas change list lists them per package and names two choices the canvas owner must make: widening the I1 card, and when to apply the registry change.
2. The task text for this work and the answers file disagree on the email domain and the company domain. This file followed the answers file (section 0). The answers file grew while this work ran: the $24 AWS statement was first recorded and then withdrawn, and the plan now shows question 8 as open.
3. Research summary point 8 ended with an empty pair of brackets where the name of the Settings column was meant to be. The research file itself names it: `company.labor_warranty_years`.
4. The repository was only read. The edits are in the planning files and in the one canvas change list.
5. Second round. The canvas change list was rewritten row by row for Carson's second message. Its section 9 lists what changed since the first round, for an artboard that has already taken the first round. The Build B cards take their rows before they start; the Build A artboards take theirs as I1 follow-ups.
6. The final check's report and the answers record (part A) were not edited in the second round. The final check's must-fix item 2 (question 18, first part) is now answered for the six values; the one sentence about real prices is still asked before A1a.
7. The line numbers in the planning session's task list no longer match the plan: the second round added about 130 lines. The task ids, their order and their count of 72 are unchanged.
8. The second round was reviewed the same day. The final check's report gained a section "Round 2, 2026-11-16" with the verdict, the must-fix items and what is open for Carson. The edits that review made to this file and to the plan are listed in section 6.3.
9. The four must-fix items of that review were closed the same day, before A1a. Section 6.4 lists the edits. The final check's report and the answers record (part A) were not edited.
10. Third round, 2026-11-17. The canvas change list has a new section 10 with every design change this round causes, per package. Build A packages B21, B23, B25 and B26 were still running; they take their rows on the card if they can, and otherwise as I1 follow-ups. The Build B cards take theirs before they start.
11. The ten sign-off lines in `docs/reference/fixture-signoff-2026-11-17.md` name the advisor by a model name. The repository's arrangement of 2026-11-07 keeps model names out of repository files, and Carson's answer on question 24 lets the decision register quote his messages as written. So A1a writes "the advisor Carson named" in `CHANGELOG.md` and in the fixture status lines, and the decision register keeps the lines as written.
12. The price map, the import file and the store price file hold supplier costs and real store names. They are never committed and no price from them is written into the plan. They are handed to Carson as files to keep, he uploads the import file from his own copy after go-live, and the canvas build reads the price map before the pin. Carson chose this on 2026-11-17: "Option 1 for the prices" (section 11.6). The import file's columns were derived for the map; A43 fixes the list.
13. The drafts (`docs/reference/legal/drafts/`) are not the app's wording until Carson approves them (plan question 43). They were not run in the app. Three of them are proposals for an attorney and are not switched on by his approval: the lien waivers, the lien pack and the subcontract terms.
14. The answers record (part A), the research files, the drafts and `docs/reference/fixture-signoff-2026-11-17.md` were read and not edited in this round. The line numbers in the planning session's task list no longer match the plan; the task ids, their order and their count of 72 are unchanged.

#### 9. The final check of 2026-11-16 and its must-fix items

**Result.** The final check (the final check's report) approved the plan on the condition that four must-fix items were closed before A1a. All four are now closed in the app plan and the canvas change list. The check answered Q25 yes, with conditions; the conditions and the dated line are copied into question 25 of the plan. The rule starts when Carson starts A1a by naming its branch. These are the check's answers, not Carson's own words.

**The four must-fix items.**

1. The sample figures. Six figures in the design's sample registry are Carson's recorded values (PRC-1, PRC-2, LAB-1, LAB-2, LAB-3 and MAT-2), so the claim that every sample figure is invented was wrong. The plan now says, in 1.3, A1a, the 6.1 risk row, question 18 and critic row G25, that a figure carrying a constant ID must equal `constants.md` exactly, that every other figure is sample data, and that the A1a test checks both. This needs Carson's dated line (question 18, first part). It is not marked as answered.
2. Question 18, first part, is item 3 of the plan's list "Before A1a can start". A1a waits for it.
3. The canvas change list now says the access table has 25 rows today and 26 with the margin row; Jaran's balance word is "Paid", "Not paid" or "Unknown" everywhere, including the B12b row; and the B24 row says an area is offered only as far as its lock allows.
4. The check's result is recorded in the plan's header, item 2 of "Before A1a can start", A1a, the status list in section 7, question 25 and the last table in section 8.

**Also recorded.** The Lightsail server found on Carson's bill and his choice to delete it himself (section 0, item 4) are in question 8 of the plan, section 3, A52, the status list, the "Money and repo rules" list and the last table in section 8. Question 8 stays open. No value Carson recorded and no decision he made was changed.


#### 10. The second round: what rests on Carson's words and what is this file's reading

**On Carson's own words (each quoted in section 0).**

- The six recorded values stay as defaults; a role may change them, add custom pricing or import pricing, for labor and supplier pricing.
- Jaran adds and files photos on the jobs assigned to him.
- The General contractor sees no customer amounts; the Owner or an Admin can add permissions in Settings.
- Margin, overhead and the difference between costs and the customer price stay hidden from Jaran; his work is materials, install and the crew.
- Jaran has the readiness sign-off when the Owner, an Admin or a Project manager assigns him the job.
- Screens show DeYoung Contracting; the legal name stands in the Owner's account, in messages to or from the Owner and wherever a legal name is put.
- Sales may hand an approved quote or agreement to the customer from their own phone; a quote or estimate is approved first by the Owner, an Admin or a Project manager.
- He does not know what the four edits in Q21 are. After they were explained he answered: yes to all four, and CI may skip untouched files.

**This file's reading, chosen where his words left room. Each went the narrower way and each is asked back.**

| Point | Reading | Asked back as |
|---|---|---|
| What an Admin is | A second holder of the recorded Owner/Admin role; only the Owner makes or removes one | E10 |
| Where the Project manager sits | The empty Office seat, as the fifth role value; no sixth value | E11 |
| What a Project manager may do beyond approving quotes and assigning jobs | What Sales may do, on every job, and the readiness sign-off; no change orders, payments, margin or costs | E11 |
| Whether a Project manager approves change orders | No; the Owner or an Admin, as recorded | E11 |
| What "labor pricing" means for Jaran | What the company pays for install work, a cost he sees and may change; not the labor inside the customer's price | E12 |
| What "every role" means for prices | A person changes only a price their role can see; the Crew role none | E13 |
| What "import pricing from somewhere else" means | A file the person uploads; no outside service and nothing paid | stated in the plan; a paid feed needs Carson's approval |
| What follows "assigned to him" | Photos and the readiness sign-off; the rest of his back-end work stays open on every job | E14 |
| Customer threads and sent documents for Jaran | Not shown by default, because typed text and sent quotes can carry a customer amount | stated in the plan; the Owner or an Admin can add them |
| Who prices a change order Jaran prepares | The Owner or an Admin; he enters scope, quantities and costs | stated in the plan |
| Where a change order Jaran prepares is held before it has a price | A change request (`change_request` and `change_request_event`, a new migration in A36b), because migration 026 requires the three totals when a `change_order` row is made; migration 026, FX10 and the T15 rules on the three totals stay byte-identical | stated in the plan |
| Who changes LAB-2, LAB-4 and MAT-2 | They are not prices. Only the Owner or an Admin sets a custom value for LAB-2 or LAB-4; MAT-2 stays fixed per product | E12 |
| Whether Q18's second half is answered | Not recorded as answered; one sentence is still asked before A1a | Q18, first part |
| Where the legal name prints | The Owner's account, messages to or from the Owner, the legal identity line of a legal document, the Company pane, and wherever the Owner's seat is shown with its holder ("Carson D." becomes Carson DeYoung); a sentence that already says "Carson" stays | counsel, for how the two names print together |

**Updated 2026-11-17.** Carson answered E10 to E14. Five rows above now rest on his own words: what an Admin is ("Yes"); where the Project manager sits and what the role may do by default ("Project manager can be Allen. Let's keep it at default."); what "labor pricing" means ("Yes install work pay. Yes he can change it."); what "every role" means for prices ("Correct."); and what follows the assignment, which he changed: with one General contractor the back-end work covers every job, and with more it follows the assignment. Still this file's reading: the pitch step and the pitch bound (plan question 31), customer threads for Jaran (34), who prices a change order he prepares (35), and where the legal name prints (38). Section 11.5 lists the readings of the third round.

**Not changed.** No golden fixture value, no value in `constants.md`, no clock and no legal wording. Nothing that costs money is planned. The task list is still 72 tasks in the same order.


#### 11. The third round: Carson's answers of 2026-11-17

Carson's message is quoted word for word in section 0. This section says how each answer was read, what was done the same day on his word, the dated lines each task writes, which readings are this file's own, and what costs money. Nothing here is recorded as Carson's answer unless the answers record (part A) records it.

##### 11.1 How each answer was read

| Item | Plan question | Carson's words | Reading | Status |
|---|---|---|---|---|
| 1 | Q18, first part | "pull real prices from the artifact Roof Studio lab and roof layer Studio that we have already organized and pulled into." | The design shows real store prices from his roofing artifacts, under neutral names. Their store price file, kept outside the repository, holds 453 products from two Sioux Falls stores, 337 priced, captured 2026-11-15. A price is a snapshot and a missing price is unknown | Answered. It raised an open point, that git never holds supplier costs (plan question 39), which Carson answered the same day: "Option 1 for the prices" (11.6) |
| 2 | Q21(e) | "Yes" | A14 brings the two `CLAUDE.md` sentences up to date | Answered yes |
| 3 | E10 | "Yes" | An Admin does everything the Owner does, except make another Admin or change the Owner's role | Answered yes |
| 4 | E11 | "Project manager can be Allen. Let's keep it at default. With permissions subject to change from owners settings like with every role and every permissions. But this can be the default." | Allen is the Project manager. Project manager is its own role seat with the default rights of section 2.7. The Owner can change every role's rights in Settings | Answered |
| 5 | E12 | "Yes install work pay. Yes he can change it." | "Labor pricing" for Jaran is install work pay. He may change what a crew is paid | Answered. The pitch-step part is open (plan question 31) |
| 6 | E13 | "Correct." | A person changes only a price their role can see | Answered |
| 7 | E14 | "If there is only 1 general contractor in the company like this first example. Then yes have this as the default. But if there are more then we change it to jobs assigned to him." | With exactly one General contractor, his Materials, Production and Closeout work covers every job. With more than one, each covers only the jobs assigned to him | Answered |
| 8 | E6 | "Fable can sign them." | The advisor he named may sign the ten T11 to T14 fixture files | Answered. Signed the same day (11.2) |
| 9 | E7 | "That would be dependent on the company. Do research for an average for default." | A researched default for the labor warranty years, changeable per company | Answered. Research done; 5 years offered (section 3.5) |
| 10 | E8 | "We should be able to do payments and invoices all in the app or website with ability to send docs through email and number." | Invoices and payments are done in the app. Documents are sent by email and by phone number. The $0 path is the person's own email or text app | Answered in part. The adjustment invoice is open (plan question 49). Card or bank processing and app-sent messages cost money (41, 42) |
| 11 | E9 | "Yes" | His address may sit in the design files | Answered yes |
| 12 | Q8 | "I approve." | The recommended AWS setup (one EC2 `t4g.small`, Ohio, about $22.11 a month) and the charges in plan section 3.3. Carson creates the resources himself, at the rehearsal or at go-live | Approved. Nothing is created yet |
| 13 | Q9 | "We can also have a second outside copy." | A second backup copy outside AWS, beside the copy in AWS | Answered |
| 14 | Q10 | "Yes but with ability to change later if I ask about it." | The short-lived deploy sign-in with no stored key; changeable later if he asks | Answered yes |
| 15 | Q28 | "Whatever fable thinks is best I approve." | The rehearsal is the advisor's call | Decided yes by the advisor (11.2) |
| 16 | Q29 | "Yes" | A free outside uptime check | Answered yes |
| 17 | Q17 | "We can forget about wix. I deleted that domain and account. I don't have it anymore." | The website and the therooftec.com domain are deleted. No website intake route. Every line that said the older domain stays with the website is wrong now and is removed | Answered |
| 18 | Q18, second part | "Just use my number(712-230-4608) email(deyoungtechnologiesllc@gmail.com) for now." | Staff phones, the support contact and the booking contact use his phone (712) 230-4608 and his email deyoungtechnologiesllc@gmail.com for now | Answered |
| 19 | Q14 | "I want /advisor to do research on these documents and opus to figure it out together and I will approve whatever you find and make because I know nothing about documents with roofing and legal stuff." | The advisor researches the customer documents, the drafting session drafts them with the advisor, and Carson approves what they make | Delegated. Done the same day (11.2). His approval of the drafts is plan question 43 |
| 20 | Q16 | "Yes." | Deleted jobs can be restored for 90 days | Answered yes |
| 21 | Q15 | "Must be within 120 days of last day of work or material delivery. So it will be unknown until a real project is made." | The lien rule of section 3.6 | Answered. It replaces the contractor-work-days reading |
| 22 | Q7 | "Let's make the first real job the 1601 s discovery Ave Sioux Falls sd 57106." | The first real job is 1601 S Discovery Ave, Sioux Falls, SD 57106. It takes the plan's recommended number, P-1001, and the 12 steps are worked out from the 8 stages | Answered |
| 23 | Q12 | "yes" | The live map is styled close to the drawing and the map area is an allowed difference | Answered yes |
| 24 | Q13 | "Yes." | The answers record maps this to yes and does not say which way. Read as yes to the recommended answer: the four symbols stay as designed | Answered; the plan says how it was read |
| 25 | Q20 | "Yes." | A reference picture changes only with his dated line | Answered yes |
| 26 | Q22 | "yes" | The canvas plan's own 14 questions stand as written | Answered yes |
| 27 | Q23 | "yes" | "Add a company" starts an empty company; a team is a name only | Answered yes |
| 28 | Q27 | "yes. We are working on it with the artifacts." | The first-use state for the 3D model until a real model exists. His roofing artifacts hold a measured model of 1601 S Discovery Ave, which ends the first-use state for the first job | Answered yes. How the model reaches the app is plan question 51 |
| 29 | Q24 | "Try to but if fable can improve on something I'm okay with that." | Quote his messages as written where possible; the advisor may improve the wording | Answered |
| 30 | Q1 | "I understand" | New screens on the engine that stays | Answered |

**Not covered by his list and still open**, as the answers record lists them: 32 a Project manager approving his own quote; 33 one-off quote prices for Sales or a Project manager; 34 Jaran and customer message threads; 35 change-order pricing by the Owner or an Admin; 36 both halves of the CI answer; 37 the design-folder line in `CLAUDE.md`; 38 "Carson DeYoung" on the Owner's seat.

##### 11.2 What was done the same day on his word

**The ten fixture files (item 8).** The advisor reviewed and signed all ten: `fx06-warning-only`, `hip-dormer`, `two-mode` and `stale-price` (T11); `fx06-finalized` and `fx07-version-chain` (T12); `s31-holiday-clocks` and `fx15-communications` (T13, with one T14 case); `fx09-installments` and `t14-named-cases` (T14). No defect was found and no expected value was changed.

- Method: the headline values were worked by hand, and then every number and date in the ten files was worked out again by a separate script that shares no code with the app. It made 357 comparisons and found no difference. The repository's own test suite was not run, because the repository was read only.
- Five readings are part of the sign-off, and Carson can change any of them with a new dated line: the footprint area is cut to the whole square foot with no rounding up; a price is stale only when it is older than the threshold; the two-mode tolerance is inclusive and is taken of the roof-measured area; the deposit cap is the lesser of 10% and $1,000; and a reversal takes back all that remains of a payment.
- Not covered: counsel's lines (the clocks and the rules pack), the CPA's lines and the roofing reviewer's lines are still unsigned. Every unset constant stays unset. Two cases marked "not run" prove nothing yet.
- Two notes for counsel, neither a defect: the body of the storm statute says payments are returned "within ten days" while its form says ten business days; and whether an observed holiday counts under the federal rule.
- For A1a: the ten lines go into `CHANGELOG.md` under one entry dated 2026-11-17, each file's status line changes and nothing else in it, the acceptance pack's "Holiday clocks" row names its case, and the matching open items in `c-asphalt.md` and the task records close. Section 8, point 11, says how the lines name the advisor.

**The rehearsal (item 15).** Decision: yes. Run it once, for at most two days, with a ceiling of $3.00 and about $1.50 expected. The reason is that the arm64 processor and 2 GB of memory would otherwise be tested for the first time on go-live day, and the rehearsal also proves a backup, the restore drill and a rollback on the real server size. Seven conditions: it runs after A52 and A53 are merged and the free arm64 run is green; Carson sets the budget alert and creates and deletes the stack, and a session only presses "Run workflow" from main and reads the results; synthetic data only; anything above $3.00 or a third day needs a new yes; everything is torn down in the same sitting, and Carson checks the bill a day or two later; the measured values go into the task record; and if 2 GB is not enough, the session records what it measured and stops, because the choice of a larger server changes the monthly price and goes back to Carson. The full text is section 9 of `docs/reference/fixture-signoff-2026-11-17.md`.

**The labor warranty default (item 9).** `docs/research/labor-warranty.md`. The range found is 1 year to lifetime. Most contractors offer 1 to 5 years, some 10, a few more. No formal survey was found, so 5 years is a judgment from trade articles, manufacturer pages and consumer guides. It is recommended as the default, with 10 years as a standard choice for jobs under a manufacturer's programme. Section 3.5 says how the app uses it.

**The customer documents (item 19).**

- Research: `docs/reference/legal/research-law.md`. Every legal fact carries its address and the date read, 2026-11-17. It is research, not legal advice.
- Outline: `docs/reference/legal/OUTLINE.md`. 23 documents, D01 to D23, in three groups: price and agreement papers; cancellation, consent and signing records; money, completion and lien papers.
- Drafts: one file for each document in `docs/reference/legal/drafts/`, and `shared-fields-and-patterns.md`. Company details are fields filled from Settings.
- Review: `docs/reference/legal/REVIEW.md`. The words the law dictates match the saved statute pages word for word, apart from two deliberate changes in the door-to-door form that are on the attorney's list. No draft makes a deadline later than the law allows. No draft holds a waiver of a cancellation right, a confession of judgment, a deductible promise, a card or bank payment line, a late fee, a store name or a brand name. No unknown value prints as $0.00. The review fixed 22 small slips and set nine must-fix points; the drafting session closed all nine (section 10 of the review).
- What the research found that the repository's rules do not hold yet: South Dakota has its own door-to-door statute beside the federal rule; the storm statute's refund deadline is worded two ways; the lien clock needs a last-material date; the City requires a roofing contractor licence, a bond and an insurance certificate, and the State an excise tax licence; and customer documents may be needed in the language of the sales talk.

**The price map (item 1).** The price map names, for each supplier price line the design shows, the real product and price that takes its place, for two stores shown as "West store" and "East store". The import file has 22 rows. Two pick-list lines have no captured price and stay unknown, and the design's own unknown line stays unknown. Both files, and the store price file they were made from, hold supplier costs and store names and stay out of git. They are handed to Carson as files to keep (11.6).

##### 11.3 Decisions and the dated lines to write

Each line is written to `CHANGELOG.md` and the decision register by the task named. A line that goes into any repository file other than the decision register names no model.

- **Roles (A14, `docs/spec/permissions.md`).** "2026-11-17, Carson: Admin, 'Yes'. Project manager, 'Project manager can be Allen. Let's keep it at default. With permissions subject to change from owners settings like with every role and every permissions. But this can be the default.' An Admin does everything the Owner does, except make another Admin or change the Owner's role. Project manager is a role with the default rights recorded here, and Allen holds it. The Owner can change a role's rights in Settings."
- **Crew pay and labor rates (A14, A46).** "2026-11-17, Carson: 'Yes install work pay. Yes he can change it.' The General contractor sees and may change the labor lines that are prices and what one crew is paid. Pay-to and terms on a crew record stay with the Owner or an Admin."
- **Who changes which price (A18).** "2026-11-17, Carson: 'Correct.' A person changes only a price their role can see."
- **The General contractor's job scope (A15).** "2026-11-17, Carson: 'If there is only 1 general contractor in the company like this first example. Then yes have this as the default. But if there are more then we change it to jobs assigned to him.' While a company has exactly one General contractor, his Materials, Production and Closeout work covers every job. With more than one, each covers the jobs assigned to him. Photos and the readiness sign-off follow the assignment in both cases."
- **Question 21(e) (A14).** "2026-11-17, Carson: 'Yes'. The two `CLAUDE.md` sentences on who approves a quote and where a price comes from are brought up to date."
- **Real prices (A1a, A43).** "2026-11-17, Carson: 'pull real prices from the artifact Roof Studio lab and roof layer Studio that we have already organized and pulled into.' The design shows real store prices under neutral names. Git holds no supplier cost: the pinned design carries sample figures in their place, and real prices reach the app only through the price import, whose file is never committed." And: "2026-11-17, Carson, on the options put to him: 'Option 1 for the prices.' The pinned copy carries sample figures, and real prices live only on the canvas and in the live app's database, through the import file, which is never committed. The rule that git holds no supplier cost stands unchanged."
- **The lien deadline (A10).** The line in section 3.6.
- **The labor warranty default (A12a).** The line in section 3.5.
- **The restore window (A47).** "2026-11-17, Carson: 'Yes.' Deleted jobs can be restored for 90 days. The 90 days is a setting. Nothing is deleted on a timer."
- **Hosting (A53, with edit (a) of question 21).** "2026-11-17, Carson: 'I approve.' The recommended AWS setup and the charges listed in the plan's section 3.3 are approved. Carson creates the resources himself. A charge that is not on that list, or a higher price on the day, goes back to him."
- **Backups and deploy (A52).** "2026-11-17, Carson: 'We can also have a second outside copy.' Each night's encrypted backup is also copied to a storage account outside AWS that Carson creates." And: "2026-11-17, Carson: 'Yes but with ability to change later if I ask about it.' The deploy signs in with a short-lived token and stores no key."
- **The rehearsal (A53b).** "2026-11-17. Carson left the rehearsal to the advisor he named and approved what that advisor decides. Decision: yes, once, at most two days and $3.00, with the conditions recorded in the task."
- **The uptime check (A54).** "2026-11-17, Carson: 'Yes'. A free outside uptime check, which Carson creates."
- **The website (A19).** "2026-11-17, Carson: 'We can forget about wix. I deleted that domain and account. I don't have it anymore.' No website intake route is built."
- **Company contact (A49, A54).** "2026-11-17, Carson: 'Just use my number(712-230-4608) email(deyoungtechnologiesllc@gmail.com) for now.' Staff phones, the support contact and the booking contact use them until he gives others." These are company values in the database. In git they sit in the pinned design, in this dated line and in the recorded plan, as he gave them "for now". Plan question 50 asks him whether that is all right.
- **Payments, invoices and sending (A34).** "2026-11-17, Carson: 'We should be able to do payments and invoices all in the app or website with ability to send docs through email and number.' Invoices and payments are recorded in the app. A customer document is sent by email or by text from the sender's own app, and the app records the hand-over. Card or bank processing and messages sent by the app itself are not built; each needs Carson's approval of its cost."
- **Customer documents (A32).** "2026-11-17, Carson, on the customer documents: 'I will approve whatever you find and make because I know nothing about documents with roofing and legal stuff.' The documents were researched, drafted and reviewed the same day. The drafts become the wording the engine prints once Carson approves them." His approval itself is a later dated line.
- **The first real job (A17, A55).** "2026-11-17, Carson: 'Let's make the first real job the 1601 s discovery Ave Sioux Falls sd 57106.' The job counter starts at P-1001, and that job is P-1001."
- **The smaller answers (A1a).** One line for the yes to the live map, the four symbols as read, the reference pictures, the canvas plan's 14 questions, and companies and teams; one line for the 3D model ("yes. We are working on it with the artifacts."); and one for question 1 ("I understand").
- **Quoting (A1a).** The decision register quotes his messages word for word, as his answer to item 29 allows. Every other repository file names no model.
- **The ten fixture files (A1a).** The ten lines of the sign-off file.

##### 11.4 What rests on Carson's words and what is this file's reading

| Point | Reading | Asked back as (plan question) |
|---|---|---|
| The warranty "default" | 5 years is offered in Settings and becomes the company's value when the Owner or an Admin accepts it. It is not applied to a customer document by itself | 58 |
| The lien rule | "The later of" the two dates; calendar days; only days up to physical completion; the 120 days as a setting accepted once; still provisional | 52 |
| "In the app or website" | The app, and the customer link page at app.rooftecstudio.com, since the website itself is deleted | none; stated in the plan |
| "Send docs through email and number" | The person's own email or text app, opened by the app with the address or number, the message and the link, at $0 | 41 and 42 for the paid ways |
| The job number of the first job | P-1001, the plan's recommended default, which his answer did not change | none; stated in the plan |
| Question 13 | Yes to the recommended answer: the symbols stay as designed | stated in the question |
| Real prices and git | Carson's own answer since 2026-11-17 ("Option 1 for the prices"): the canvas shows real prices; the pinned copy carries sample figures; the live app gets real prices from the import. How the three price files are kept is the plan's rule (11.6) | 39, answered |
| The second supplier's name | "East store" | 40 |
| "I will approve whatever you find and make" | A statement that he will approve, and not the approval itself. The drafts wait for his approval | 43 |
| Staff phones | Every staff phone shows the company number until each person's own is typed | 61 for Allen |
| Allen's sign-in name | `allen@rooftecstudio.com`, invented by the plan | 61 |
| His phone and email in the pinned design | Yes meanwhile, like the address | 50 |
| The measured model | It ends the first-use state for P-1001 when it is attached; no upload control is built until he answers; the pinned design keeps the drawn sample house | 51 |
| The approval of question 8 | The setup and the charges in section 3.3 at the listed prices; the budget alert at the suggested $30, which he sets himself | none; a higher price goes back to him |
| "A second outside copy" | In addition to the copy in AWS, not in place of it | none |
| The Website tool | It stays in the design, names no outside website and shows its first-use state | 60 |

##### 11.5 What costs money and needs Carson's yes

Approved on 2026-11-17, and started only when Carson creates the resources himself: the hosting setup with the charges in plan section 3.3, and the rehearsal at no more than $3.00.

Not planned, and each needs his yes first:

- card or bank payment processing in the app;
- texts or emails sent by the app itself, and any automated marketing message;
- an attorney's review of the customer documents, and an accountant's review;
- a paid e-signature service;
- certified mail, the register of deeds filing fee and a notary, for lien papers;
- a paid translation of the documents;
- access to the national do-not-call registry before any cold calls;
- a paid price feed or a per-lookup price service;
- a manufacturer's warranty programme that charges to enrol or to register;
- a paid tier of the uptime check or of the second storage account, and paid CI minutes;
- the business's own start-up costs that the research found: the City licence and exam, the bond, the insurance and permits.

**Not changed in this round.** No golden fixture value, no value in `constants.md`, no clock and no stored legal wording. No account was made and nothing was bought. The repository was only read. The task list is still 72 tasks in the same order.

##### 11.6 Question 39: real prices and git

**Carson's words, 2026-11-17, in a separate message after the list of 38 (verbatim):** "Option 1 for the prices"

**The options as put to him**, as the answers record (part A) records them: Option 1, the canvas design he views shows real store prices, the copy pinned into the repository at A1a has those figures swapped for sample figures, and real prices reach the live app only through the price-list import, which stays outside the repository. Option 2, allow the public shelf prices in the private repository.

**Reading.** Option 1 is the plan's (a). The pinned copy carries sample figures. Real prices live only on the canvas and in the live app's database, which they reach through the import file, and that file is never committed. The `CLAUDE.md` rule stands unchanged: git never holds supplier costs. No dated change to that rule is written. A1a's test checks that no supplier price field in the pinned files, and no figure worked out from one, differs from its sample figure, and the session that makes the pin searches the pinned files for every real figure in the price map before the commit.

**The plan's rule, not his words.** The three price files (the price map, the import file and the store price file) are handed to Carson as files to keep. He uploads the import file from his own copy after go-live. The canvas build reads the price map before the pin, and the pin-time search reads it from outside the repository. This closes the second part of the third-round review's must-fix item (section 6.7). The review also asked Carson whether he wants the three files sent to him (its section T6, item 2); the plan hands them to him, and he may say if he wants it otherwise.

**Not changed by this answer.** No golden fixture value, no value in `constants.md`, no design change on the canvas, and the task list of 72.


#### 12. The fourth round: "recommended on everything" (2026-11-17)

##### 12.1 Carson's words and how they are read

**Carson's words, 2026-11-17 (verbatim):** "recommended on everything"

**What he was asked just before:** the open questions in the app plan, section 7 (19 in both parts, 26(c), 31 to 38, and 40 to 63; question 39 was already answered), and four canvas decisions from the Build A review: whether Jaran records a supplier's invoice, credit and payment on Materials; whether the refund date is counted 10 business days from the day the notice arrives; whether Sales read "Owner only" for installments on jobs that are not theirs; and the LAB-4 name and the missing LAB-7.

**The reading** (the one in the answers record (part A), last block):

1. Where the plan writes a recommended answer, that answer is now Carson's answer.
2. Where a question writes no recommendation, its stated "Meanwhile" default is now the answer. The plan marks each such question.
3. A recommended answer never gives permission to spend money. Questions 41, 42, 44, 62 and 63 stay at $0. Each needs Carson's own separate yes.
4. A recommended answer cannot supply a fact only Carson knows. Questions 46, 54 and 61 keep their default and stay open.
5. Where the answer is "ask an attorney" or "ask an accountant", the recommendation is recorded, nothing is paid for, and the $0 interim rule runs.

**The dated line** every task below quotes: `2026-11-17, Carson: "recommended on everything"`.

**Count.** 41 items: 31 answered and 10 open. The 10 are five that cost money (41, 42, 44, 62, 63), three that need a fact (46, 54, 61), one that needs a picture only Carson has (the measured model), and one that is the same point as 46 (the customer and step of P-1001). So nine distinct items reach Carson again before A51.

##### 12.2 How each item was read

"Recommended" means the plan wrote a recommendation. "Default" means it wrote none, so its "Meanwhile" default is the answer.

| Item | Answer taken | Basis |
|---|---|---|
| Q19, first part: credit lines on the map | The required lines stay as each licence asks, inside the live map area and on a credits page; neutral words everywhere else. The live map is switched on | Recommended |
| Q19, second part: words | Yes to both: no "simulated", the customer signing page hidden, evidence modes kept, neutral product and store names | Recommended |
| Q26(c): paid CI minutes | No | Recommended. Spends nothing |
| Q31: pitch step and bound | Only the Owner or an Admin sets a custom LAB-2 or LAB-4; others read both; coverage fixed per product | Recommended |
| Q32 | Allen may approve a quote version he prepared; the record names him as preparer and approver | Default |
| Q33 | Only the Owner or an Admin types a price on one quote | Default |
| Q34 | Jaran reads no customer thread or sent document unless the Owner or an Admin adds it | Default |
| Q35 | Jaran enters scope, quantities and costs; the Owner or an Admin sets the price | Default |
| Q36 | CI skips untouched files and runs Node 24 and the stack check on main only; main runs every job | Default |
| Q37 | No line in `CLAUDE.md` for the design folder | Default. Not a yes to a `CLAUDE.md` edit |
| Q38 | "Carson DeYoung" on the Owner's seat | Default |
| Q40 | "East store"; P-1032 keeps its typed figures; MAT-4 unset; three lines "unknown" | Default |
| Q41 | Not answered | Costs money |
| Q42 | Not answered | Costs money |
| Q43 | The 23 drafts approved as templates for practice mode; "pending counsel" printed once in the footer; no real customer signs until an attorney has looked at the short list or Carson records a dated decision | Recommended (in plan 1.4e rule 5 and the review). See 12.4 |
| Q44 | Not answered | Costs money |
| Q45 | Path B: no emergency authorization | Default |
| Q46 | Not answered | A fact only Carson knows |
| Q47 | D1 stands; a change order stays a practice copy; no real change order or priced hidden-condition work until an attorney answers or Carson records a dated decision | Default |
| Q48 | The drafted excise sentence prints under each total on practice copies; the engine's line stays "pending CPA review" | Default |
| Q49 | A change after the final invoice is refused with the reason | Default |
| Q50 | His phone and email stay in the pinned design | Default |
| Q51 | The Owner or an Admin attaches a model file to a job; stored like a photo; never committed; no picture of the model in the pinned design | Recommended, both points |
| Q52 | The lien reading of 1.4f stands; he still accepts the 120 days once in Settings | Default |
| Q53 | The engine's override stays; it is offered only after both cancellation windows end | Default |
| Q54 | Not answered | A fact only Carson knows |
| Q55 | The Owner or an Admin only signs the certificate | Default |
| Q56 | "license" and "color" on customer documents | Recommended |
| Q57 | Eight proposals apply on practice-mode papers; two are recorded and held | Follows Q43. See 12.4 |
| Q58 | Labor warranty default 5 years, 10 years offered; entered at the first set-up | Recommended. See 12.4 |
| Q59 | A real agreement stays in practice mode until both licence numbers are entered | Recommended |
| Q60 | The Website tool stays as designed | Default |
| Q61 | Not answered | A fact only Carson knows |
| Q62 | Not answered | Costs money |
| Q63 | Not answered | Costs money |
| C1 | Jaran records a supplier's invoice, credit and payment on Materials | The drawn state, kept |
| C2 | The refund date is the tenth business day after the notice arrives, provisional; the attorney's confirmation is recorded as a recommendation | The drawn state, kept |
| C3 | Sales read "Owner only" for installments and open no money document on a job that is not theirs | The drawn state, kept |
| C4 | LAB-4 named "First band's upper bound", status unknown; LAB-7 a rule row with no value to change | The canvas owner's decision, kept |
| C5 | Not answered | Only Carson has the picture |
| C6 | Not answered | Same point as Q46 |

##### 12.3 Dated lines to write

Each line is written to `CHANGELOG.md` and the decision register by the task named. Each quotes `2026-11-17, Carson: "recommended on everything"` and names no model. A line that changes a rule file is written before the task builds what it covers.

- **A1a (the mapping, Q37, Q50).** "2026-11-17, Carson: "recommended on everything". The mapping of this answer to each open question is recorded in the decision register. No line is added to the layout list of `CLAUDE.md` (question 37, default); an edit to that file needs Carson's own yes. His phone and email stay in the pinned design as the company's printed contact and can be changed in Settings (question 50, default)."
- **A1c (Q26(c), Q36).** "2026-11-17, Carson: "recommended on everything". No paid CI minutes are bought (question 26(c)). CI may skip a job whose files did not change and runs the Node 24 check and the stack check on main only; main still runs every job (question 36)."
- **A10 (Q52).** "2026-11-17, Carson: "recommended on everything". The lien deadline is read as plan section 1.4f reads it: 120 calendar days from the later of the last day of work and the last material delivery, counted only up to physical completion, one date shown, labelled provisional, unknown until a real job has the dates. Carson accepts the 120 days once in Settings; this line does not type it. What counts as last work and last material is for an attorney." This goes in the header note of `constants.md` with the dated note of section 3.6; the CLK-9 row, the machine-readable block and the constants version stay byte-identical.
- **A12a (Q58).** "2026-11-17, Carson: "recommended on everything". DeYoung Contracting's default labor warranty is 5 years, and 10 years is offered as the standard other choice. Both can be changed in Settings. The value is entered at the first set-up with this line as its source. A warranty record keeps the years it was written with." No value is added to `constants.md` and no fixture moves.
- **A14 (Q32, Q33, Q34, Q35, C1, C3).** "2026-11-17, Carson: "recommended on everything". A Project manager may approve a quote version that he prepared, and the record names him as preparer and approver. Only the Owner or an Admin types a final price on one quote (PRC-11 unchanged). The General contractor reads no customer message thread or sent document unless the Owner or an Admin adds that permission. The General contractor enters a change order's scope, quantities and costs, and the Owner or an Admin sets the price. The General contractor records a supplier's invoice, credit and payment on Materials; the fixed lock covers customer money only. In the office app Sales read 'Owner only' in place of deposit and installment amounts and open no money document on a job that is not their own." These go in `docs/spec/permissions.md` and `CHANGELOG.md`.
- **A18 (Q31).** The header note of `constants.md` for LAB-2, LAB-4 and MAT-2 carries: "2026-11-17, Carson: "recommended on everything". Only the Owner or an Admin sets a custom value for LAB-2 or LAB-4. MAT-2 takes no custom value." In place of "until Carson answers otherwise".
- **A28 (Q51).** "2026-11-17, Carson: "recommended on everything". The Owner or an Admin attaches a model file to a job. It is stored like a photo and never committed. No picture of a real house's model goes into the pinned design."
- **A32 (Q43 and its rule changes, Q45, Q47, Q48, Q55, Q56, Q57).** One line each. Q43: "The 23 drafted customer documents are approved as the templates for practice mode, with 'pending counsel' printed once in the footer. No real customer signs one until an attorney has looked at the short list, or Carson records a dated decision that changes this rule." With it: two notice forms in place of the engine's one, and the South Dakota door-to-door statute cited beside the federal rule. Q45: "No emergency authorization is issued; urgent work goes on an ordinary agreement and its cancellation notice is honoured in full." Q47: "No real change order is made, and no hidden-condition work that adds to the price, until an attorney answers or Carson records a dated decision." Q48: "Under each total the practice copies print: The total is the full price for the work. Any contractor's excise tax is inside the total and is never added on top." Q55: "The Owner or an Admin signs the certificate of completion for the company." Q56: "Customer documents print 'license' and 'color'; the statutes' own words and the field names are unchanged." Q57: the eight proposals that apply, and the two held, as in the answers record (part A).
- **A33 (Q53, Q59, C2).** Q53: "The engine's override of the order hold stays, CLK-7 is not rewritten, and the screen offers it only after both cancellation windows end." Q59: "A real agreement stays in practice mode until both licence numbers are entered in Settings." C2: "The refund date after a cancellation is the tenth business day after the notice arrives (CLK-8, provisional), labelled provisional; no later date is shown."
- **A41 (Q19).** "2026-11-17, Carson: "recommended on everything". The live map is switched on. The credit line each licence requires appears word for word inside the live map area and on a credits page, and no third-party name appears anywhere else." This is the entry on the allowed-differences list.
- **A43 (Q40, C4).** Q40: "The second supplier reads 'East store'; the closed sample job P-1032 keeps its typed sample figures; the West store setting (MAT-4) stays unset; roof vent, coil nails and pipe boot read 'unknown'." C4: "LAB-4 is named 'First band's upper bound', status unknown. LAB-7, 'Steep add-ons', is a rule row with no value to change, and the General contractor types no steep add-on on a job."

##### 12.4 What rests on Carson's words and what is this file's reading

| Point | Reading |
|---|---|
| "recommended on everything" | Carson's words. The reading of 12.1 is the one already recorded in the answers file before the mapping was written |
| Q43 has no "Recommended:" line of its own | The recommendation is in plan 1.4e, rule 5, and in the review, section 1: approve the set as the templates for practice mode, and no real customer signs until an attorney has looked at the short list. Carson also wrote on 2026-11-17: "I will approve whatever you find and make because I know nothing about documents with roofing and legal stuff." The plan read that as a promise to approve. The answer is the approval |
| Q57 has no recommendation and its default was "none is applied" | Question 43 says approval of the drafts also decides the rule changes of 1.4e, and that list holds every proposal in Q57. Leaving them out would make the approved papers print sentences the app does not keep. So they are read as decided with Q43, on practice-mode papers only, with two held back. All are on the careful side for the customer, none costs money, and none reaches a real customer while the documents are practice copies. If Carson wants any changed, he names it and that line is taken out before A32 builds it. This is this file's reading, not his words |
| Q58 and where the 5 years goes | The number is the length of Carson's own promise to a customer, so it is entered as a company value in Settings at the first set-up and is not written into the signed constants file. This is this file's reading |
| Q37 | A default is not a yes to editing `CLAUDE.md`. The line stays out and he can still say yes later |
| LAB-7 | The plan's pricing table listed LAB-7 among the labor lines a custom price may fill. The canvas owner drew it as a rule row with no single value, so it has no "Change…". Both hold: the Pricebook row takes no custom price, and a steep add-on stays a dollar entry on a job's section, typed where the design draws it. Jaran does not type one. The plan's sentence was brought up to date |
| C1 to C4 | The review wrote no recommendation. The canvas owner kept each as drawn, so the drawn state is the answer taken. This is this file's reading |

##### 12.5 What costs money and needs Carson's yes

Nothing changes. Approved on 2026-11-17 earlier and started only when Carson creates the resources himself: the hosting setup with the charges in plan section 3.3, and the rehearsal at no more than $3.00.

Still not planned, and each needs his own separate yes: card or bank payment processing (Q41); texts or emails sent by the app itself (Q42); an attorney's review (Q44); an accountant's review (Q62); and the other items of Q63 (a paid e-signature service, certified mail, filing fees and a notary for lien papers, a paid translation, access to the national do-not-call registry, a paid price feed, a manufacturer's warranty programme, a paid tier of the uptime check or of the second storage account). Paid CI minutes were answered no (Q26(c)). The business's own start-up costs for the City licence, the bond and the insurance are not planned here (Q59).

##### 12.6 Still open after this answer

| Item | Why it stays open | What runs meanwhile, at $0 |
|---|---|---|
| Q41 | Costs money: a fee on each payment | Check, cash or the customer's own transfer, recorded in the app |
| Q42 | Costs money: a fee for sending | The person's own email or text app; the hand-over is recorded |
| Q44 | Costs money. The review recommends it before a real customer signs | "Pending counsel" printed; practice mode; no session contacts an attorney |
| Q62 | Costs money | "Pending CPA review"; no session contacts an accountant |
| Q63 | Each item costs money | None is planned |
| Q46 and C6 | A fact only Carson knows | P-1001 is a practice run; the canvas shows "not entered" |
| Q54 | A fact only Carson knows | "Carson DeYoung, doing business as DeYoung Contracting", pending counsel |
| Q61 | A fact only Carson knows | Carson types Allen's real email at the invite; the phone shows the company number |
| C5 | Only Carson has the picture | "No model yet." on P-1001 |

Points inside answered questions that wait for an attorney or an accountant, and so for Q44 or Q62: Path A for emergency work (Q45); whether a change order carries its own right to cancel (Q47); the excise sentence (Q48); what counts as last work and last material (Q52); the refund count (C2); the retention numbers (Q57). The plan says A51 and go-live cannot start while the open-items list has a line, so the nine items reach Carson again before A51. A plain "no" closes a money item.

##### 12.7 Edits made for this round

- **The app plan.** A header paragraph, a line in "Read this first", a bullet in section 0, a sentence in 1.3, 1.4a, 1.4b, 1.4c (parts 4, 10 and 11, the labor row of the table, the pitch row, the dated line and the paragraph after it), 1.4d, 1.4e, 1.4f, 1.5, 2.2 and 3.3; section 7 (intro, a new status block, the status lines of 2026-11-17, questions 6, 14, 15, 18, 19, 21, 26, 27, E7, E8, E11, E12, every question of group F, and a new group G for the canvas decisions); tasks A1a, A1c, A3, A9, A10, A12a, A14, A15, A18, A28, A31a, A32, A33, A34, A36b, A37, A38, A41, A43, A45, A49, A51, A54 and A55 and the Stage 2 intro; section 6.1 (four rows changed, one added); and a new fourth-round table in section 8. The task count is unchanged at 72: the mapping adds and removes no task. A32 keeps its split note (A32b would make 73), and the split is decided when the file count is measured at the start of A32.
- **`docs/reference/legal/drafts/` and `docs/reference/legal/REVIEW.md`.** The spelling of Q56 applied to the printed words of every draft by the word list in `shared-fields-and-patterns.md`, section 9; field names, the statutes' own words and source addresses unchanged. The certificate of completion drops the Project manager as a company signer (Q55). The warranty draft records the 5-year default and the 10-year choice as answered (Q58). The emergency authorization is marked drafted and unused (Q45). The shared-fields file records the approval, the spelling and the signer rule. The review gains section 11. The draft file name `material-and-colour-selection-sheet.md` is unchanged, so no reference breaks; its title is "Material and color selection sheet".
- **The canvas change list.** A new section 11, "Fourth round, 2026-11-17: recommended answers", with the canvas rows. Nothing above it is edited, and no canvas file is touched.
- **The answers record.** The mapping lines were appended below Carson's verbatim block.
- **Not done.** No repository file, canvas file or golden fixture was edited. No account was made, nothing was bought, nobody was contacted. No customer data, supplier cost or secret was added.

##### 12.8 Not changed in this round

No golden fixture value, no value in `constants.md`, no clock, and no stored legal wording of a statute. The task list is still 72 tasks in the same order.

#### Spending budget until testers and revenue (Carson, 2026-11-17)

Carson: "It is not a rule to keep at $0. If there is an option better that costs money and is worth the value comparably. I will do it. Let's cap costs to $1000 but try to stay around $0." (This replaces his earlier "Keep everything as close to 0$ as we can".)

Spending is capped at $1,000 in total until the app has testers and is near revenue, and the aim is to stay near $0. For each cost, the free option and the paid option are compared, and the paid one is recommended only when its value clearly beats the free one. Every spend still needs Carson's own yes and his own account. Costs he already approved stand, and the plan recommends when to start them. Card and bank processing fees come out of customer payments and fall outside the cap. The rework of 2026-11-17 lists each cost with both options, when to start it, and a running total against the cap (the list of points put to Carson on 2026-11-17).

### C. The mapping record: "recommended on everything" (2026-11-17) and the rounds after it

Written 2026-11-17 by the plan's project manager. This file maps one answer onto every open item. It edits no plan, no draft, no canvas file and no repository file. The plan owner, the drafting session and the canvas owner apply it.

#### 1. The answer and how it is read

**Carson's words, 2026-11-17 (verbatim):** "recommended on everything"

**What he was asked just before:** the open questions in the app plan, section 7 (question 19 in both parts, 26(c), 31 to 38, and 40 to 63; question 39 was already answered), and four canvas decisions from the Build A review.

**The reading** (it is the one in the answers record (part A), last block):

1. Where the plan writes a recommended answer, that answer is now Carson's answer.
2. Where a question writes no recommendation, its stated default ("Meanwhile") stands as the answer. Each such row says so.
3. A recommended answer never gives permission to spend money. Questions 41, 42, 44, 62 and 63 stay at $0. Each needs Carson's own separate yes.
4. A recommended answer cannot supply a fact that only Carson knows. Questions 46, 54 and 61 keep their default and stay open.
5. Where the answer is "ask an attorney" or "ask an accountant", the recommendation is recorded, nothing is paid for, and the $0 interim rule runs.

**The dated line** every task below quotes: `2026-11-17, Carson: "recommended on everything"`.

**Count.** 41 rows. 31 are answered. 10 stay open: five cost money, three need a fact, one needs a picture only Carson has, and one canvas row is the same point as question 46.

**Status words used in the tables.**

- **Answered (recommended):** the plan wrote a recommendation and it is now the rule.
- **Answered (default):** the plan wrote no recommendation, so the "Meanwhile" default is now the rule.
- **Still open (money):** needs Carson's separate yes. The $0 rule runs.
- **Still open (fact):** only Carson knows it. The default runs.

"Canvas 11.x" points to a row in section 5 of this file, which is the text for a new section 11 of the canvas change list.

#### 2. The table

##### 2.1 Carried from before (questions 19, 26(c), 31 to 38)

| Question | Answer taken | The rule now, in one line | What it changes | Status |
|---|---|---|---|---|
| **Q19, first part. Data credits on the map** | Recommended, as written: the required credit lines stay exactly as each licence asks, inside the live map area and on a credits page; everywhere else, and in Settings, the design's neutral words stay; Carson's dated line on the allowed-differences list covers it. | The live map is switched on, with each licence's credit line word for word in the map area and on a credits page, and no third-party name anywhere else. | Plan: 1.5, 2.2 (Maps), 6.1, section 8 (G4), section 7. Tasks: A41 no longer waits for Carson and writes the dated line on the allowed-differences list; A3 keeps that list. Drafts: none. Canvas: none (11.18). | Answered (recommended) |
| **Q19, second part. Words** | Recommended, as written: yes to both. | No screen says "simulated", the customer signing page stays hidden and the engine keeps its evidence modes; product-line and store names stay in the signed constants and show as neutral words. | Plan: section 7 only. Tasks: A33 and A43 already build it this way. Drafts: none. Canvas: none. | Answered (recommended) |
| **Q26(c). Paid CI minutes** | Recommended, as written: no. | No minutes are bought; the build stops opening pull requests at 1,500 minutes in a month. | Plan: 3.3, A1c heading. Tasks: A1c. Drafts: none. Canvas: none. | Answered (recommended). It spends nothing. **Changed 2026-11-29 (Carson): yes, a $75 a month Actions budget replaces the minute stop line (CURRENT_STATE.md).** |
| **Q31. The pitch step and the pitch bound** | Recommended, as written: keep them with Carson or an Admin. | Only the Owner or an Admin sets a custom value for LAB-2 or LAB-4; the General contractor, Sales and a Project manager read both; a product's coverage stays fixed per product. | Plan: 1.4a (Pricebook row), 1.4c (part 10, the table, the dated line), 4.1. Tasks: A18 writes the constants header note with this date in place of "until Carson answers otherwise"; A43 tests stay. Drafts: none. Canvas: none, read only as drawn (11.15). | Answered (recommended) |
| **Q32. A Project manager and his own quote** | Default; no recommendation is written: the default of 1.4b, under which he may. | Allen may approve a quote version that he prepared, and the record names him as preparer and approver. | Plan: 1.4b (last bullet), A14 note. Tasks: A14 (test: a Project manager approves his own version), A31a. Drafts: none. Canvas: 11.10. The margin-floor note stays shown only to a person who sees costs; that is the plan's default and was not a numbered question. | Answered (default) |
| **Q33. A typed price on one quote** | Default; no recommendation is written: that stays with Carson or an Admin. | Only the Owner or an Admin types a final price on one quote (PRC-11 unchanged). | Plan: 1.4c (part 4), A14 note. Tasks: A14, A31a. Drafts: none. Canvas: check only (11.10). | Answered (default) |
| **Q34. Jaran and customer messages** | Default; no recommendation is written: hidden, and Carson or an Admin can add it for him. | The General contractor does not read customer message threads or sent documents unless the Owner or an Admin adds that permission. | Plan: section 7 only (1.4a already says it). Tasks: A14, A45 as planned. Drafts: none. Canvas: none. | Answered (default) |
| **Q35. The price of a change order Jaran prepares** | Default; no recommendation is written: that rule. | Jaran enters the scope, the quantities and the costs; the Owner or an Admin sets the price. | Plan: section 7 only. Tasks: A9, A36b as planned. Drafts: `change-order.md`, no change. Canvas: none (11.9 keeps it). | Answered (default) |
| **Q36. "CI can skip untouched files"** | Default; no recommendation is written: both halves, and main still runs every job. | CI may skip a job whose files did not change, and runs the Node 24 check and the stack check on main only. | Plan: section 7, A1c. Tasks: A1c. Drafts: none. Canvas: none. | Answered (default) |
| **Q37. A line in `CLAUDE.md` for the design folder** | Default; no recommendation is written: the line is left out. | No line is added to the layout list of `CLAUDE.md`. An edit to that file needs Carson's own yes, and this answer does not give one. | Plan: A1a (no layout edit; the open-item line is dropped). Tasks: A1a. Drafts: none. Canvas: none. | Answered (default). He can still say yes later |
| **Q38. The name on the Owner's seat** | Default; no recommendation is written: Carson DeYoung. | "Carson DeYoung" stands where the Owner's seat is shown with its holder. | Plan: section 7 only. Tasks: none. Drafts: none. Canvas: none. | Answered (default) |

##### 2.2 New on 2026-11-17 (questions 40 to 63)

| Question | Answer taken | The rule now, in one line | What it changes | Status |
|---|---|---|---|---|
| **Q40. Four choices in the price map** | Default; no recommendation is written: (a) "East store"; (b) the typed sample figures of P-1032 stay as drawn; (c) the West store setting (MAT-4) stays unset; (d) the three lines read "unknown". | The second supplier reads "East store", P-1032 keeps its typed figures, MAT-4 stays unset, and roof vent, coil nails and pipe boot read "unknown", never zero. | Plan: 1.4c (part 11), A43 note. Tasks: A43. Drafts: none. Canvas: none (11.15, 11.16). Carson can still set MAT-4 and type the three prices at any time. | Answered (default) |
| **Q41. Card or bank payments in the app. Costs money** | None taken. | Not built. Check, cash or the customer's own transfer, recorded in the app; the invoice reads "Pay by check to DeYoung Contracting"; no card field. | Nothing changes. MNY-8 stays off. | **Still open (money).** Needs Carson's separate yes, first to have the fees priced |
| **Q42. Texts and emails sent by the app itself. Costs money** | None taken. | Not built. The app opens the person's own email or text app and records the hand-over. | Nothing changes. The app-sent part of `contact-consent-record.md` stays off. | **Still open (money).** Needs Carson's separate yes |
| **Q43. The drafted documents** | Recommended. It is written in plan 1.4e, rule 5, and in the review, section 1, not in the question itself: approve the set as the templates for practice mode, and no real customer signs one until an attorney has looked at the short list. | The 23 drafts are the wording the app prints, in practice mode, with "pending counsel" printed once in the footer. | Plan: 1.4e (rules 1, 2 and 5, and "What your approval would also decide"), 2.2, 6.1, section 7. Tasks: A32 builds the templates from the drafts (most likely split as A32b, which makes 73 tasks); A33, A34, A36b, A37 and A38 print them. Drafts: all 23 files and `shared-fields-and-patterns.md`. Canvas: 11.2, 11.5, 11.6, 11.7; the wording enters the design before A1a pins it. Not switched on: the adjustment invoice, the lien waivers, the lien pack, the subcontract terms, the app-sent part of the contact consent, the commencement notice, and the emergency authorization (Q45). | Answered (recommended). See note 6.1 |
| **Q44. An attorney's review. Costs money** | The review recommends it. The recommendation is recorded and nothing is bought. | Every drafted section prints "pending counsel", the documents stay in practice mode, and no session contacts an attorney. | Nothing changes. | **Still open (money).** Needs Carson's separate yes |
| **Q45. Emergency work and the cancellation notice** | Default; no recommendation is written: Path B in effect. | No emergency authorization is issued; urgent work goes on an ordinary agreement and its cancellation notice is honoured in full. | Plan: 1.4e. Tasks: A32 (the emergency form is not switched on), A33. Drafts: `emergency-work-authorization.md` stays drafted and unused; the emergency wording on the storm notice cover page and in the oral script is not used. Canvas: no control for it (11.7). Path A waits for an attorney's answer (Q44) and for the emergency job type and its price, which are not set. | Answered (default). Path A hangs on Q44 |
| **Q46. The customer on the first job** | None taken. | P-1001 is entered after A55, and its customer papers are a practice run until Carson names an outside customer. | Nothing changes. Canvas keeps P-1001 at the Leads step with the customer "not entered". | **Still open (fact).** Only Carson knows who the customer is |
| **Q47. Change orders signed at the home** | Default; no recommendation is written: decision D1 stands, and with the drafts approved the change order stays a practice copy. | No real change order is made, and no hidden-condition work that adds to the price, until an attorney answers or Carson records a dated decision. | Plan: 1.4e. Tasks: A9 (engine unchanged), A32, A36b. Drafts: `change-order.md` as written. Canvas: 11.5, 11.9. | Answered (default). The answer itself hangs on Q44. See note 6.2 |
| **Q48. The excise tax line** | Default; no recommendation is written: the engine's line stays "pending CPA review", and the drafted sentence prints once the drafts are approved, which Q43 now does. | Under each total the practice copies print: "The total is the full price for the work. Any contractor's excise tax is inside the total and is never added on top." An accepted version's total never changes. | Tasks: A32. Drafts: `roof-replacement-quote.md`, `roofing-agreement.md`, `change-order.md`, `invoice.md`, as written. Canvas: 11.5. The accountant's confirmation costs money (Q62). | Answered (default). Confirmation hangs on Q62 |
| **Q49. A change after the final invoice** | Default; no recommendation is written: refused with the reason. | No adjustment-invoice path is built; decision D2 stands. | Plan: 1.4d, 1.4e. Tasks: A34 as planned. Drafts: the adjustment form in `invoice.md` stays switched off. Canvas: 11.13. | Answered (default) |
| **Q50. Carson's phone and email in the design files** | Default; no recommendation is written: yes. | They stay in the pinned design as the company's printed contact, and he can change them in Settings. | Plan: 6.1. Tasks: A1a (the pin keeps them). Drafts: none. Canvas: none. | Answered (default) |
| **Q51. The model of the first job's house** | Recommended, as written, on both points: a model file that Carson or an Admin attaches to the job, stored like a photo and never committed; and no picture of that model in the pinned design. | The Owner or an Admin attaches a model file to a job; it is stored like a photo; neither the file nor a picture of it goes into git. | Plan: A28 ("no upload control is built until you answer" is lifted), 1.3. Tasks: A28 builds the attach control, its role check and its tests; A1a's pin keeps the drawn sample house. Drafts: none. Canvas: 11.3, 11.14. | Answered (recommended) |
| **Q52. How the lien rule was read** | Default; no recommendation is written: that reading. | 120 calendar days from the later of the last day of work and the last material delivery, counting only up to physical completion; one date on screen, labelled provisional; "unknown" until a real job has the dates. | Plan: 1.4f (its last "question 52" sentence). Tasks: A10 (dated note), A11, A26, A37, A48a as planned. Drafts: `lien-pack-for-counsel.md` keeps its second, earlier office date on the pack only. Canvas: none. Carson still accepts the 120 days once in Settings; this answer does not type it for him. What counts as last work and last material is for an attorney (Q44). | Answered (default) |
| **Q53. The Owner's override of the order hold** | Default; no recommendation is written: the engine's override stays as recorded, and the drafts assume it is not offered while the window is open. | The override stays, CLK-7 is not rewritten, and the screen offers it only after both cancellation windows end, as A33 already tests. | Tasks: A33. Drafts: `roofing-agreement.md` (section 6), the door-to-door notice, the oral script and `execution-record.md` keep their assumption. Canvas: 11.7. | Answered (default) |
| **Q54. The form of the business** | None taken. | Every draft prints "Carson DeYoung, doing business as DeYoung Contracting", marked "pending counsel". | Nothing changes. | **Still open (fact).** Only Carson knows whether it is a sole proprietorship or a company |
| **Q55. Who signs the certificate of completion** | Default; no recommendation is written: the Owner or an Admin only. | Only the Owner or an Admin signs the certificate for the company. | Tasks: A37. Drafts: `certificate-of-completion-and-punch-list.md` drops the Project manager as a company signer; `shared-fields-and-patterns.md` (`company_signer_role`). Canvas: 11.12. | Answered (default) |
| **Q56. Spelling on customer documents** | Recommended, as written: "license" and "color". | Customer documents print "license" and "color"; the statutes' own words and the field names stay as they are. | Tasks: A32 applies it once. Drafts: every draft, by the word list in `shared-fields-and-patterns.md`, section 9; the selection sheet's title becomes "Material and color selection sheet". Canvas: 11.1, 11.5, 11.11, 11.19. | Answered (recommended) |
| **Q57. Smaller proposals inside the drafts** | The question writes no recommendation. Its default was "none is applied". Question 43 says that approval of the drafts decides these, so they follow Q43. | Eight proposals apply on the practice-mode papers, where the drafts already print them; two are recorded and held. | Detail in section 3. Tasks: A32, A33, A34. Drafts: as written. Canvas: 11.5, 11.7, 11.13. | Answered through Q43. See note 6.1 |
| **Q58. The labor warranty default** | Recommended, from the research the plan cites: 5 years as the default, and 10 years as a standard choice for some jobs. | DeYoung Contracting's default labor warranty is 5 years, 10 years is offered as the standard other choice, and both can be changed in Settings. | Plan: stage 2 intro; decisions file 3.5. Tasks: A12a (dated line), A18, A49, and the first set-up in A54, where the value is entered with this dated line as its source. The constants file gains no value and no fixture moves. Drafts: `workmanship-warranty.md`, the quote and the agreement print the term. Canvas: 11.4, 11.10, 11.11, 11.12. | Answered (recommended). See note 6.3 |
| **Q59. Licence, bond and insurance** | Recommended, as written: yes. | A real agreement stays in practice mode until both licence numbers are entered in Settings. | Plan: 1.4e ("A gate that is not wording"). Tasks: A33 (the gate and its test), A49. Drafts: `roofing-agreement.md` practice-mode list. Canvas: 11.7, 11.11. Getting the licences, the bond and the insurance is the business's own step and cost; no session applies for anything. | Answered (recommended) |
| **Q60. The Website tool** | Default; no recommendation is written: it stays as designed. | The Website tool stays in the rail, names no outside website and shows its first-use state on the live app. | Nothing changes. Canvas: none. | Answered (default) |
| **Q61. Allen's sign-in email and phone** | None taken. | Carson types Allen's real email when he invites him; Allen's phone shows the company number. | Nothing changes. The invented sign-in name stays marked as invented. | **Still open (fact).** Only Carson knows them |
| **Q62. The accountant's review. Costs money** | None taken. | Those lines stay "pending CPA review", and no session contacts an accountant. | Nothing changes. | **Still open (money).** Needs Carson's separate yes |
| **Q63. Other things that would cost money** | None taken. | None is planned and none is priced. | Nothing changes. | **Still open (money).** Each item needs Carson's separate yes |

##### 2.3 The canvas decisions from the Build A review

The Build A review wrote no recommendation for these. The canvas owner's file (the canvas decision list) kept each as drawn and listed it for Carson. So the answer taken is the drawn state.

| Decision | Answer taken | The rule now, in one line | What it changes | Status |
|---|---|---|---|---|
| **C1. Jaran records a supplier's invoice, credit and payment on Materials** (canvas decision D23) | The drawn state: he records them. Plan 1.4a already says so. | The fixed lock covers customer money only; supplier invoices, credits and payments on the Costs tab are purchase records that the General contractor enters. | Plan: none. Tasks: A11, A14, A35 as planned. Drafts: none. Canvas: no change (11.16). | Answered (default) |
| **C2. The refund date counted 10 business days from the day the notice arrives** (D29) | The drawn state, with the recommendation recorded: an attorney confirms the count (the attorney's short list, point 2). | The date stays the tenth business day after the notice arrives (CLK-8, provisional) and is labelled provisional; no later date is ever shown. | Plan: none. Tasks: A33. Drafts: `cancellation-acknowledgment-and-refund-notice.md` as written; it also works out an earlier target on a storm job. Canvas: 11.8. | Answered (default). The attorney's confirmation hangs on Q44 |
| **C3. Sales read "Owner only" for installments** (D25) | The drawn state. Plan 1.4a already says payment amounts are Owner only on every job. | In the office app Sales read "Owner only" in place of deposit and installment amounts, and open no money document on a job that is not their own; the customer's own copy shows the whole paper. | Plan: none. Tasks: A15, A32, A34 as planned. Drafts: none. Canvas: no change (11.17). | Answered (default) |
| **C4. The LAB-4 name and the missing LAB-7** (D10, D27) | The canvas owner's decision, kept: LAB-4 is named "First band's upper bound", status unknown; LAB-7 "Steep add-ons" is a rule row with no single value; Jaran reads the rule and types no steep add-on on a job. | LAB-7 shows as a rule row with no "Change…" for anyone, and LAB-4 carries the name the signed constants list gives it. | Plan: 1.4c lists LAB-7 among the lines a custom price may fill; see note 6.4. Tasks: A43. Drafts: none. Canvas: 11.15. | Answered (default) |
| **C5. A picture of the measured model** (D19; "For Carson", point 4) | None taken. | P-1001 shows "No model yet." on the canvas until Carson gives a picture; nobody draws a substitute. | Nothing changes. | **Still open.** Only Carson has the picture |
| **C6. The customer and the step of P-1001** (D18; "For Carson", point 5) | None taken. | Drawn at the Leads step with the customer "not entered". | Nothing changes. | **Still open (fact).** It is the same point as Q46 |

#### 3. Question 57, proposal by proposal

Each applies only on practice-mode papers until the documents leave practice mode. None changes a signed constant or a golden fixture value.

| Proposal | Result | Where |
|---|---|---|
| An unknown storm or insurance answer is treated as yes | Applies. The storm notice then prints, which is the safe side for the customer | `roofing-agreement.md` (section 15), `change-order.md`; A32, A33 |
| A sales talk that was not held in English blocks the English papers from being the paper of record | Applies. Nothing is translated, because a paid translation is in Q63 | `oral-notice-script-and-record.md`, `execution-record.md`; A33 |
| An agreement cannot leave practice mode while its total, extras, payment schedule, valid-until date or warranty term read "not set" | Applies, together with the licence numbers of Q59 | `roofing-agreement.md`; A33 |
| A mailed cancellation with no readable postmark is honoured | Applies | `cancellation-acknowledgment-and-refund-notice.md`; A33 |
| "Workmanship warranty" is the one customer word | Applies on customer documents. The setting keeps its recorded name | The quote, the agreement, `workmanship-warranty.md`; A32 |
| Paper copies are always free | Applies | `electronic-records-consent.md`; A32 |
| A "stop" is honoured the same day; calls and texts go out only between 8 a.m. and 9 p.m. | Applies to the hand-over controls. The app still sends nothing by itself | `contact-consent-record.md` (parts 1 and 2); A45 |
| Reminders at 7, 21 and 45 days, three at most | Applies. A reminder stays a draft for the Owner or an Admin to review | `payment-reminder-drafts.md`; A34 |
| A job file is kept ten years | Recorded as the suggested number only. The recorded rule gives the retention numbers to counsel and the accountant, and nothing is deleted on a timer | `docs/spec/backup-restore.md` is not changed; hangs on Q44 and Q62 |
| A crew's warranty to the company runs at least as long as the customer's | Recorded and not switched on. The sentence sits in the subcontract terms, which stay a proposal for the attorney | `crew-work-order-and-subcontract-terms.md`, part 2 |

Two more rule changes come with the approval of the drafts (plan 1.4e) and take the same dated line: two notice forms take the place of the engine's one, and the South Dakota door-to-door statute is cited beside the federal rule. A32 writes these lines before it builds either.

#### 4. Still open after this answer

| Item | Why it stays open | What runs meanwhile, at $0 |
|---|---|---|
| Q41. Card or bank payments | Costs money: a fee on each payment | Check, cash or the customer's own transfer, recorded in the app |
| Q42. Messages sent by the app | Costs money: a fee for sending | The person's own email or text app; the hand-over is recorded |
| Q44. An attorney's review | Costs money. The review recommends it before a real customer signs | "Pending counsel" printed; practice mode; no session contacts an attorney |
| Q62. The accountant's review | Costs money | "Pending CPA review"; no session contacts an accountant |
| Q63. The other paid items | Each costs money | None is planned |
| Q46 and C6. The first job's customer and its step | A fact only Carson knows | P-1001 is a practice run; the canvas shows "not entered" |
| Q54. The form of the business | A fact only Carson knows | "Carson DeYoung, doing business as DeYoung Contracting", pending counsel |
| Q61. Allen's real email and phone | A fact only Carson knows | Carson types the email at the invite; the phone shows the company number |
| C5. A picture of the measured model | Only Carson has it | "No model yet." on P-1001 |

Points inside answered rows that wait for an attorney or an accountant, and so for Q44 or Q62: Path A for emergency work (Q45); whether a change order carries its own right to cancel (Q47); the excise sentence (Q48); what counts as last work and last material (Q52); the refund count (C2); the retention numbers (Q57).

The plan says the clean-up task (A51) and go-live cannot start while the open-items list has a line. So the nine items above reach Carson again before A51. A plain "no" closes a money item.

#### 5. Canvas rows for a new section 11 of the canvas change list

Stage order is the canvas owner's: the Shell delta, then Build B with B28 and B29 beside it, then I1. A row marked "no change" records that a drawn state is now Carson's rule. Sentences in quotes are suggestions; the canvas owner words them. No row draws anything that costs money, and no row puts a real supplier price or a real model picture into the pinned copy.

| Row | Package | File | Change |
|---|---|---|---|
| 11.1 | F3 (Shell delta follow-up) | `_Shell.dc.html`, K16 paper sheet | Printed words on customer documents use "license" and "color". The identity lines read "City contractor license" and "State excise license". Variable names do not change. A statute form keeps its own words. (Q56) |
| 11.2 | F3 (Shell delta follow-up) | `_Shell.dc.html`, K16 paper sheet | The footer follows the drafts: display name, document label and number, fingerprint, rules pack, page of pages, and one line, "Lines marked pending counsel have not been reviewed by a lawyer yet." The mark never prints inside a statute form. (Q43) |
| 11.3 | F3 (Shell delta follow-up) | `_Shell.dc.html`, P-34 and the house card | The first-use state gains one control for the Owner, and an Admin has the same right: "Attach a model file". No other role sees it. The with-a-model state and its label do not change. (Q51) |
| 11.4 | F1 (Shell delta follow-up) | `_Shell.dc.html`, registry | Labor warranty years: the company value is 5 years and the standard other choice is 10 years. The unset state stays drawn as the first-use state. (Q58) |
| 11.5 | B28g | `Document.dc.html` | Delta 10.3, row B16, item 3 applies now. The bodies take the drafted sentences for the kinds the viewer already draws. The design's own cancellation sentence goes. Under each total: "The total is the full price for the work. Any contractor's excise tax is inside the total and is never added on top." The quote, the agreement and the warranty print "Workmanship warranty: (term)". "Colour and squares" becomes "Color and squares". A change order prints "Practice copy. This is not a change order and binds no one." while counsel's answer is unknown. Not drawn: the adjustment invoice, the lien waivers, the lien pack, the subcontract terms, the commencement notice, the emergency authorization and the app-sent part of the contact consent. (Q43, Q45, Q47, Q48, Q49, Q56, Q57) |
| 11.6 | B17, B19b | `Customer-Link`, `Field-Sales` | Copy `PAGE:DOCS` from `Document.dc.html` after row 11.5 lands. No card field and no pay button. (Q43, Q41) |
| 11.7 | B11b | `Project-Agreement` | Delta 10.3, row B11b, item 3 applies now: two notice forms, the door-to-door notice on every agreement and the storm-damage notice when the storm or insurance answer is yes or unknown. The two questions, storm damage and insurance, each take yes, no or unknown, with one line that unknown is treated as yes for the storm notice. A list of reasons the agreement is still a practice copy: total, extras, payment schedule, valid-until date or warranty term "not set", or a license number "Not set". The hold override is offered only after both cancellation windows end. No control for an emergency authorization. (Q43, Q45, Q53, Q57, Q59) |
| 11.8 | B11b | `Project-Agreement` | The refund date after a cancellation stays the tenth business day after the day the notice arrives, with a mark "Provisional: counsel to confirm". On a storm or insurance job a second line shows the storm target, ten days after the cancellation took effect, and the earlier of the two dates is the one to act on. (C2; follows the approved cancellation acknowledgment) |
| 11.9 | B14b | `Project-Production` | A change order: while counsel's answer is unknown, the sheet shows both conditions as "unknown, set by counsel" and says why the form is a practice copy. The two send buttons of delta 10.3 show only on a change order that is not a practice copy. Jaran still enters the scope, the quantities and the costs, and the Owner sets the price, as drawn. (Q47, Q35) |
| 11.10 | B04b | `Survey2-Quote` | The warranty line on a version reads the company default, 5 years, and offers 10 years as the standard other choice. Allen may approve a version he prepared, and the record names him as preparer and approver. The typed final price control shows for the Owner only, and an Admin has the same right. (Q58, Q32, Q33) |
| 11.11 | B27b | `Settings` | The labor warranty row reads "5 years" with "Change…", and its helper names 10 years as the standard other choice; the unset row stays as the first-use state. Company pane: one line under the two license lines, "Real agreements stay practice copies until both numbers are entered." On office screens the spelling "license" is the canvas owner's choice; it is recommended, so that screens and papers use one spelling. (Q58, Q59, Q56) |
| 11.12 | B28f | `Project-Closeout.dc.html` | The company's signature on the certificate of completion is offered to the Owner only, and an Admin has the same right; Allen and Jaran have no such control. "Warranty: labor years not set" shows only while the years are unset. (Q55, Q58) |
| 11.13 | B12b | `Project-Payments` | No control for an adjustment invoice: a change after the final invoice shows the refusal with its reason. Where reminder timing is drawn, it is a draft at 7, 21 and 45 days, three at most, for the Owner's review. (Q49, Q57) |
| 11.14 | B03b | `Survey2-Project` | The house card and the 3D model card use the control of row 11.3. P-1001 keeps the first-use state until Carson gives a picture of the model. (Q51, C5) |
| 11.15 | B29b, and the Shell delta registry | `Pricebook.dc.html`, `_Shell.dc.html` | No new change; canvas decisions D10 and D27 are now Carson's rule. LAB-4 is named "First band's upper bound", status unknown. LAB-7 "Steep add-ons" is a rule row with no "Change…" for anyone. The pitch step and the pitch bound are read only for Jaran, Sales and Allen, with "Change…" for the Owner only. "East store" stays. (C4, Q31, Q40) |
| 11.16 | B29a | `Project-Materials.dc.html` | No change. Jaran records a supplier's invoice, credit and payment on the Costs tab. The typed figures of P-1032 stay as drawn, and the three unknown lines stay unknown. (C1, Q40) |
| 11.17 | B28g, B12b | `Document.dc.html`, `Project-Payments` | No change. Sales read "Owner only" for deposit and installment amounts in the office viewer and open no money document on a job that is not their own. The customer's own copy shows the whole paper. (C3) |
| 11.18 | B20b | `Maps` | No design change. The credit lines in the live map area and the credits page are allowed differences by Carson's dated line. The drawn map and the neutral words in Settings stay. (Q19) |
| 11.19 | I1 | every artboard, `canvas.json` | The sweep's search list gains: "licence" and "colour" on a customer document; "Labor warranty" on a customer document; a card field or a pay button; a control for an emergency authorization or an adjustment invoice. It must find none. In delta 10.5 the rows for questions 31, 40, 43, 50, 51, 55, 56 and 60 close, and the rows for questions 41, 42 and 61 stay open. |

#### 6. Notes

##### 6.1 Two readings that go furthest: questions 43 and 57

- **Question 43** writes no "Recommended:" line of its own. The recommendation is in plan 1.4e, rule 5, and in the review, section 1: approve the set as the templates for practice mode. Carson also wrote on 2026-11-17, about these documents: "I will approve whatever you find and make because I know nothing about documents with roofing and legal stuff." The plan read that as a promise to approve. This answer is the approval.
- **Question 57** writes no recommendation, and its default was "none is applied". But question 43 says, "Your approval also decides the rule changes listed in 1.4e", and that list holds every proposal in question 57. Leaving them out would also make the approved papers print sentences the app does not keep. So this file reads them as decided with question 43, on practice-mode papers only, with two held back (section 3).
- All of these proposals are on the careful side for the customer, none costs money, and none reaches a real customer while the documents are practice copies. If Carson wants any of them changed, he names it and that line is taken out before A32 builds it.

##### 6.2 What still stands between the app and a real signed agreement

By the answers above, three things:

1. Both licence numbers entered in Settings (Q59). Getting the licences is Carson's own step and cost.
2. Every "not set" line on the agreement filled: the total, the extras, the payment schedule, the valid-until date and the warranty term (Q57).
3. An attorney's look at the short list (Q43, as recommended), or Carson's own dated line that changes that rule. The attorney costs money (Q44) and nobody is contacted without his yes.

A real change order, and hidden-condition work that adds to the price, also wait for an attorney's answer or Carson's dated decision (Q47). The first real job cannot have a real change order until then.

##### 6.3 The warranty years

Question 58 asked, "Do you accept 5 years for DeYoung Contracting, and do you want 10 offered?" The research recommends both, so both are taken. The number is the length of Carson's own promise to a customer. It is therefore entered as a company value in Settings at the first set-up, where he sees it and can change it, and it is not written into the signed constants file. A warranty record keeps the years it was written with. The printed warranty wording still reads "pending counsel".

##### 6.4 One wording point for the plan owner

Plan 1.4c, in its table and in its dated line, lists LAB-7 among the labor lines "a custom price may also fill". The canvas owner drew LAB-7 as a rule row with no single value, so it has no "Change…". Both can hold: the Pricebook row takes no custom price, and a steep add-on stays a dollar entry on a job's section, typed where the design already draws it. Jaran does not type one. The plan's sentence should say so when section 7 is brought up to date.

##### 6.5 Dated lines, and the task that writes each

Every line quotes the words in section 1 and names no model.

| Task | Line for |
|---|---|
| A1a | This mapping in the decision register and one entry in `CHANGELOG.md`; Q37 (no layout line); Q50 |
| A1c | Q26(c) and Q36 |
| A10 | Q52 |
| A12a | Q58 |
| A14 | Q32, Q33, Q34, Q35, C1, C3 |
| A18 | Q31 (the constants header note, with this date) |
| A28 | Q51 |
| A32 | Q43 and its rule changes, Q45, Q47, Q48, Q55, Q56, Q57 |
| A33 | Q53, Q59, C2 |
| A41 | Q19, on the allowed-differences list |
| A43 | Q40, C4 |

##### 6.6 What this file did not do

- It spent nothing, made no account and contacted nobody.
- It added no customer data, no supplier cost and no secret.
- It changed no golden fixture value, no signed constant and no stored legal wording.
- It did not edit the plan, the answers record, the drafts, the canvas change list, any canvas file or the repository. Each of those is brought up to date by its owner, from this file.

#### 7. Research answers, 2026-11-17 (fifth round)

Appended 2026-11-17 by the canvas foreman. Sections 1 to 6 are not edited.

**Carson's words, 2026-11-17:** "Let's just keep recommend on everything." He also asked that the open questions be answered from how roofing CRMs and a storm-map service work.

**The reading.** Every row answered in section 2 stays answered as written. The canvas questions that were still with Carson are answered below. Carson's own rules come before product practice, and the law comes before both. Rule 3 of section 1 still holds: no row gives permission to spend money. Rule 4 still holds: no row supplies a fact only Carson knows.

The rows are the same as D31 to D40 in the canvas decision list, part 7. Sources and links are in the research notes of 2026-11-17, kept with the planning session. No product is named here.

##### 7.1 The rows

| Row | Was | Answer taken | The rule now, in one line | What it changes | Status |
|---|---|---|---|---|---|
| **R1 (D31). Jaran records a supplier's invoice, credit and payment** | C1; canvas D23 | The drawn state, now also backed by common roofing CRM practice: supplier money and customer money are separate records behind separate rights. | The General contractor records a supplier's invoice, credit and payment on Materials; customer money stays with the Owner or an Admin. | Nothing. Canvas 11.16 holds. Tasks A11, A14, A35 as planned. | Answered (research confirms C1) |
| **R2 (D32). Sales and the deposit and installment amounts** | C3; canvas D25 | The drawn state. The research found no public page that shows a rep reading a payment schedule, so it gives no ground to change Carson's rule. | In the office app Sales read "Owner only" for deposit and installment amounts, on own jobs too; the customer's own copy shows the whole paper. | Nothing. Canvas 11.17 holds. Tasks A15, A32, A34 as planned. | Answered (C3 stands). Carson can change it with one word |
| **R3 (D33). The Project manager and the deposit and installment amounts** | Stage review question 8; canvas D17 | The drawn state: the same as Sales, on every job. | Allen sees a job's customer amounts on every job and reads "Owner only" for deposit and installment amounts; he sees no payment amount, cost, margin or company total. | Nothing. Task A14 as planned (question E11). | Answered (default) |
| **R4 (D34). Jaran and a steep add-on on a job** | C4; canvas D27 | The drawn state, backed by common roofing CRM practice: a field seat does not price. | Jaran reads the LAB-7 rule and types no steep add-on; the Owner or an Admin types it on the quote. | Nothing. Canvas 11.15 holds. Note 6.4 still stands for the plan owner. | Answered (research confirms C4) |
| **R5 (D35). The refund count** | C2; canvas D29 | The drawn count, with one correction from the rule text and the signed constants list: Saturday counts. | The refund is due on the tenth business day after the day the notice arrives; a business day is every day except a Sunday and a day in the holiday table (the CLK-4 calendar); the date stays marked provisional. | Canvas: the Agreement page's count, the shared "if cancelled today" date (Fri Nov 27 in place of Mon Nov 30), the rules sentence and the clock sheet. Repository: nothing; CLK-8 already says Saturday counts. Task A33 as planned. No fixture value and no signed constant moves. | Answered (recommended). The attorney's confirmation hangs on Q44 |
| **R6 (D36). The footer line on customer documents** | Stage review question 7; Q43; canvas 11.2 | Print it now. Q43 already approved the drafts with "pending counsel" printed once in the footer, and the drafted wording has landed. | "Lines marked pending counsel have not been reviewed by a lawyer yet." prints once in the footer of each drafted customer document that carries a mark, never inside a statute form, and on no screen. | Canvas: the paper footer, the marks after headings, and one scoped allowance in the word check. Tasks A32 as planned. | Answered (follows Q43). The line goes when an attorney has reviewed the wording (Q44) or Carson records a dated change |
| **R7 (D37). "New lead" on Maps for the General contractor** | Stage review, Open 4 | Not shown. It was already the rule; the file lagged. | Jaran reads Maps and starts no lead, sets no Do not knock and watches no address there. | Canvas: `Maps.dc.html` only. | Answered (default) |
| **R8 (D38). "New lead" on the sales phone** | Canvas D30 | Stays at the top right. | No change. | Nothing. | Answered (default) |
| **R9 (D39). The Pipeline board** | Canvas D30 | Stays: every job on the board, and the chips filter the list only. | No change; amounts follow the money rule. | Nothing. | Answered (default) |
| **R10 (D40). The other map and canvass rows** | The map side of the canvas | All stay as drawn. Paid storm maps, address reports and contact lists are common storm-map practice and are not taken. | Our own storm layer keeps its plain labels; no owner or contact data is requested; nothing paid is drawn. | Nothing. | Answered (default). Paid data stays under Q63 |

##### 7.2 Still open after this round

Unchanged from section 4. Nothing in this round closes a money row or a fact row.

| Item | Why it stays open |
|---|---|
| Q41. Card or bank payments | Costs money |
| Q42. Messages sent by the app | Costs money |
| Q44. An attorney's review | Costs money. R5's confirmation and the end of R6's footer line wait on it |
| Q62. The accountant's review | Costs money |
| Q63. The other paid items, paid storm data among them | Each costs money |
| Q46 and C6. The first job's customer and its step | A fact only Carson knows |
| Q54. The form of the business | A fact only Carson knows |
| Q61. Allen's real email and phone | A fact only Carson knows |
| C5. A picture of the measured model | Only Carson has it |

##### 7.3 Notes

- **R2 and R3 were looked at twice.** A first draft had Sales and the Project manager read the amounts. The check found that this would change a rule Carson has already given and that the public pages do not show it as practice. So the drawn state stands. If Carson wants a rep to read the deposit line on a paper the rep prepared, he says so and one dated line changes it.
- **R5 changes a date on the canvas and nothing in the repository.** The signed constants list already reads "Saturday counts" for CLK-8. The canvas had counted Monday to Friday.
- **Dated lines.** A33 quotes this round for R5. A32 quotes it for R6. A14 quotes it for R1 to R4. Every line names no product.
- This section spent nothing, made no account, contacted nobody, and edited no plan, draft, canvas or repository file.


#### Carson's answer, 2026-11-17

| **C3, D32, D33. Payment schedule amounts** | Carson: "yes to both, they can see the amounts". | Sales see the deposit and installment amounts on their own jobs; the Project manager sees them on every job. The ledger, receipts, invoices, outstanding amount and recording a payment stay Owner and Admin. | Replaces C3, D25, D32 and D33 (canvas rows CY1 and CY2). | **Answered by Carson** |
| **Q41. Card or bank payments in the app** | Carson, 2026-11-17: "for payments I think I plan on using plaid in the future because it's the easiest for iOS android and desktop". | Future direction: pay by bank through that provider. Nothing is built now; payments stay recorded by hand. | Nothing changes now. | **Still open (money).** Needs Carson's yes and his own account. |
| **Q41. Which payment service** | Carson, 2026-11-17: "We need a service that can do banks, cards, checks, and cash". Read as a yes to having the fees priced; it is not a yes to spending. | Priced from public pages, 2026-11-17. Recommended: Square (free plan), fallback Stripe. Fees tie: $15.00 by bank or $245.54 by card on a $1,000 + $3,718 + $3,718 job, $0 a month. Square has the Plaid bank login built in, tap to pay on both phone types in its own app, and records checks and cash at no fee. Rooftec stays the one ledger. Plaid alone takes no card, check or cash. Detail: the payment research of 2026-11-17. | Nothing changes now. MNY-8 stays off; no card field, no pay button. Plan: a dated note under Q41 in section 7. Tasks, drafts, canvas: none. | **Still open (money).** Needs Carson's yes and his own account. Also his: whether he sells at the door, and who may take a payment at the home. |
| **Q41. Card or bank payments in the app** | Carson, 2026-11-17: "Let's go with Square then". | The chosen payment service (fallback: the second-ranked service). $0 a month; fees come out of customer payments. Checks and cash recorded in the app; no card fee, bank offered first. | Built at the payments task; Carson opens the account then. | **Answered by Carson.** Open: door-to-door selling; who may take a payment at the home. |

#### 8. Rework from roofing CRM and storm-map practice, 2026-11-17

Appended 2026-11-17 by the canvas foreman. Sections 1 to 7 and the "Carson's answer" tables above are not edited. Where a row here differs from an earlier row, this row is later and holds.

**Carson's words, 2026-11-17:** "I also give you permission to rework past questions and answers based off of the competitor research. And do recommend based off of them too." And: "It's better to build something higher quality the first time than make many changes later."

**The reading.** An earlier answer that was a default or a recommendation may be changed here when the research supports it. A rule in Carson's own words, a money question, a fact only he knows and anything the law decides are not changed: they are put to him in the list of points put to Carson on 2026-11-17 and stay in force as written. Rule 3 of section 1 still holds: no row gives permission to spend money. Rule 4 still holds: no row supplies a fact only Carson knows. Every row passed a second reader's check of its sources or was corrected to what that check found; W13, W14 and W20 were checked by the foreman only.

The rows are the same as D41 to D60 in the canvas decision list, part 8. Sources, links and the full table of all 178 earlier answers are in the rework research of 2026-11-17, kept with the planning session. No product is named here.

##### 8.1 The rows applied

| Row | Was | Answer taken | The rule now, in one line | What it changes | Status |
|---|---|---|---|---|---|
| **W1 (D41). Claim facts on an insurance-funded job** | Canvas default: one read-only funding line, no claim details (Q22) | The signed minimum: insurer, claim number, deductible, who pays. | On an insurance-funded job the Owner, an Admin, the Project manager and (on own jobs) Sales type the four facts; the General contractor sees only the word "insurance". | Canvas B12b, B03b. Tasks A34, A32, A28. Date of loss, adjuster and attached papers are not included: they are put to Carson. | Applied (a default; the signed asphalt rule already requires the four fields) |
| **W2 (D42). Search and lists** | Not written | A search, a list filter, the board, the map and a list export match only what the viewer may read. | One server check serves search, filters, board, map and CSV. | Tests in A20b, A27a, A27b, A41, A45, A47. No canvas. | Applied (tests) |
| **W3 (D43). Figures per viewer** | Not written | Every card, count, report and export is worked out for the person looking, at read time. | No figure is stored once and shown to several roles; anything kept for speed is keyed by role and the totals switch. | Tests in A16a, A25a, A25b, A26, A48a, A48b. No canvas. | Applied (tests) |
| **W4 (D44). Notices and mentions** | Not written | A notice never carries words from a record the reader may not open. | Mentioning someone who cannot open the job makes no notice. | Tests in A20a, A21, A44a. One check line for canvas B28c and I1. | Applied (tests) |
| **W5 (D45). Merges** | Undo exists; rules not written | A merge never changes an accepted, signed or sent document; old numbers still open; undo restores exactly. | A merge that would leave two open jobs of one kind on a property is refused with the reason. | Tests in A45, A47. No canvas. | Applied (tests) |
| **W6 (D46). When a person's access ends** | Access ends at once | Their open jobs, tasks and waiting approvals are first handed to someone allowed to see them. | No job is left with nobody; past records keep the old name. | Canvas B29c. Tasks A46, A24. | Applied (a default) |
| **W7 (D47). "Log a contact"** | "Log a call" | One sheet for a call, text, email or visit in person, with a line of what was said. | A customer's reply that arrived on a phone can be typed or pasted into the job file; nothing is read from a phone or mailbox. | Canvas: shared blocks P-09 and P-17, in the one shell touch after Build B. Tasks A20c, A29, A45, A23. | Applied (a default) |
| **W8 (D48). Count reports** | Reports had no closing, lost-reason, age or door tables | Four count tables: accepted of approved per person and per source; retired by reason; unpaid invoices by age; door counts per person. | Counts and percents only; no dollars by a person's name, no ranking, no location; receivables age is Owner and Admin only and its totals follow the switch. | Canvas B29e, B29d. Tasks A48a, A48b, A42. | Applied (a default; Carson's "no prices on productivity" kept) |
| **W9 (D49). Double-booking warning** | None | A warning, never a block, when one crew has two confirmed installs on overlapping days. | The person may go on. | Canvas: shared block P-76, in the shell touch. Tasks A22, A36a. | Applied (a default) |
| **W10 (D50). Who sent a lead, and which storm day** | Source only | Two optional links on a lead: the job or customer that sent it, and the storm day it was started from. | Reports count per link; storm data still never prints on a customer document; no new personal data. | Canvas B20b and shared block P-15. Tasks A19, A29, A41, A42, A48a. | Applied (a default) |
| **W11 (D51). Test lines** | Not written as tests | Approval lock and return reason; a new valid-until date is a new version; reminders stop on payment; the refusal after the final invoice names the repeat job; search finds a phone number however typed; steps for a callback job. | No rule changes. Extending a quote's date is one more approval, as Carson's rule already implies. | Tasks A31a, A31b, A34, A20b, A17, A12a. No canvas. | Applied (tests) |
| **W12 (D52). A deleted job after day 90** | Q16: restorable for 90 days; day 91 not written | Nothing is erased by a timer. After 90 days the job leaves the Deleted tab and stays stored, exported and backed up. | Deleting for good stays the Owner's or an Admin's guarded, logged action, blocked once approved or used; a restore brings back everything tied to the job. | Task A47. No canvas. Whether a restore is still offered after day 90 is put to Carson. | Applied in part (the written state); the rest waits for Carson |
| **W13 (D53). Notice on a shared price change** | None | The Owner and an Admin get a notice: who, which line, before, after. | Nobody's right to change a price changes. | Tasks A20a, A43. No canvas. | Applied (our own safeguard; foreman's check only) |
| **W14 (D54). A note on "Submit for approval"** | None | An optional line to the approver. | Sales may ask for a price there; only the Owner or an Admin types one. | Canvas B04b. Task A31a. | Applied (a default; foreman's check only) |
| **W15 (D55). Storm days at a building** | One storm day at a time, no count | The drawer adds a count of storm days at the building inside the chosen range. | The map still shows one storm day; the count is of days, never of damage. | Canvas B20b. Task A41. | Applied (a default) |
| **W16 (D56). Every lead has a named person** | Not written who a new lead belongs to | The maker of a pin or door lead; otherwise the Settings value "Default person for new leads", which starts as the Owner. | No lead is ever blank; who may create a lead does not change. | Canvas B27b, B29d. Tasks A19, A29, A42, A49. | Applied (a default) |
| **W17 (D57). Pin distance** | Two caution sentences only | The pin step shows the distance to the nearest building outline, or "unknown". | No warning yet: the warning distance is a new setting and waits for Carson's dated line. | Canvas B20b, B29d, shared block P-15. Tasks A41, A42, A29. | Applied in part; the warning distance waits for Carson |
| **W18 (D58). Storm alert for past customers** | Ring and bell; nobody named; fixed distance | The bell goes to the Owner and an Admin (the Project manager if he holds Maps); the distance and a smallest hail size become Settings lines. | The smallest size stays unset, meaning no size filter, until WX-1 is set. No homeowner is messaged. | Canvas B27b. Tasks A41, A20a, A49 or A50. | Applied (a default) |
| **W19 (D59). Door results** | Six results (R10, canvas D40) | A seventh, "Come back", with an optional date; results held as a list with behaviours so more can be added later. | The licence gate applies to it; Do not knock is locked. | Canvas B29d; the canvass phone artboard is reopened once at I1. Task A42, with the spec edit and a dated CHANGELOG line. | Applied (the six were an accepted proposal). Replaces the "six door outcomes" line of R10 |
| **W20 (D60). Why a Do not knock was set** | No reason recorded | "Sign posted" or "Asked not to return". | Clearing stays with the Owner or an Admin, recorded. | Canvas B29d. Task A42. | Applied (our own detail; foreman's check only) |

##### 8.2 Looked at and closed without a change

| Item | Result |
|---|---|
| Q41, online payments | Already answered by Carson on 2026-11-17 (the tables above). The research row that asked again was out of date. One caution kept for the payments task: confirm the pay-page card rate on the account's own pricing screen. |
| A hidden "customer can see" switch on each photo | Dropped: a stored photo is never overwritten, and a switch added later needs no back-fill. Later list. |
| 159 of the 178 earlier answers | Unchanged. Every law row, guardrail row and rule in Carson's own words stands. |

##### 8.3 Put to Carson; nothing applied, each stays as recorded

| Item | Kind | Stays meanwhile |
|---|---|---|
| A Sales change to a shared customer rate waits for the Owner or an Admin | His own rule (E13) | Each role changes the prices it can see, at once; W13's notice runs |
| A Sales reply to their own customer goes without waiting | A default he was not asked about | The reply draft waits for the Owner |
| Emails sent by the app (Q42) | Money | The person's own mail app |
| More claim details than the four in W1 | Signed scope rule | Four fields only |
| The General contractor proposes a work day | The lien date's input; law | Only the Owner adds or corrects a work day |
| Restore after day 90 | Lengthens his "Yes." (Q16) | W12 as written |
| Phone alerts through the browser; a calendar link | A new way out of the app | No alert outside the app |
| Hail size steps and a wind line (WX-1) | His unset line | Unset |
| The pin warning distance | A new constants line | No warning |
| Door results with no signal; the sales phone reading today's jobs with no signal | Signed rule (offline is crew-only) | A connection is needed |
| A plain "Add file" on a job, outside reports included | The legal-review gate on outside reports is his | No file import |
| "Good for 30 days" filled in at Approve (CLK-10) | His unset line and his own words | Typed each time |
| An attorney's review (Q44); the accountant (Q62) | Money | Practice mode; "pending counsel"; "pending CPA review" |
| When the approved server starts | Money already approved | Not started |

##### 8.4 Still open after this round

| Item | Why it stays open |
|---|---|
| Q42, Q44, Q62, Q63 | Each costs money and needs Carson's own yes. Priced and compared in the For Carson file, with the running total against the $1,000 cap |
| Q41 | Answered. Still his: opening the account when the payments task starts |
| Q46 and C6, Q54, Q61, C5 | Facts only Carson knows |
| New facts asked by the research | Whether Sales earn commission and on what; whether a list of past customers exists; whether any crew needs work orders in another language; roughly what share of jobs is insurance-funded; whether a re-roof in Sioux Falls needs a permit |
| For the attorney's list (not bought) | Whether South Dakota limits a deposit on a home sale; whether an electronic copy meets "in duplicate" for the cancellation form; a customer acknowledgment line on the completion certificate that is not a waiver; who may record a work day that moves the lien date; emergency repairs already done when a customer cancels |

##### 8.5 Notes

- **Dated lines.** A42 quotes this round for W19 (the spec edit to the door results). A34 quotes it for W1. A47 quotes it for W12. Any new setting (W16, W18) gets its constants line in the task that builds it, and an unset line stays unset.
- **Budget.** Carson's eleventh-round message replaced the earlier $0 reading: spending is capped at $1,000 until testers and near revenue, with the aim of staying near $0. The cap is a ceiling for recommendations, never a permission to buy. Card and bank fees come out of customer payments and sit outside it.
- This section spent nothing, made no account, contacted nobody and edited no draft, canvas or repository file.

#### 9. Carson's answers of 2026-11-17: recommended on all (fourteenth round)

Appended 2026-11-17 by the canvas foreman. Sections 1 to 8 are not edited. Where a row here differs from an earlier row, this row is later and holds.

**Carson's words, 2026-11-17:** "Recommended on all". He was answering the 15 items of the list of points put to Carson on 2026-11-17, section 1, each shown with its recommended answer; the two money items were labelled "each needs your yes" and recommended yes.

**The reading.** It is the numbered reading at the end of the answers record (part A) ("Fourteenth round"): 14 points, each taking the recommendation shown to him. This time the two money items are answered too, because each was put to him with its price and asked for his own yes. They are approved for their stated time only: nothing is bought, no account is made and nobody is contacted by this file, and Carson does the hiring and the set-up himself. Rule 4 of section 1 still holds: no row supplies a fact only Carson knows. The owner rules and the money rule are unchanged. Where the answer names a role, only that role changes.

The rows are the same as D61 to D74 in the canvas decision list, part 9. No product is named here.

##### 9.1 The rows, answered

| Row | Was | Answer taken | The rule now, in one line | What it changes | Status |
|---|---|---|---|---|---|
| **W21 (D61). A lawyer's review of the contract papers (Q44)** | Open: money, his own yes needed | Yes, right before the first real customer signs. A quote first; if it is over about $720 he chooses then: raise the cap for that item, narrow the review to the must-haves, or wait. | Practice mode and "pending counsel" stay until the review; a mark comes off only on a paper the lawyer clears. | No screen. No task builds anything. The short list and its six added points stay with the legal drafts. | Answered, approved for its stated time. Nothing bought; nobody contacted; Carson asks for the quote and hires |
| **W22 (D62). Emails sent by the app (Q42)** | Open: money. "Send by email" opened the person's own mail program | Yes, from go-live, with a $5 ceiling, through the cloud account he already has. His own mail program stays as the fallback. Texts stay on each person's own phone. | "Send by email" sends the document's link from the app and records "Sent", "Delivered" or "Not delivered"; "Use my own mail program instead" does the old hand-over. | Canvas: B28g reopens; B28c, B08, B03b, B04b, B11b, B12b, B14b, B28f, B19b, B28b, B29d, B27b; the send sheet P-31 in the shell touch. Tasks A32, A34, A31a, A33, A36b, A37, A45, A52, A54. | Answered, approved for its stated time. No account made; Carson adds the three domain records and asks for sending access. The sending address is not chosen |
| **W23 (D63). A Sales change to a shared customer rate** | Each role changed the prices it can see, at once (E13) | It waits for the Owner's or an Admin's OK. The General contractor's supplier and labor changes stay immediate. | A Sales change to a customer base rate is saved as proposed and is used only after the Owner or an Admin accepts it. | Canvas B29b, B01b. Tasks A43, A14, A26, A20a. | Answered. The Project manager is not named and keeps the drawn state |
| **W24 (D64). A Sales reply on an own job** | The reply draft waited for the Owner | It goes out without waiting. Quotes and contracts still need approval first, and "No price in a first reply." stays. | On their own job a Sales person's reply is handed over at once after the usual checks; on any other job the draft still waits. | Canvas B28c, B08. Tasks A45, A14. | Answered. The Project manager is not named and keeps the drawn state |
| **W25 (D65). Who records a work day** | Only the Owner added or corrected a work day | The General contractor may propose a work day; it counts only once the Owner accepts it. | A proposed day never moves the lien date; an accepted day does. | Canvas B14b, B12b; a check in B28f, B03b, B01b. Tasks A36a, A34, A10, A26, A37. | Answered. Who may record a work day stays on the lawyer's list |
| **W26 (D66). A deleted job after 90 days (Q16, W12)** | It left the Deleted tab at day 90; restore after that was not decided | The Owner or an Admin can still restore it, through a filter. | "Deleted more than 90 days ago" lists older deleted jobs with Restore, for the Owner and an Admin only. | Canvas B29d (Index). Task A47. | Answered |
| **W27 (D67). "Good for 30 days" (Q4, CLK-10)** | CLK-10 unset; the valid-until date typed each time | 30 days is the starting value at quote approval, and it can be changed each time. | The Approve sheet starts the valid-until date at the approval day plus 30 days; the approver can change it; a version still needs a date. | Setting CLK-10 = 30 days. Canvas B04b, B11b, B14b, B27b, B19b; the registry and the Approve sheets in the shell touch. Tasks A18, A31a, A31b, A36b, A49. | Answered. CLK-11 stays unset |
| **W28 (D68). Door results with no signal** | A door result needed a connection (R10, D40) | Door results save on the phone and send later. | The phone holds a result as "On this phone", sends it when back online, shows how old its Do-not-knock list is, and the licence is checked again on arrival. | Canvas: B22 reopens in Build B; B29d; the shared door list and drawer in the shell touch. Task A42, with a spec edit and a dated CHANGELOG line. | Answered. Replaces "a door result needs a connection" |
| **W29 (D69). The sales phone with no signal** | Offline was crew-only (signed) | It shows today's appointments, addresses, contacts and notes offline, with no price stored. | Today's appointments are readable offline; the saved day list holds no amount, and where one would show it reads "Connect to view"; nothing is written offline. One exception is open for Carson (9.2): an approved copy already opened stays readable offline with its price, as before. | Canvas B19b. Task A40, with a spec edit and a dated CHANGELOG line. | Answered. The approved copy is open (9.2) |
| **W30 (D70). Hail size steps and a wind line (WX-1)** | WX-1 unset; one shade | Hail steps at 1 inch and 2 inches, plus a wind line at 58 mph. | Hail is shaded in three bands (under 1 in, 1 in to under 2 in, 2 in and larger) and wind of 58 mph and over is drawn; the legend names a size or a speed and never damage. | Settings WX-1 = 1 in and 2 in; Wind line = 58 mph. Canvas B20b, B27b; the registry and the map kit in the shell touch. Tasks A41, A18, A49 or A50. | Answered. The smallest hail size for the past-customer alert stays unset |
| **W31 (D71). The pin warning distance (W17)** | The distance was shown; no warning | The warning distance is 15 metres. | A pin more than 15 m from the nearest building outline shows a warning that never blocks. | Setting Pin warning distance = 15 m. Canvas B20b, B29d, B27b; the New lead sheet in the shell touch. Tasks A41, A42, A29, A18. | Answered |
| **W32 (D72). Phone alerts** | No alert outside the app | Browser alerts that say only that something is waiting. | Each person may turn on alerts for their own device; the alert reads only "Rooftec: something is waiting". | Canvas B27b; Quick settings in the shell touch. Tasks A20a, A49 or A50. | Answered. The calendar link is not built |
| **W33 (D73). More claim details (W1)** | Four facts only | Insurance jobs also get the date of loss, the adjuster's name and phone, and the insurer's papers. | The Claim details sheet gains those three; the same roles read and type them; the General contractor sees only the word "insurance". | Canvas B03b, B12b. Tasks A34, A28. | Answered. Supplements and check tracking are still not included |
| **W34 (D74). "Add file" on a job** | No file import | A plain "Add file" for Permit, Insurance, Supplier and Other. The outside measurement report kind waits until the providers' terms are checked. | Anyone who works on the job can add a file with a kind; who opens it depends on the kind, under the money rule; no number is read from a file. | Canvas B03b. Tasks A28, A34. | Answered in part: four kinds built, the fifth waits |

##### 9.2 Still open after this round

| Item | Why it stays open |
|---|---|
| The lawyer's quote and the hiring (W21) | Carson's own step. If the quote is over about $720 he chooses: raise the cap for that item, narrow the review, or wait |
| The company's sending address for email (W22) | Not chosen. Needed at go-live |
| The Project manager on W23 and W24 | The answer names Sales only. His rate change takes effect at once and his reply draft waits, as drawn, until Carson says |
| A change order's starting date (W27) | The answer names quotes. The change-order Approve sheet reads the same setting and so also starts at 30 days; Carson can say it should start empty |
| An approved copy readable offline on the sales phone (W29) | An older drawn rule keeps it; "no price stored" is read as covering the offline day list only |
| Who opens a Supplier file (W34) | The For Carson file named the Owner, an Admin and Allen; the money rule shows Allen no cost. Built for the Owner and an Admin, and for the General contractor only on files he added |
| The outside measurement report kind (W34) | Waits for a check of the providers' terms |
| Texts sent by the app; the accountant (Q62); the other paid items (Q63) | Not approved. Each still needs Carson's own yes |
| When the server starts | Not in the reading. Stays as recorded: approved, created by Carson at the first deploy |
| Facts only Carson knows | Commission; a list of past customers; crew language; the share of insurance jobs; Sioux Falls permits; P-1001's customer and step; the form of the business; Allen's contact details; the model picture |
| The quote-extension note | Stands: a new date on an approved version is a new version, approved again |

##### 9.3 Notes

- **Dated lines.** A18 writes Carson's dated line of 2026-11-17 for CLK-10 (30 days), WX-1 (1 in and 2 in), the wind line (58 mph) and the pin warning distance (15 m). A42 and A40 each carry a spec edit and a dated CHANGELOG line for their offline exception. A34 carries a dated line for the three added claim fields. Every other new setting stays unset or off.
- **Budget.** Against the $1,000 cap: the email ceiling of $5 is counted from go-live. The lawyer's fee is not known until quoted; with twelve months of the approved server about $720 fits. The running total stays in the For Carson file.
- **Shared blocks.** The parts of these rows that live in shared blocks are listed in the canvas decision list, 9.3, for the one shell touch after Build B.
- This section spent nothing, made no account, contacted nobody and edited no draft, canvas or repository file.

#### 10. Carson's facts of 2026-11-17 (fifteenth round)

Appended 2026-11-17 by the canvas foreman. Sections 1 to 9 are not edited. Where a row here differs from an earlier row, this row is later and holds.

**Carson's words, 2026-11-17:** "In this company. Salesman earn commission. I don't have past jobs yet. Yeah we can add a Spanish version. We don't know the share of jobs that will be insurance yet. Yes, it will need a permit. Then I can't answer that last question. Just generate an answer for now."

**The reading.** It is the reading at the end of the answers record (part A) ("Fifteenth round"). He was answering the line "Facts only Carson knows" in 9.2. Five facts are his: Sales earn commission; there are no past jobs; a Spanish version is added; the share of insurance jobs is not known; a Sioux Falls re-roof needs a permit. For the last four items (the first job's customer and step, the form of the business, Allen's contact details, the model picture) he asked for a generated answer. Three limits hold:

- A fact is only the fact. What a row adds to it is a recommendation from research and is listed for him in 10.2. Two additions are new product rules and are marked **proposed**: the commission plan (W35, W36) and the permit gates (W44). A proposed rule is drawn in the design and is built only on his dated line.
- A generated answer is recorded as generated, here and in the canvas decisions, and nowhere on a screen. None is a fact about his business, and each is listed for him to replace.
- No rate, no number of days and no fee is set. Nothing is bought, no account is made and nobody is contacted. The owner rules and the money rule are unchanged.

The rows are the same as D75 to D90 in the canvas decision list, part 10. No product is named here. The research and the check behind them are kept with the planning session.

##### 10.1 The rows

| Row | Was | Answer taken | The rule now, in one line | What it changes | Status |
|---|---|---|---|---|---|
| **W35 (D75). Sales commission: the plan** | A fact only Carson knows. The signed plan listed sales commissions as excluded | Sales earn commission (his fact). Recommended plan: a percent of the job's contract amount, on jobs the person sold, earned the day the job reads "Paid". The research note's per-payment basis was not taken, because it would show Sales each received amount | Proposed: one rate per person with a start day; states Not earned yet, Earned, Approved, Paid; a change order after Earned adds a new line for the difference; a refund raises a notice and never an automatic deduction; the app only keeps the record | Settings: commission basis and earned moment, provisional; commission rate, unset. Canvas B12b, B29c, B27b; three items in the shell touch. New task A15b; tasks A14, A15, A18, A20a, A34, A46, A49 | His fact is recorded. The plan is proposed until he confirms. No rate is set, so every amount reads "unknown: rate not set" |
| **W36 (D76). Sales commission: who sees it** | Not designed | A Sales person sees only his own, on jobs he sold, in two places. The Owner and an Admin see all | The Project manager sees none (a cost). The General contractor sees none, and the permission can be added for him only with Customer amounts. Never in a count table, a ranking, Reports, the Dashboard or on a phone. Sales see no payment date on the card | Canvas B12b, B29c, B27b; check lines on B29e, B01b, B19b; the access row in the shell touch. Tasks A15b, A14, A15, A48a | Proposed with W35 |
| **W37 (D77). Past jobs** | A fact only Carson knows | There are none (his fact) | No import of customers or jobs is designed or built | Nothing | Answered |
| **W38 (D78). Spanish: the crew phone and the work order** | A fact only Carson knows (crew language). The signed plan held fixed Spanish labels as a pilot item | A Spanish version is added (his fact). Recommended scope: the crew phone and the work order first | Every fixed word on the crew phone has a Spanish twin; typed text stays as typed and is never machine-translated; "unknown" reads "desconocido" and never 0; no dollar sign in either language | Canvas: new card B05b reopens the crew phone; B14b, B28g, then B17 and B19b by copy; the shared phone sheets in the shell touch. New task A39a; tasks A39, A8b, A10, A36a, A32 | Answered for the scope drawn. The Spanish words are a draft until a Spanish reader checks them |
| **W39 (D79). A language per person** | Not designed | Each person has English or Español, English by default | The Owner or an Admin sets it on People; each person changes their own; it changes only screens that have Spanish words | Canvas B29c, B27b; the people lines in the shell touch. Tasks A39a, A13, A46, A49 | Answered (recommended) |
| **W40 (D80). A sale presented in Spanish** | Not designed | Each job has a sales language. A Spanish sale holds the agreement until a lawyer has approved Spanish wording | No agreement, notice or receipt is prepared for a job marked Spanish, with no override; no Spanish customer paper is drawn or printed | Canvas B28d, B11b; the New lead sheet in the shell touch; one walk at I1. Tasks A29, A33, A32 | Answered (recommended). The hold is stricter than the law. The Spanish wording needs a lawyer, which is money and his call |
| **W41 (D81). What stays English** | Not designed | The office app, the sales and canvass phones, sign-in, the customer link page, every customer document and every message | A person whose language is Español sees these in English | Task A39a keeps the words in one file per language | Answered (recommended) |
| **W42 (D82). The share of insurance jobs** | A fact only Carson knows | Unknown (his fact) | Nothing changes: the signed rule of three insurance-funded jobs in the first five stands, and no share is assumed | Nothing | Answered |
| **W43 (D83). The permit record** | A fact only Carson knows (Sioux Falls permits). A permit card was drawn with "required: unknown" | A re-roof needs a permit (his fact). Recommended record: Required starts at Yes for a Sioux Falls address; the six signed states stay; inspections, a photo of the posted card, the permit's files and an Expires line are added | Typed by hand, never read from the City. The Owner, an Admin and the General contractor record it; the Project manager and Sales read it. No "homeowner pulled it" choice; the licence line steers to holding the City licence | Settings: permit expiry days and warning days, both unset. Canvas B14b, B27b, B03b; the job lines in the shell touch. Tasks A10, A36a, A18, A49, A50, A28 | Answered for the record. Four City facts rest on a how-to sheet of 2020 and need the City's confirmation |
| **W44 (D84). No sign-off and no close without the permit** | The signed rule: the permit status is shown before sign-off; no legal or safety waiver | Recommended: readiness line 4 is Ready only with the permit issued; "Close the job" waits for the final inspection | The only way past is the Owner or an Admin recording "No permit needed" with a reason, kept in History | Canvas B14b, B28f; readiness line 4 in the shell touch. Tasks A11, A36a, A12a, A37, each marked proposed | **Proposed.** It adds a product rule. It is drawn; it is built only on Carson's dated line |
| **W45 (D85). The crew phone shows the permit** | Not designed | One line on Today and a "Card is posted" button that takes a photo | Works with no signal; no fee and no dollar sign; the shot list stays at 14 | Canvas B05b; one story time in the shell touch. Task A39 | Answered (recommended) |
| **W46 (D86). The permit fee** | A fee field was drawn on the permit sheet | It is a job cost, typed by a person; the app fills in no number | Seen and typed by the Owner, an Admin and the General contractor; not shown to Sales unless "Sees internal costs" is on; not shown to the Project manager; "not entered" until typed, never zero | Canvas B14b, B29a. Tasks A10, A11, A35, A15 | Answered (recommended) |
| **W47 (D87). The first job's customer and step (Q46, C6)** | Open: a fact only Carson knows. Drawn "not entered" | Generated: the address is also the company's legal address, so P-1001 is recorded as the company's own building. Customer DeYoung Contracting, property owner Carson DeYoung, still at the Leads step. No name is invented | Customers 17 becomes 18; Jobs 19 and Properties 18 stay; no money figure moves | Canvas B28d; the job line, the customer line and the count in the shell touch. No task: Carson types the job himself | Generated, Carson to replace |
| **W48 (D88). The form of the business (Q54)** | Open: a fact only Carson knows | Generated: a sole proprietorship, "Carson DeYoung, doing business as DeYoung Contracting", because he gave "Carson DeYoung" as the legal name on 2026-11-16 | Nothing drawn changes. An LLC or another company would change the legal name and the signature line on every document | Nothing | Generated, Carson to replace |
| **W49 (D89). Allen's contact details (Q61)** | Open: a fact only Carson knows | Generated: allen@rooftecstudio.com and the shared company phone, as already drawn | Carson types the real sign-in email when he invites him | Nothing | Generated, Carson to replace |
| **W50 (D90). The model picture (C5)** | Open: only Carson has the picture | Generated: no picture and no diagram is drawn | P-1001 keeps "No model yet." A real still or the attached model file ends it | Nothing | Generated, Carson to replace |

##### 10.2 Still open after this round

| Item | Why it stays open |
|---|---|
| The commission plan (W35, W36) | Proposed. Carson confirms the basis and the earned moment, or picks another: earned at signing, or with each payment (which shows Sales each payment amount) |
| The commission rate (W35) | Not set. Only Carson can give a percent for Gabe and for Eli |
| A written commission plan signed by each salesman; pay taken back after a refund | South Dakota's wage rules were not read from the law itself. A lawyer's question; money, his call |
| Whether commission counts in a job's margin (W35) | Today it does not |
| Who reads Spanish first, and who checks the Spanish words (W38) | The words are a draft until then |
| Spanish customer paper (W40) | Needs a lawyer's wording; money, his call. Until then a Spanish sale is held |
| The City licence and its named supervisor (W43) | His fact. The app shows "not set" until the number is typed |
| Whether Allen also records the permit (W43) | Drawn: the Owner, an Admin and the General contractor |
| Whether the fee shows to the customer as its own line (W46) | Drawn: a job cost only |
| One call to the City's Building Services (W43, W44) | Decking and the flat fee; inspections besides the final; repairs and callbacks; the re-inspection fee; whether the how-to sheet of 2020 is still current |
| The permit gates (W44) | Proposed. Carson says yes or no, and whether he wants any other override |
| Permit expiry days and warning days (W43) | Unset. The City's current page says 180 days from issue |
| The four generated answers (W47 to W50) | Each stands only until Carson gives the real one. For W47 he can also say to leave the customer "not entered" |
| Texts sent by the app; the accountant (Q62); the other paid items (Q63) | Unchanged: not approved |

##### 10.3 Notes

- **Dated lines.** A15b writes Carson's dated line of 2026-11-17 for the one thing he said, "Salesman earn commission", which reverses the signed plan's line "Excluded: sales commissions". It cites nothing else as approved: the basis and the earned moment wait for his own dated line. A10 writes his dated line for "it will need a permit". The permit gates get a dated line only when he confirms them. A39a records his yes to a Spanish version. The new settings stay unset.
- **Corrections taken from the check of the draft** (kept with the planning session): no customer was invented at the company's own address; the licence line steers to holding the licence and the homeowner choice is gone; facts found only in the City's sheet of 2020 are marked; "No permit needed" is named as the one way past the gates and the gates are marked proposed; Sales see no payment date on the commission card and a change order after Earned adds a new line; the permit fee follows the cost row and its grant; the business-form reason cites the legal name he gave.
- **Budget.** Against the $1,000 cap: nothing. A lawyer for the commission plan or for Spanish wording, the City licence, its bond and its insurance are Carson's own decisions and are not part of the app.
- **Shared blocks.** The parts of these rows that live in shared blocks are listed in the canvas decision list, 10.3, items 16 to 24.
- **Tasks.** Two tasks are added, A15b and A39a, so the count is 74.
- This section spent nothing, made no account, contacted nobody and edited no draft, canvas or repository file.

#### 11. Carson's answers of 2026-11-17 (sixteenth round)

Appended 2026-11-17 by the canvas foreman. Sections 1 to 10 are not edited. Where a row here differs from an earlier row, this row is later and holds.

**Carson's words, 2026-11-17:** "For my company commission will be paid as a percentage of each payment that comes through like the deposit or other payments. Commission rates will be 12% of profit for a lead assigned to them or company lead and 20% of profit for leads they find. We can skip the contracting licensing for now for DeYoung contracting because it isn't a real company yet. Just generate answers you would need for that. Commission will count towards profits, not costs. The Spanish words should just be able to be change through setting or found in docs for paperwork. It shouldn't be hard. Everything stays the same just translated. 6. yes. The confirmed permits are all on the city's website that I gave you the link to before."

**The reading.** It is the reading at the end of the answers record (part A) ("Sixteenth round"), with the two follow-up answers he gave the same day: "Rep sees his own amounts (Recommended)" and "Automatic, you can change (Recommended)". It replaces the commission, licence and Spanish rows of section 10 where they differ. Four limits hold:

- The commission plan is now his rule: the basis, the moment and both rates are his words. Two parts are our reading of them and are marked so: how profit is taken before a job's costs are final (W52), and the list of direct job costs (W51). He can correct either.
- His choice overrides one point of the money rule, and only that point: a rep can work out the profit of his own jobs from his commission. He was asked and said yes. Costs, the margin and other jobs stay hidden from the rep, and nothing else in the money rule changes.
- The licence details are generated, recorded as generated here and in the canvas decisions, and nowhere on a screen. They are not facts about his business, and the app never carries them.
- Nothing is bought, no account is made and nobody is contacted. The Spanish wording joins the lawyer's review he already approved (W21); no second purchase is decided here.

The rows are the same as D91 to D102 in the canvas decision list, part 11. No product is named here.

##### 11.1 The rows

| Row | Was | Answer taken | The rule now, in one line | What it changes | Status |
|---|---|---|---|---|---|
| **W51 (D91). Commission: the basis and the rates** | W35, proposed: a percent of the contract amount, no rate set | A share of the job's profit on each customer payment. 12% on a company or assigned lead, 20% on a lead the rep found. Commission counts toward profit, not cost | One line = the payment × (profit ÷ contract price) × the rate. Profit = the contract price with applied change orders, less direct job costs, before commission. Commission is never a cost line. While a job's costs are not complete the amount reads "unknown", never $0 | Settings: five commission lines, four set and one provisional. Canvas B12b, B29c, B27b, B29a; the shell touch. Tasks A15b (rewritten), A11, A14, A15, A18, A34, A35, A46, A49 | Answered: his rule. The list of direct job costs is our reading. Replaces W35's basis, moment and "no rate" |
| **W52 (D92). Commission: when a line is made, and before costs are final** | W35: earned when the job is paid in full; a notice after a refund | A line only when a payment clears. Recommended reading: each payment uses the approved estimate's profit, and one adjustment at closeout trues the job up from actual costs | A pending or held payment makes no line. A refunded or returned payment makes a reversing line. A negative adjustment is netted against the rep's next commission and never taken from a past line. States: Earned, Approved, Paid out | Canvas B12b, B29c, B28f. Tasks A15b, A34, A37, A12a; A20a drops the notice | Answered for "each payment". The true-up, the netting and the $0.00 floor are our reading; he may correct them |
| **W53 (D93). "Lead from"** | Not designed | Follow-up: automatic, and he can change it | A lead a Sales person enters himself is found by him (20%); every other lead is a company lead (12%). The Owner or an Admin changes it with a reason, kept in history | Canvas B28d; the job lines and the New lead sheet in the shell touch. Tasks A29, A15b | Answered |
| **W54 (D94). Commission: who sees it** | W36, proposed: the seller his own, with no figure because no rate was set | Follow-up: the rep sees his own amounts | The rep sees his own lines and amounts on his own jobs, in two places. He can work out those jobs' profit; costs and margin stay hidden. The Owner and an Admin see all. The Project manager and the General contractor see none. Never in a count, a ranking, a Dashboard card or a company total | Canvas B12b, B29c, B27b; check lines on B01b, B29e, B19b; the access row's words in the shell touch. Tasks A15b, A14, A15, A48a | Answered. The one change to the money rule, accepted by him |
| **W55 (D95). Commission: what the design draws** | W36's drawn lines, all "unknown: rate not set" | Lines from the payments recorded as cleared, with their lead type and rate | No dollar figure of commission is drawn: no drawn job has complete costs, so every amount reads "unknown: this job's costs are not complete" | Canvas B12b, B29c, B27b, B29a, B28f. Tasks A34, A46, A49, A35, A37 | Applied. Whether one job gets full costs is open (11.2) |
| **W56 (D96). The City licence** | W43: the licence line said "not set"; his fact to give | Skipped for now; generate what is needed | The design shows a generated licence as held (holder DeYoung Contracting, supervisor Carson DeYoung, a generated number and dates). The helper line no longer shows. The app starts at "Not set" and carries no generated value | Canvas B14b, B27b; the company line in the shell touch. Tasks A36a, A50 | Deferred by him. Generated, Carson to replace. No money is spent |
| **W57 (D97). Spanish: the whole app** | W38, W39, W41: the crew phone and the work order first; everything else English | Everything stays the same, only translated | Each person's language applies to every screen. Typed text stays as typed; nothing is machine-translated at run time; "unknown" reads "desconocido", never 0 | Canvas B05b, B12b, B29c, B27b; the word lookup in the shell touch. Task A39a (widened), every screen task | Answered. Replaces W41. The words are a draft until a Spanish reader checks them |
| **W58 (D98). The "Words" pane** | Not designed | The words can be changed in Settings | The Owner or an Admin changes any English or Spanish word, with history and restore. Paperwork wording is not changed there | Canvas B27b. Tasks A39a, A50 | Answered |
| **W59 (D99). Spanish paperwork** | W40: a Spanish sale held the agreement; no Spanish paper drawn | The Spanish paperwork is found in the documents area | Each Spanish paper is a wording version with a fingerprint. A Spanish sale prints its agreement and cancellation notice in Spanish. "pending counsel" stays until the lawyer's review | Canvas B28g, B11b, B27b, B28d, then B17 and B19b by copy; two wording lines and the paper frame in the shell touch. Tasks A32, A33, A29, A49 | Answered. Replaces W40's hold |
| **W60 (D100). What the design draws in Spanish** | The crew phone only | The shell, the crew phone, one office page and two papers | Every other page stays English on the canvas and is translated in the app through the same word files | Canvas B05b, B12b, B27b, B28g. Task A8b | Applied (scope only) |
| **W61 (D101). The approved quote offline** | Open in 9.2: an older drawn rule kept it | Yes | An approved copy the salesman has opened stays readable offline with its price. The offline day list still stores no amount | Canvas B19b (a check). Task A40 | Answered |
| **W62 (D102). Permits: the City's pages** | W43: four facts "need the City's confirmation"; one call to the City listed | The City's website pages are the confirmed source | No call. The four points found only in the City's sheet of 2020 stay unused. The permit is typed by hand, with a link to the City's public permit search | Canvas B14b. Tasks A36a, A10 | Answered |

##### 11.2 Still open after this round

| Item | Why it stays open |
|---|---|
| A commission figure in the design (W55) | No drawn job has complete costs. He can ask for one finished job to be given full costs |
| Excise tax before commission (W51) | Not counted as a direct job cost today; the factor still waits for the accountant |
| The true-up, the netting of a negative line and the $0.00 floor (W52) | Our reading of his words |
| Which typed-in leads are the rep's own (W53) | Built as "any lead the rep enters himself"; he can name sources that are always the company's |
| Whether the rep sees the day a customer payment cleared (W54) | Drawn: he does not |
| A written commission plan each salesman signs; netting against later pay (W52) | South Dakota's wage rules were not read from the law itself. On the lawyer's list for the review already approved |
| Who checks the Spanish words (W57) | Draft until then; any word can be fixed in Settings |
| The Spanish agreement and notice wording (W59) | Joins the lawyer's review; it may change the quote |
| The real licence (W56) | Deferred by him until the company is formed |
| From 10.2, unchanged | Whether Allen records the permit; whether the fee shows to the customer; the permit gates (proposed); the two permit settings; the four generated answers; texts sent by the app, the accountant and the other paid items |
| Closed by this round | The commission basis, moment and rate; commission and margin; a sale presented in Spanish; the approved copy offline; the call to the City |

##### 11.3 Notes

- **Dated lines.** A15b writes Carson's dated line of 2026-11-17 for the commission plan (both rounds and the two follow-up answers); it reverses the signed plan's line "Excluded: sales commissions" and records the one exception to "Sales never see a margin". A18 writes the five commission lines with that date. A39a records "everything stays the same, just translated". A40 records his yes on the offline copy. No dated line is written for the generated licence.
- **What was not taken from the round-15 research.** The note advised against a commission from profit because it shows a rep the margin. Carson chose profit knowing that, so the advice is not applied; what it protected (costs, the margin as a figure, other jobs) stays hidden.
- **Budget.** Against the $1,000 cap: nothing. The licence, its bond and its insurance are deferred. The Spanish wording is translated at $0 and joins the lawyer's review already approved.
- **Shared blocks.** The parts of these rows that live in shared blocks are listed in the canvas decision list, 11.3, items 25 to 34.
- **Tasks.** None is added; the count stays 74. A15b is rewritten and no longer waits. A39a is widened and moved into Stage 3.
- This section spent nothing, made no account, contacted nobody and edited no draft, canvas or repository file.

#### 12. Carson's decisions of 2026-11-18 (thirty-first round): the domain and the AWS setup

Appended 2026-11-18 by the plan's foreman. Sections 1 to 11 are not edited. Where a row here differs from an earlier row, this row is later and holds. Round 31 is recorded as answered.

**Carson's words, 2026-11-18** (relayed from his other chat, with his Allow): "Two Rooftec decisions from Carson (Nov 18), to fold in after your current work: 1. Domain: Rooftec uses rooftecstudio.com only. Carson no longer owns therooftec.com. Switch every app.therooftec.com reference in the code and config to rooftecstudio.com (pick the subdomain layout, e.g. app.rooftecstudio.com, and say which). DNS is the existing Route 53 hosted zone for rooftecstudio.com, which has no records yet. 2. Hosting: AWS, not Oracle. Pick is one EC2 t4g.small (ARM, us-east-1) running Rooftec plus its own PostgreSQL + PostGIS via Docker Compose, with Caddy for HTTPS and OpenTofu for infra. Use an instance role for S3 photo upload links instead of stored AWS keys. Confirm the PostgreSQL 18.6 + PostGIS image builds for ARM. Fallbacks: Lightsail 2 GB (~$15/mo), or EC2 + managed RDS (~$33/mo) once paying customers are on it. App Runner is out (AWS stopped taking new customers). Plan replacing the Oracle deploy files with the EC2 setup. Files only: create nothing in AWS, change no DNS, spend nothing, and don't push or open a PR without Carson's word."

**His correction, the same day:** "Correction on region: keep us-east-2 (Ohio), as the plan originally approved. The us-east-1 in my earlier message was a mistake. Everything else stands: EC2 t4g.small, Docker Compose, Caddy, OpenTofu in infra/aws, instance role with IMDSv2, app.rooftecstudio.com. Still files only."

**The reading.** It is the reading at the end of the answers record (part A) ("Thirty-first round"), as corrected there. Four limits hold:

- The region is settled: us-east-2 (Ohio). The us-east-1 of the first message is withdrawn by him and appears in no setup file.
- "Files only" was kept. Nothing was created in AWS, no DNS record was changed, nothing was spent, nothing was pushed and no pull request was opened. The repository was read and not edited. Three planning files were edited: the app plan, the spec-change list and this file.
- His words chose S3 for photos. They did not approve a price. The one new charge line this adds was not on the list he approved on 2026-11-17, so it stays open for his own yes (12.2).
- The facts were checked on 2026-11-18 from public sources only, with no sign-in and with no name or email sent in any request. What could not be proven without a server is marked as not proven.

No canvas row is needed: the design names no domain other than rooftecstudio.com and shows no hosting.

##### 12.1 The rows

| Row | Was | Answer taken | The rule now, in one line | What it changes | Status |
|---|---|---|---|---|---|
| **W63. The domain** | The plan used `app.rooftecstudio.com`; the repository still named `app.therooftec.com` on 21 lines in 13 files | rooftecstudio.com only | The app's one address is `app.rooftecstudio.com`, for the office, the phones and customer links. The old domain is gone from code and config | Plan 3.7, section 5, question J1. Task A1a: 18 lines in 10 files; 3 history lines keep their text. Spec-change list, edits 58 to 69 | Answered |
| **W64. The address layout** | Not stated in one place | "pick the subdomain layout … and say which" | `app` for everything. The bare domain and `www` are left unused. A temporary `rehearsal` name for the two-day rehearsal only | Plan 3.7; tasks A52, A53b, A54 | Answered for `app`. The unused bare domain and the rehearsal name are our defaults (12.2) |
| **W65. The host** | Approved 2026-11-17: one EC2 `t4g.small` in Ohio, set up from one console template | "one EC2 t4g.small … via Docker Compose, with Caddy for HTTPS and OpenTofu for infra" | One EC2 `t4g.small`, arm64, Ubuntu 24.04, running the app, PostgreSQL 18.6 with PostGIS, and Caddy. An Elastic IP. Setup files are OpenTofu files in `infra/aws/`, run by Carson only. The state file stays on his computer, git-ignored, at $0 | Plan 3.1, 3.4, 3.5. Task A52 rewritten; `infra/oracle/` deleted there | Answered |
| **W66. The region** | us-east-2 (Ohio), approved 2026-11-17 | "keep us-east-2 (Ohio) … The us-east-1 in my earlier message was a mistake." | us-east-2. A52's check fails if a setup file names us-east-1 | Plan 3, opening; task A52; question J3 | Settled |
| **W67. Photo upload links** | Photos on the server's disk; no S3 photo store planned | "Use an instance role for S3 photo upload links instead of stored AWS keys." | A private S3 bucket. The server signs an upload link for one photo with its own role; the metadata service is version 2 only, hop limit 2; no AWS key is stored anywhere. Photos are read back through the app | Plan 2.1, 3.1, 3.3. New task A52b; lines added to A39, A53, A53b, A54, A55. The count is 79 | Answered. A cut upload starting again on S3, and the 15-minute link, are our reading (12.2) |
| **W68. Backups** | To an S3 bucket through the server's role, with a second copy outside AWS | "Everything else stands" | Unchanged, and the nightly run now reads the night's new photos from the photo bucket. The role cannot delete in either bucket | Plan 3.1, 3.5; task A53 | Answered (unchanged) |
| **W69. The ARM check** | Not checked | "Confirm the PostgreSQL 18.6 + PostGIS image builds for ARM." | Every piece exists for arm64: the pinned base image, PostGIS 3.6.4 and the Node base image. No arm64 build has run | Plan 3.1; tasks A1c and A53b carry the real build and the PostGIS check | Checked as far as possible without a build. Not proven until A1c or A53b |
| **W70. Fallbacks** | The plan listed Lightsail and a managed database as other columns | "Lightsail 2 GB (~$15/mo), or EC2 + managed RDS (~$33/mo) once paying customers are on it" | Fallback 1 is Lightsail at $15.20 a month all in ($12.00 for the plan itself); it has no server role, so it brings a stored key back. Fallback 2 is the managed database at $34.99. Each needs his word | Plan 3.2, 3.8; question J6 | Recorded |
| **W71. App Runner** | Not in the plan | "App Runner is out (AWS stopped taking new customers)." | Out. AWS's own page: closed to new customers from 2026-04-30 | Plan 3.8 | Recorded, with the source |
| **W72. The deploy** | A short-lived sign-in and one command to the server; port 22 closed (2026-11-17) | "Everything else stands" | Unchanged. It runs only from "Run workflow" on main. Four settings are named and not set | Plan 3.5; task A53 | Answered (unchanged) |
| **W73. The hosting words in the rule files** | Planned for A53 (question 21, edit (a)) | Follows from W63 and W65 | Made in A1a where a line states the host, the photo store or the address, and in A52 where a line names the Oracle folder, so each line is edited once | Spec-change list, edits 70 to 83 and part C; plan question 21 | Applied to the plan |
| **W74. Document emails** | Approved for go-live under $5; "the sending address is not chosen" (row W22, section 9) | Not asked in this round | Proposed: `no-reply@rooftecstudio.com`, replies to the company's contact email; six DNS records for DKIM, SPF and DMARC, held switched off in the setup files | Plan 3.7, 3.4 item 14; tasks A52, A54 | Our default. His to confirm at A54 |

##### 12.2 Still open after this round

The region is not on this list: it is settled as us-east-2.

| Item | Why it stays open | What runs meanwhile |
|---|---|---|
| One new charge line (J7) | Photo storage in S3, about $0.20 a month at the 8 GB cap, was not on the list he approved on 2026-11-17. Money needs his own yes | The files are written, which costs nothing. No stack is created until he has seen the line. Recommended: yes |
| Which plan his AWS account is on (J12) | Only he can see it. The company vault's note says Free plan since 2026-11-06, which ends after six months or when its credit is used | Nothing runs on AWS yet. The Paid plan is needed before the server must stay up |
| The bare domain and `www` (J8) | Our default: unused. He may want them to send a visitor on to the app | No record is made |
| The sending address (J9) | Our default; he named none | "Send by email" opens the person's own mail program until go-live |
| The rehearsal's temporary name (J10) | Our addition to the rehearsal he left to his advisor | Without it the rehearsal cannot try the certificate, the upload link from a phone or the offline cache |
| A cut upload on the S3 store, and the link's 15 minutes (J4) | Our reading of "S3 photo upload links" | The disk store keeps resuming from the byte it reached |
| Installing OpenTofu and running it (J11) | His step, at the rehearsal | Nothing before A53b |
| From earlier sections, unchanged | Texts sent by the app, the accountant's review, the other paid items, the money sentence in `CLAUDE.md`, the checker for the Spanish words, the company's exact legal name | As stated in the plan, section 7 |
| Closed by this round | The domain; the host; the region; the setup tool; where photos are stored; the fallbacks; App Runner | |

##### 12.3 Notes

- **Dated lines.** A1a writes two dated lines of 2026-11-18, one for the domain and one for the hosting words, each quoting him word for word (spec-change list, section 11). A52, A52b and A53 each write their own line for the files they change.
- **Budget.** Against the $1,000 cap: the setup is $22.31 a month and $267.72 for twelve months, against $22.11 and $265.32 before this round. With the rehearsal (up to $3.00) and the email ceiling ($5.00) the planned spend is $275.72, and $724.28 is left. Nothing is spent until he creates a stack. AWS's free `t4g.small` hours, which run until 2026-12-31, and any credit on his account are not counted.
- **What was not proven.** No arm64 build ran. No upload link was signed on AWS. The backup tool reading the server's role, and the server answering deploy commands with nothing added, were not tried. The disk price for us-east-2 was not read again on 2026-11-18. The exact email records were not read. The rehearsal (A53b) settles the first four at a ceiling of $3.00.
- **Tasks.** One is added, A52b; the count is 79. A52, A53 and A53b are rewritten. A1a, A39, A54 and A55 gain lines. The build order stays valid.
- **Sources.** The facts file of 2026-11-18 lists each one with its address and the date read: AWS's price files and pricing pages, AWS's guides on the metadata service and on upload links, AWS's notice on App Runner, the image lists for the two base images, the PostgreSQL project's package list for arm64, and the licence files of OpenTofu and its AWS provider. The company vault was read as a reference and not written.
- This section created nothing in AWS, changed no DNS record, spent nothing, made no account, contacted nobody and edited no repository file.

### D. Canvas design decisions (the canvas decision list, rows D1 to D114)

The canvas decision list stays with the planning session. Its rows are design decisions for the canvas; the rules they rest on are in parts A to C. Recorded briefly, with their dates:

| Rows | Date | What they decide |
|---|---|---|
| D1 to D30 | 2026-11-17 | The canvas owner's decisions: the rule conflict between the design and the recorded rules, the shell and registry changes, the role-view follow-ups, delta 10.4, and the items that were waiting |
| D31 to D40 | 2026-11-17 | The fifth round ("Let's just keep recommend on everything"), answered from roofing CRM and storm-map practice; part C, section 7 |
| D41 to D60 | 2026-11-17 | The rework rows W1 to W20; part C, section 8 |
| CY1, CY2 | 2026-11-17 | The sixth round ("yes to both, they can see the amounts"): Sales see the payment schedule amounts on their own jobs, the Project manager on every job |
| D61 to D74 | 2026-11-17 | The fourteenth round ("Recommended on all"), rows W21 to W34; part C, section 9 |
| D75 to D90 | 2026-11-17 | The fifteenth round (commission, no import, Spanish, the permit, four generated answers), rows W35 to W50; part C, section 10 |
| D91 to D102 | 2026-11-17 | The sixteenth round (commission from profit on each payment, the licence, Spanish for the whole app, the offline quote, the City's pages), rows W51 to W62; part C, section 11 |
| D103 to D110 | 2026-11-17 | Rounds 17 to 24: the "Look up at the City" button, the permit store, the parcel store and what each role is shown |
| D111 | 2026-11-18 | The twenty-seventh round ("defaults on all. Company is LLC") |
| D112 | 2026-11-21 | The thirty-third round (below) |
| D113 | 2026-11-22 | The thirty-fourth round (below) |
| D114 | 2026-11-22 | The thirty-fifth round: two companies (below) |

**D112, 2026-11-21 (thirty-third round).** Carson: "Use recommended answers for those questions". Six canvas rows take the recommended answer: the P-1041 second version's price stays unknown until the garage is measured; the General contractor's customer list holds his own jobs only; a Project manager's rate change waits for the Owner's approval; a payment the mortgage company holds shows no "Pay now" on the homeowner's page; a cancelled job offers no new invoice or pay link; and every person who knocks, the Owner and the Project manager included, needs a peddler licence row on file before a door result is saved.

**D113, 2026-11-22 (thirty-fourth round).** Carson: "Recommend on all". Every open canvas row for Carson, fifteen in all, takes the recommended answer. Six change the drawing: the Owner's and the Project manager's customer list shows all customers; the General contractor does not canvass, so "Do not knock" is not named to him; Apply is off on a practice-copy change order; the homeowner page opened through View as the General contractor shows no amount; the "final installment" line follows the payment schedule rule; and the Maps size tile filters the pins as well as the list. Nine keep the drawn state as Carson's rule, among them the unset pay-page fee, restocking and emergency-repair amounts, which read "not set" until he gives a figure. The Spanish words are checked by a fluent reader before any Spanish paper or screen reaches a customer; that is a go-live line, not a canvas change.

**D114, 2026-11-22 (thirty-fifth round).** Carson: "DeYoung Technologies LLC is my company name for the software, DeYoung Contracting is the subsidiary company for the contracting part". Where the canvas names who makes the software, it reads "Rooftec by DeYoung Technologies LLC"; a customer paper never names the software company. The contracting company's display name stays "DeYoung Contracting", and its legal name on customer papers stays "DeYoung Contracting LLC", development data and unchecked. The signature block stays "DeYoung Contracting LLC, by Carson DeYoung, Member"; the real signing title is a go-live line for the attorney's review. The repository edits for this round are edits 84 to 87 (`CHANGELOG.md`, 2026-11-22).

### E. The dated lines A1a writes (2026-11-22 to 2026-11-25)

Every dated line below is in `CHANGELOG.md` word for word and in the same order: in the A1a entry, apart from the ten fixture sign-off lines of 2026-11-17, which are in the entry dated 2026-11-17. The one exception is the "Holiday clocks" line that follows the ten here: `CHANGELOG.md` gives it in other words, in the lead of that entry's first bullet. The dated lines of the rule-file edits 1 to 87 come first, grouped the same way as there. The two lines of 2026-11-25 come last: they are in their own entry, dated 2026-11-25, at the top of `CHANGELOG.md`.

- Rule-file edits 1 to 34:
  - 2026-11-17. Public data guardrail. Carson: "We can keep the contractor and owner in the tool. Because it is information that isn't commercialized. It's public record in my local tool", and: "We don't need to be careful about the information into the tools. Just the information being put out on the app". The City's permit and parcel layers are kept whole in two stores in the app's database. What each role is shown is limited instead: owner names to Owner/Admin, the Project manager and Sales; an owner's mailing address and a permit's contractor name to Owner/Admin; none to the General contractor or Crew. Git and fixtures still hold none of it. No calls or texts go to these contacts, mail needs Carson's yes, and nothing is resold.
  - 2026-11-16. Carson: "Yes to all four, and CI can skip untouched files". Edits (a) to (d) of question 21 are approved, each made by the task that owns it: the active-plan pointer and the task-record field here, the CI paragraph in A1c, the hosting words here and in A52.
  - 2026-11-17. Carson: "Let's keep all of it in my local tool that the app searches from" The permit store keeps every permit the City publishes, 183,341 rows on that day, and takes each permit's description from the export of the City's Building Permit Database page.
  - 2026-11-17. LP1, the job's own permit. Carson: "yes, add the look up button" The app no longer stores only what is typed: a job's permit can be looked up in the City's public data, and the result is saved only when Owner/Admin or the General contractor confirms it. Inspections are still typed.
  - 2026-11-17. LP2. Carson: "I still want all the permits kept in a tool behind the scenes. So we can pull the data of history for each roof." The permit history of a property is read from the permit store and no longer waits for the City's answer. Carson answered City question 3 for his own use: "Permits may be stored locally within the website and app."
  - 2026-11-17. LP2 tests. Carson: "We don't need to be careful about the information into the tools. Just the information being put out on the app" The field allowlist on the way in is gone, so its test is replaced by a test of what each role is shown.
  - 2026-11-17. Fields. Carson: "We can keep the contractor and owner in the tool. Because it is information that isn't commercialized. It's public record in my local tool", and: "We don't need to be careful about the information into the tools. Just the information being put out on the app". The ten-field limit and "never contractor_name, never outFields=*, never a parcel owner field" are replaced for the City's permit and parcel layers. The care is on what the app shows.
  - 2026-11-17. Matching. Carson: "Let's keep all of it in my local tool that the app searches from" The store is no longer limited to WORKCLASS 'Reshingle'. Roof age still counts only roof work, and stays labelled inferred.
  - 2026-11-17. Repair and remodel permits. Carson: "I want the repair and remodel permits if it has anything to do with the roof, gutters, solar, anything roof related." This settles open item 4: they are kept, and one counts toward roof age only once it is tagged or marked as roof work.
  - 2026-11-17. Access, the export. Carson: "Let's keep all of it in my local tool that the app searches from" The description comes from the City page's own export, uploaded by Owner/Admin.
  - 2026-11-17. Access, storing rows. Carson: "Permits may be stored locally within the website and app." Then: "I still want all the permits kept in a tool behind the scenes. So we can pull the data of history for each roof." Carson answered City question 3 for his own use. Rows are stored in the app's own database, never in git.
  - 2026-11-17. Access, the refresh. Carson: "I still want all the permits kept in a tool behind the scenes. So we can pull the data of history for each roof." The signed rule "no automated monitoring" stands: a person presses the button, and nothing runs on a schedule.
  - 2026-11-17. Outreach. Carson: "We can keep the contractor and owner in the tool. Because it is information that isn't commercialized. It's public record in my local tool" The owner on record is kept, so the no-calls and no-texts rule now names owner-derived contacts too. Mail still needs Carson's yes.
  - 2026-11-17. Privacy (G9). Carson: "We can keep the contractor and owner in the tool. Because it is information that isn't commercialized. It's public record in my local tool" The contractor name and the owner on record are kept in the stores and shown by role. This replaces "neither is ever requested".
  - 2026-11-17. City question 3. Carson: "Permits may be stored locally within the website and app." He answered it for his own use. It is still asked of the City when the inquiry is sent.
  - 2026-11-17. A fifth City question. Carson: "Let's keep all of it in my local tool that the app searches from" The data feed has no description, so the inquiry, when it is sent, asks for one.
  - 2026-11-18. The City inquiry. Carson: "We dont need to worry about the city until selling to customers" The inquiry waits until the company sells to customers. No session contacts the City.
  - 2026-11-17. Open item 2. Carson: "I still want all the permits kept in a tool behind the scenes. So we can pull the data of history for each roof." LP2 goes ahead, read from the permit store.
  - 2026-11-17. Open item 4. Carson: "I want the repair and remodel permits if it has anything to do with the roof, gutters, solar, anything roof related." Repair and remodel permits are kept and tagged.
  - 2026-11-18. The company's legal form. Carson: "defaults on all. Company is LLC" The company record holds the business form, the legal name, the signer and the signer's title. The legal name "DeYoung Contracting LLC" is generated until Carson confirms it, and it is development test data.
  - 2026-11-17. Spanish. Carson: "The Spanish words should just be able to be change through setting or found in docs for paperwork. It shouldn't be hard. Everything stays the same just translated." Each person has a language, any word can be changed in Settings with its history, and Spanish paperwork is kept as versions.
  - 2026-11-17. Payments and commission. Carson: "Let's go with Square then" and "No door to door, only me or admin take payments". And on commission: "For my company commission will be paid as a percentage of each payment that comes through like the deposit or other payments. Commission rates will be 12% of profit for a lead assigned to them or company lead and 20% of profit for leads they find." and "Commission will count towards profits, not costs." On 2026-11-18, "defaults on all": the excise tax does not come off before profit, a job that loses money pays $0, and the rep's line shows no clearing day. This reverses the signed plan's "Excluded: sales commissions".
  - 2026-11-17. The permit record. Carson: "Yes, it will need a permit." and "yes, add the look up button" On 2026-11-18, "defaults on all": both permit gates are the rule, the fee is a job cost and not a quote line, and the expiry days stay unset.
  - 2026-11-17. The data model's Permits part is renamed, because it now holds the parcel store as well. Carson: "We can keep the contractor and owner in the tool. Because it is information that isn't commercialized. It's public record in my local tool"
  - 2026-11-17. The permit store and the parcel store. Carson: "I still want all the permits kept in a tool behind the scenes. So we can pull the data of history for each roof." And: "Let's keep all of it in my local tool that the app searches from" And: "We can keep the contractor and owner in the tool. Because it is information that isn't commercialized. It's public record in my local tool" And: "We don't need to be careful about the information into the tools. Just the information being put out on the app"
  - 2026-11-17. Storage. Carson: "Permits may be stored locally within the website and app." Rows are stored in the app's database. A person starts each refresh.
  - 2026-11-17. Contractor and owner fields. Carson: "We can keep the contractor and owner in the tool. Because it is information that isn't commercialized. It's public record in my local tool" The schema now holds them, in the two stores only, and a role reads them only where the permission rules allow.
  - 2026-11-17. Role rules. Carson: "yes to both, they can see the amounts"; "No door to door, only me or admin take payments"; "We can keep the contractor and owner in the tool. Because it is information that isn't commercialized. It's public record in my local tool" On 2026-11-18, "defaults on all": Owner/Admin and the General contractor record and look up permits, and the Project manager reads them. Each rule is enforced by the server and tested by the task that builds it.
  - 2026-11-18. Constants page. New lines are added to the tables from Carson's answers of 2026-11-17 and 2026-11-18, each quoted on its own line below. The machine-readable block and version 0.5 are unchanged, so no golden fixture is stamped again.
  - 2026-11-17. CLK-10, price-hold days. Carson: "Recommended on all", to the recommendation that "Good for 30 days" is the starting value at quote approval and can be changed each time. Counsel's mark on the line is not cleared.
  - 2026-11-17. MNY-8, live payment links. Carson: "Let's go with Square then". And: "No door to door, only me or admin take payments". The service and its fees are chosen. The switch stays off until Carson opens the account himself.
  - 2026-11-17. Commission. Carson: "For my company commission will be paid as a percentage of each payment that comes through like the deposit or other payments. Commission rates will be 12% of profit for a lead assigned to them or company lead and 20% of profit for leads they find." and "Commission will count towards profits, not costs." The two rates, the basis and the earned moment are set. On 2026-11-18, "defaults on all": no excise deduction before profit, and $0 on a job that loses money. The true-up at closeout is the plan's reading and is marked provisional.
  - 2026-11-18. Permits. Carson: "defaults on all". The two permit gates are the rule, and the permit expiry days and warning days stay unset, so an expiry reads "unknown". The City data is refreshed by a person's button only (Carson, 2026-11-17: "I still want all the permits kept in a tool behind the scenes.").
  - 2026-11-17. Language. Carson: "Yeah we can add a Spanish version." and "Everything stays the same just translated." English and Español, per person. On 2026-11-18, "defaults on all": no checker is named, so the Spanish words stay a draft.
  - 2026-11-17. Storm map and pins. Carson: "Recommended on all", to the recommendations that hail steps are 1 inch and 2 inches plus a wind line at 58 mph, and that the pin warning distance is 15 metres.
  - 2026-11-17. FX14, one case line. Carson: "We can keep the contractor and owner in the tool. Because it is information that isn't commercialized. It's public record in my local tool", and: "We don't need to be careful about the information into the tools. Just the information being put out on the app". The case no longer fails a permit query for asking for those fields; it fails a read that shows them to a role that may not see them. No expected value of any fixture changes.
- Signed plan, ledger and spec edits 35 to 57:
  - 2026-11-17. Sales commissions. Carson: "Salesman earn commission." And: "For my company commission will be paid as a percentage of each payment that comes through like the deposit or other payments. Commission rates will be 12% of profit for a lead assigned to them or company lead and 20% of profit for leads they find." and "Commission will count towards profits, not costs." This reverses the signed plan's line "Excluded: sales commissions". Lender financing stays excluded. The app keeps the record only: no payroll, no money sent, no tax.
  - 2026-11-17. Signed plan, the LP2 rule row. Carson: "We can keep the contractor and owner in the tool. Because it is information that isn't commercialized. It's public record in my local tool", and: "We don't need to be careful about the information into the tools. Just the information being put out on the app".
  - 2026-11-17. Signed plan, section 5. Carson: "We can keep the contractor and owner in the tool. Because it is information that isn't commercialized. It's public record in my local tool" "No owner enrichment" is replaced: the owner on record is kept and shown by role. No targeting by owner occupancy, no private contact data and no autonomous outreach, as before.
  - 2026-11-17. Signed plan, section 6, privacy. Carson: "We can keep the contractor and owner in the tool. Because it is information that isn't commercialized. It's public record in my local tool"
  - 2026-11-17. Signed plan, LP1. Carson: "yes, add the look up button"
  - 2026-11-17. Signed plan, section 6, fields. Carson: "We don't need to be careful about the information into the tools. Just the information being put out on the app"
  - 2026-11-17. Signed plan, section 6, access. Carson: "Permits may be stored locally within the website and app." And: "I still want all the permits kept in a tool behind the scenes. So we can pull the data of history for each roof."
  - 2026-11-17. Signed plan, section 6, a dated note. Carson: "I still want all the permits kept in a tool behind the scenes. So we can pull the data of history for each roof." LP2 is read from the app's permit store. The signed rows on §2 row 29, Dec. 9 and LP2 keep their text, and the note says which holds. On 2026-11-18, Carson: "We dont need to worry about the city until selling to customers"
  - 2026-11-17. Source-rights ledger, City property layers. Carson: "We can keep the contractor and owner in the tool. Because it is information that isn't commercialized. It's public record in my local tool"
  - 2026-11-17. Source-rights ledger, City permits. Carson: "We can keep the contractor and owner in the tool. Because it is information that isn't commercialized. It's public record in my local tool"
  - 2026-11-17. The offline matrix, three dated rows. Carson: "Recommended on all", to these two points as they were put to him: "Door results save on the phone with no signal and send later." and "The sales phone shows today's appointments, addresses, contacts and notes offline, with no price stored." And the same day, to the point that an approved quote the salesman has opened stays readable offline with its price: "6. yes." Offline is no longer crew-only for these three uses. Offline writes stay append-only, and every crew row is unchanged.
  - 2026-11-17. Role rules for offline use, claim details and job files. Carson: "Recommended on all", and on the approved quote offline: "6. yes." Who opens a Supplier file is the planning session's reading (Owner/Admin, and the General contractor only for a file he added), because the money rule shows the Project manager no cost.
  - 2026-11-17. Signed plan, a dated note on offline use. Carson: "Recommended on all" and "6. yes." The signed lines that say offline is crew-only keep their text, and the note says which holds.
  - 2026-11-17. Claim details and job files. Carson: "Recommended on all", to these two points as they were put to him: "Insurance jobs also get the date of loss, the adjuster's name and phone, and the insurer's papers." and "A plain "Add file" on a job for Permit, Insurance, Supplier and Other. The outside measurement report kind waits until the providers' terms are checked." A17's four minimum fields stay the signed minimum. Supplements and check tracking are still not included, and the rule that brings A17's full scope in at three insurance-funded jobs of five is unchanged.
  - 2026-11-17. Owner and contractor fields, six more signed lines. Carson: "We can keep the contractor and owner in the tool. Because it is information that isn't commercialized. It's public record in my local tool", and: "We don't need to be careful about the information into the tools. Just the information being put out on the app". Four lines of the signed plan and two of the B1 slice said that owner names are never requested or kept, that only ten permit fields are kept, or that owner enrichment is excluded. They now say what Carson decided. Contact enrichment, owner-occupancy targeting and autonomous outreach stay excluded.
- The domain and the hosting words, edits 58 to 83:
  - 2026-11-18. The domain. Carson (relayed from his other chat, with his Allow): "Domain: Rooftec uses rooftecstudio.com only. Carson no longer owns therooftec.com. Switch every app.therooftec.com reference in the code and config to rooftecstudio.com (pick the subdomain layout, e.g. app.rooftecstudio.com, and say which). DNS is the existing Route 53 hosted zone for rooftecstudio.com, which has no records yet." The app's one address is app.rooftecstudio.com, for the office, the phones and customer links. The bare domain and www are left unused. It replaces app.therooftec.com, recorded on 2026-11-06 in a line below that keeps its text. No crew had used the app, so no phone's offline storage was tied to the old name. The two User-Agent strings the server sends to public data services now end "(app.rooftecstudio.com)". `BETTER_AUTH_URL` on the server must read https://app.rooftecstudio.com. No DNS record was made.
  - 2026-11-18. Hosting words. Carson, 2026-11-16: "Yes to all four, and CI can skip untouched files" (question 21, edit (a)). 2026-11-17: "I approve." and "We can also have a second outside copy." 2026-11-18 (relayed from his other chat, with his Allow): "Hosting: AWS, not Oracle. Pick is one EC2 t4g.small (ARM, us-east-1) running Rooftec plus its own PostgreSQL + PostGIS via Docker Compose, with Caddy for HTTPS and OpenTofu for infra. Use an instance role for S3 photo upload links instead of stored AWS keys." And his correction the same day: "Correction on region: keep us-east-2 (Ohio), as the plan originally approved. The us-east-1 in my earlier message was a mistake." The lines that named an Oracle Cloud server now name one AWS EC2 server in us-east-2. Photos are kept in a private AWS S3 bucket. The first backup copy goes to an S3 backup bucket through the server's role, and the second goes to a storage account outside AWS. No rule of the photo contract or the backup spec changes: a photo is durable only inside a completed backup. The folder `infra/oracle/` and the lines that name it change in task A52. Nothing was created in AWS, no DNS record was made and nothing was spent.
- Money rule and companies, edits 84 to 87:
  - 2026-11-22. Money rule and companies. Carson: "Go ahead and commit, correct, DeYoung Technologies LLC is my company name for the software, DeYoung Contracting is the subsidiary company for the contracting part." The `CLAUDE.md` "$0 rule" sentence is corrected to the $1,000 cap Carson set on 2026-11-17 ("It is not a rule to keep at $0. If there is an option better that costs money and is worth the value comparably. I will do it. Let's cap costs to $1000 but try to stay around $0"). Rooftec belongs to DeYoung Technologies LLC; DeYoung Contracting is its contracting subsidiary.
- 2026-11-16. Working through the app plan. Carson asked for one final check of the app plan and wrote: "And say whether sessions may work through the 72 tasks without stopping, like the rule I approved." The check approved the plan and answered yes. Sessions work through the tasks of docs/plan/rooftec-app-plan.md in order without stopping for approval between them, as under the rule of 2026-11-06. Each task is still bounded: one pull request, its named stop and its task record. A session stops and asks Carson before anything that costs money; before anything is created, changed or deleted in AWS or in any other account; before a product rule, a golden fixture value, a reference picture or an allowed difference changes without his dated line; when CI is not green on the current head; when the build has used 1,500 billed CI minutes in a billing month; when a session-start check fails; and while the release freeze applies. A51 does not start while docs/plan/open-items.md has a line. A53b, A54 and A55 start only on Carson's word. CLAUDE.md is edited only on Carson's own yes.
- 2026-11-16 and 2026-11-17. Question 18, first part: the six recorded values and real prices. Carson, 2026-11-16: "yes, keep those as a default". 2026-11-17: "pull real prices from the artifact Roof Studio lab and roof layer Studio that we have already organized and pulled into." And on the options put to him: "Option 1 for the prices". The six recorded values the design shows (PRC-1, PRC-2, LAB-1, LAB-2, LAB-3 and MAT-2) stay the defaults, and in the pinned design each figure that carries a constant ID equals its value in `docs/spec/constants.md` exactly. Every other figure in the pinned design is sample data: a rate, cost or price without a constant ID never equals a value in `constants.md`. The design shows real store prices under neutral names. Git holds no supplier cost: the pinned copy carries sample figures in their place, and real prices live only on the canvas and in the live app's database, through the price import, whose file is never committed. The rule in `CLAUDE.md` that git holds no supplier cost stands unchanged.
- 2026-11-16, Carson: "Yes to all four, and CI can skip untouched files." Edits (a) to (d) of question 21 are approved, each made by the task that owns it, and CI may skip a job on a pull request when none of that job's files changed (question 26(b)).
- 2026-11-16. Carson's answers of that day are recorded in the decision register: his first message word for word with its mapping (part A), his answers to the final check's questions with their mapping (part A), his later messages of the same day on the staff emails, the domain and AWS (part A), and the decisions record with the role table and the T15 decisions and their dated lines (part B). Each T15 line is written to `CHANGELOG.md` by the task that lands its fixture (A9 to A12a).
- 2026-11-17. Carson's answers to the list of 38 questions are recorded word for word in the decision register, with the mapping line for each (part A) and the decisions and dated lines they cause (part B, section 11). Among them, three lines A1a writes:
  - Carson: "23.yes  24. Yes. 25. Yes. 26.yes 27.yes" Yes to the live map (question 12), the four symbols as read (13), the reference pictures (20), the canvas plan's 14 questions (22), and companies and teams (23).
  - Carson: "28.yes. We are working on it with the artifacts." The 3D model (question 27): the app shows the design's first-use state until a real model exists.
  - Carson: "30. I understand" Question 1: the new screens are built on the existing engine.
  - Quoting (question 24): the decision register quotes Carson's messages word for word, as his answer to item 29 allows. Every other repository file names no model and says "the advisor Carson named" and "the final check Carson asked for".
- 2026-11-17, Carson: "recommended on everything". The mapping of this answer to each open question is recorded in the decision register (part C, with part A's mapping lines). No line is added to the layout list of `CLAUDE.md` (question 37, default); an edit to that file needs Carson's own yes. His phone and email stay in the pinned design as the company's printed contact and can be changed in Settings (question 50, default). A recommended answer gives no permission to spend money and supplies no fact only Carson knows.
- 2026-11-17 to 2026-11-22. Carson's rounds 5 to 35 are recorded word for word in the decision register, each with its reading (part A). Rows W1 to W62 and the rows of the thirty-first round are in part C. Each rule-file edit these rounds need has its own dated line in the A1a entry of `CHANGELOG.md` (edits 1 to 87). The canvas-only rounds, 33 (2026-11-21) and 34 (2026-11-22), are recorded briefly as design decisions (part D).
- 2026-11-22. Carson: "I confirm all 3 are correct." The three points of the A1a part 1 report are confirmed: "correct" in round 35 was his yes to changing the `CLAUDE.md` "$0 rule" sentence to the $1,000 cap, so edits 85 and 86 stay; the $1,000 cap is a total until there are testers and revenue, not a monthly figure; and his phone, Gmail address and street address stay in the private repository, inside his quoted messages in the decision register and in the recorded plan, where they print as the company's contact (question 50). Recorded in the decision register, part A, thirty-sixth round.
- 2026-11-24. Carson: "Go ahead and push" and "And go ahead and merge whatever you think needs to be merged". The A1a branch is pushed to GitHub unmerged, and draft pull request 33 runs CI on it; later A1a commits go to the same branch. Merging is left to the session's judgment, inside the rule that a session merges its own pull request only when CI is green on the current head. Nothing was merged on 2026-11-24: A1a still had part 2 and the canvas pin to do, and the only other open pull request (31) is marked "WIP, do not merge" and comes from another session. Then: "Okay, keep going with everything." The planned order goes on with no stop for approval between steps. Recorded in the decision register, part A, thirty-seventh round.
- The ten fixture sign-off lines of 2026-11-17, from `docs/reference/fixture-signoff-2026-11-17.md`, section 4:
  - 2026-11-17, signed by the advisor Carson named as Carson delegated: `fixtures/golden/fx06-warning-only.json` (FX06 on draft quotes) is golden with its expected values unchanged: labor known $1,500.00 and incomplete, cash base known part $9,250.00, insurance base known part $10,500.00, the direct-rate total unknown, shingles unknown while QTY-3 is unset, and no acknowledgment key anywhere. Stamped constants 0.5.
  - 2026-11-17, signed by the advisor Carson named as Carson delegated: `fixtures/golden/hip-dormer.json` (hip plus dormer, S30) is golden with its expected values unchanged: priced sections A, B, C and G with the low-slope porch listed as work not included; squares 21.46, 0.96, 1.40 and 5.56; slope factors 1.1180, 1.2500, 1.0308 and 1.0541; labor known $2,842.00 and incomplete because the 9/12 dormer waits on LAB-4; billable 29.38 squares; cash base known part $10,870.60 and insurance base known part $12,339.60 with the total unknown while PRC-3 is unset. Part of this sign-off: a footprint area times its slope factor is cut to the whole square foot and never rounded up (QTY-1), and the 3.00/12 slope factor is 1.0308.
  - 2026-11-17, signed by the advisor Carson named as Carson delegated: `fixtures/golden/two-mode.json` (two-mode entry, S29) is golden with its expected values unchanged: 1,240 sq ft on the roof against a 1,136.00 sq ft footprint at 5.00/12 gives 1,230.67 sq ft from the footprint, a 9.33 sq ft (0.75%) difference and agreement unknown while QTY-6 is unset; the two boundary cases give 13.00 sq ft (1.00%) and -37.00 sq ft (2.96%). Part of this sign-off: the tolerances in the file are test inputs and QTY-6 stays unset; a difference exactly at a tolerance agrees; the percent is taken of the area measured on the roof.
  - 2026-11-17, signed by the advisor Carson named as Carson delegated: `fixtures/golden/stale-price.json` (a stale price is flagged; a missing price is unknown) is golden with its ten scenarios unchanged: current at 719 and 720 hours and stale at 721 hours against a test threshold of 720 hours; freshness unknown, never current, while MAT-7 is unset; a hand mark makes a price stale until a newer price is entered; an older price never clears a newer mark; a failed refresh changes only the attempt time; an unavailable or missing price leaves the extended cost unknown, never $0. Part of this sign-off: the 720-hour threshold and the $50.00, $51.00 and $52.00 prices are test inputs, MAT-7 stays unset, and a price is stale when its age is greater than the threshold.
  - 2026-11-17, signed by the advisor Carson named as Carson delegated: `fixtures/golden/fx06-finalized.json` (FX06 on finalized quotes) is golden with its expected values unchanged: on the roof of `fx06-warning-only.json` a direct-rate version is prepared with its total unknown and cannot be approved (409, total_unknown); a typed final price of $12,500.00 (PRC-11) is approved with no acknowledgment; each version keeps the draft's ten warning codes plus its own; the customer document prints no warning text. Part of this sign-off: the $12,500.00 is a test input.
  - 2026-11-17, signed by the advisor Carson named as Carson delegated: `fixtures/golden/fx07-version-chain.json` (FX07 for the quote and its document hash) is golden with its expected values unchanged: version 1 is direct-rate cash on 25.00 squares, $9,250.00 ($10,500.00 on the insurance basis); after an area correction, an eave correction, a new shingle price and a pitch change the live draft is 26.00 squares, $9,620.00 cash and $10,920.00 insurance, while version 1 stays $9,250.00. Part of this sign-off: the 30 price-hold days, the 72-hour stale threshold, the 10% waste and the $71.37, $73.19 and $99.47 prices are test inputs under the settings name synthetic-fx07; CLK-10, MAT-7 and QTY-3 stay unset.
  - 2026-11-17, signed by the advisor Carson named as Carson delegated: `fixtures/golden/s31-holiday-clocks.json` (holiday clocks, S31) is golden with its expected values unchanged, on constants 0.5 and rules pack 0.1 (SHA-256 642e0854…9484): the primary vector S31-V1, signed Friday 2027-05-28 at 5:00 p.m. CDT before Memorial Day, gives the SD window ending 2027-05-31T22:00:00Z and the FTC window ending 2027-06-03T05:00:00Z, with the hold unknown while CLK-6 is unset; also S31-N1, S31-V2 to S31-V13, S31-M1 and the refund vector S31-R1 (received 2027-06-01, due by 2027-06-12). The acceptance-pack "Holiday clocks" row may now name S31-V1. Part of this sign-off: this is Carson's sign-off of the arithmetic under rules pack 0.1; counsel still confirms the rules and signs a pack before any clock is used with a customer, and the 48-hour mail grace is a test input, so CLK-6 stays unset.
  - 2026-11-17, signed by the advisor Carson named as Carson delegated: `fixtures/golden/fx15-communications.json` (FX15, cases a1 to a5, b1 to b4, c1 to c3, d1, d2, e1 to e5 and f1 to f6) is golden with its expected outcomes unchanged: a send is suppressed when approval is revoked after queueing; a duplicate completion counts once; a simulated message is labelled, carries no link and satisfies no gate; a reminder stays a draft until Owner/Admin review; opted-out recipients and reminders for cancelled or paid items are suppressed; an expired, revoked, wrong-audience or closed link is denied. Part of this sign-off: the in-person channel in case e5 is a test input and fixes no rule about how money documents may be sent.
  - 2026-11-17, signed by the advisor Carson named as Carson delegated: `fixtures/golden/fx09-installments.json` (FX09-a1 to a4, b1, c1, c2, d1 to d3, e1, f1, f2 and g1, and FX10-m1 and m2) is golden with its expected values unchanged: a plan of $3,000 + $3,000 + $4,000 is accepted on a $10,000 contract and plans one cent under or over are refused; $3,000 settled less a $500 refund is $2,500 net with $7,500 outstanding; a replay adds nothing; pending, failed, simulated and mortgage-held rows never count as collected; a full reversal returns collected to $0; with the test cap on, the cap is $1,000 and a $3,000 deposit is refused; $11,200 less $6,500 collected leaves $4,700, which is not a receivable until invoiced. Case FX09-e2 is recorded as not run in this file. Part of this sign-off: the deposit rules are test inputs and MNY-7 stays unset; "10%, at most $1,000" is read as the lesser of the two; a reversal takes back all that remains of a payment, and a partial return is entered as a refund.
  - 2026-11-17, signed by the advisor Carson named as Carson delegated: `fixtures/golden/t14-named-cases.json` is golden with its expected values unchanged: T14-LIEN-1, a last contractor work day of 2027-06-03 plus 120 days is 2027-10-01, and the deadline is unknown while CLK-9 is unset in the machine-readable block or when the date falls past the holiday table; T14-PROG-1, a $9,250.00 contract at 10% and 40% cumulative splits into $925.00, $2,775.00 and $5,550.00, with $2,775.00 due after the $925.00 deposit. Case T14-CPA-1 is recorded as not run in this file. Part of this sign-off: the cumulative-percent split is a test input and MNY-7 stays unset.
- 2026-11-17. The acceptance pack's "Holiday clocks" row names S31-V1, and open item 16 of `docs/spec/c-asphalt.md` is closed, as the sign-off of `fixtures/golden/s31-holiday-clocks.json` allows. Counsel still confirms the rules before any clock is used with a customer.
- The canvas pin and Carson's decision, 2026-11-25:
  - 2026-11-25. Carson chose "Pin now, build app". The design is pinned today as it stands after the second pass, without the canvas sweep I1, and the open canvas gaps the sweep would have closed are listed in `docs/plan/open-items.md`. Pull request 33 merges when CI is green on its head, and Stage 1 of the app plan starts the same day. Each gap is fixed in the real screen, by the task that builds that screen. Recorded in the decision register, part A, thirty-eighth round.
  - 2026-11-25. The canvas pin. `design/canvas/v1/` holds the 28 boards, the shell template and `canvas.json` from the canvas, the canvas's design tokens `DESIGN.md` copied byte for byte, the pin note `README.md`, `sample-figures.json` and `SHA256SUMS`, which gives the SHA-256 of each of the other 33 files. Every supplier price field, and every figure worked out from one, holds its sample figure from `sample-figures.json`, put in place by key (app plan 1.3, rule 2): 30 figures changed in each of the 29 design files, 870 in all, and the shared sample block is byte-identical in all 29 after the swap. The Pricebook's import preview (`pgImpFile`, in that page's own logic) holds sample figures too, by key from the `importPreview` rows of `sample-figures.json`: 6 figures changed, 876 in all (fix of the same day; the first run had left the canvas's six). The real figures stay out of git: the search at pin time, run from outside the repository, found no figure of the price map or the import file and no store, brand or product name in the 34 pinned files, the store price file's catalogue prices (added on review) match no sample figure of its own kind and store; any match with a catalogue figure of another kind is by chance and is not described, and an invented sample figure that equalled one was replaced on review by a new invented figure that equals none, and with a near-match tolerance (within 5 percent of the real price of the figure's own line and store) it finds none next to a product id. The Pricebook's prices note and price label in the shared block (`PRICEBOOK.entered` and `PRICEBOOK.captured`), which named the stores' online listings and a capture date, hold the sample note and label of `sample-figures.json` (`pricebookNotes`), put in place by key (fix of the same day), and two code comments that called the prices store listings now say they are sample figures. The open canvas gaps include four lines on the words in the pages' own logic and markup that still call a sample price a store listing, which the pin leaves as the canvas has them, and six known design faults from before A1a. Two makers' hashes that are brands of the store price file left the maker list of `tests/unit/a1a-records.test.ts` (fix of the same day). Pull request 33 keeps the pin, over the size rule's "about 30" hand-written files (41) by Carson's choice of the same day. The design tool's own runtime script is not copied.

### F. The map toolbar: Carson's answers of 2026-11-28

Asked with the build spec `docs/plan/map-toolbar-spec.md` §13; his answers are the options he picked, quoted as shown to him.

- 2026-11-28. The map toolbar, the engine (map-toolbar-spec.md §13, decision 1). Carson chose "GeoLibre's parts (Recommended)", to the question whether GeoLibre's MIT parts on Rooftec's MapLibre map is what "use geolibre instead of maplibre" meant. The toolbar is option 5: GeoLibre's MIT modules copied with their notice (side lengths, lasso shapes with Shift and Alt, heading, heatmap and cluster paint, the key guard, the pack-protocol pattern) onto Rooftec's MapLibre map, with Rooftec's rail and the pinned wording. G1 is unchanged and CLAUDE.md is not edited; the optional G1 note was not asked for.
- 2026-11-28. The map toolbar, the words and the allowed differences (decisions 2 and 3). Carson chose "Yes to both (Recommended)": the toolbar is built with the Proposed wording of the spec (§2.2 O16 to O20, §3 K5, §4.2 T17 to T22, §5.4 S1 to S4, §6.2 C1 to C7), and his dated allowed-differences line covers the rail and its panels inside the map box, plus the additions outside it that decision 2 (a) names: the Storms-tab date picker, "Storm days on the map (pick several)" and the storm filter (S1, S2, S4); the two new Layers rows (O16, O17); the new Map key and Storm key entries (K5); the drawn-shape hand-off into Canvass "Select by" (C1); the count line in the territory dialog (C2); and the status-line note at the edge of the stored storm area (§5.3). They fold into design v2 at the next pin. The list file `tests/visual/allowed-differences.md` does not exist yet; A41, which creates it, copies this line into it beside the credit line of 2026-11-17.
- 2026-11-28. The map toolbar, Draft 1's Maps section (decision 4). Carson chose "Real map, no fake customers (Recommended)": "Real streets, the 90,313 real building dots in one gray, the real July 9, 2025 hail day with its radar bands, and an aerial photo sample. The sample customers stay in the list only, so none is pinned on a real house." That is D-B without sample data on real houses, with the aerial sample (option A, one file of 15 MB or less, draft only), the 2025-07-09 radar crop packed, and the real day listed under its own date as a labelled sample day. Packed map data is built into a git-ignored folder and never committed.
- 2026-11-28. The map toolbar, the measure tools (decision 5). Carson chose "Yes, with side lengths (Recommended)": the §7 M3 wording as written ("Map estimate, flat, from the map: not a roof measurement, and never on a customer document."; feet, square feet, miles and acres, never squares; never stored), with side lengths on measured areas and drawn territories and a heading on measured distances. A map estimate is not saved to a note for now (M4).
- 2026-11-28. Carson: "You don't need to ask for my permission. I give you permission for everything right now". Read as his yes to the spec's recommended answer wherever a question was still open, so decisions 6 to 12 of map-toolbar-spec.md §13 take their recommended answers, each changeable by Carson at any time:
  - 6: (a), as proposed, with the heatmap guard (the latest 48 hours left out; a cell shown only where at least two people knocked in the period).
  - 7: (a), USA Structures stays the building index; the canvass CSV carries the exact CC BY line under a dated word-list exemption for that file (i).
  - 8: (a) for both: one storm day on the map by default with several as an opt-in; the pinned no-permit sentence stays, and A41's test is read as "never claims no work".
  - 9: (a), every wind report shows as a W point, "speed unknown" where the source gives UNK; reports of 58 mph and over carry the mark (STM-3).
  - 10: (a), as recommended: keep the 2 size-unknown points; the day comes back after "Any size"; at 1.75 the watched line, rings and link hide when no hail point shows; Do not knock hides for the General contractor only while he cannot record door results; assign lists warn, never block; a removed person's territories and building assignments move to the taker, and history stays as it was; constants.md gains rows for the watched-address alert, the distance 3 km and the smallest hail size unset (no size filter), when the task that reads them is built.
  - 11: (a) now, the map failure panel; (b), a self-hosted regional extract on the AWS host, before go-live, with its cost put to Carson then.
  - 12: (a), no GIS workbench now.

### G. Pins by pipeline stage, real data and opportunity leads: Carson's words of 2026-11-29

- 2026-11-29. Carson: "I want the pins to be colored like they are labeled in the pipeline and what stage we are on with that current address. And when this storm reports at each specific coordinates above each specific address it will show up and add to the opportunity leads. And company leads like phone calls or website leads or leads from ads or from canvassing or referrals or word of mouth will fall under leads. And the rest will be tracked by the pipeline progress for each specific project."
- 2026-11-29. Real data (this changes decision 4 of part F). Carson: "I want real data on there. Its private so it dont worry about real data in any more future rules until we do final audits at the end of the build when we are about to post the app online." Read as: the private draft may show real data, real addresses and real customers among them, and later tasks are not held back by real-data rules until the final audits before the app is posted online. Unchanged by this line: no secrets or credentials anywhere, and packed or real data stays out of git (CLAUDE.md's git guardrail; it is not reopened here). The final audits before going online review every real-data rule.
- 2026-11-29. Opportunity leads. Carson: "That is why it is called opportunity lead. Because its an opportunity for a lead. And it isn't a full lead yet." A storm report or radar estimate over an address makes an **opportunity lead**: an opportunity for a lead, not a full lead and not proof of damage. Company leads (phone calls, website, ads, canvassing, referrals, word of mouth) are **leads**. Everything after a lead is tracked by each project's pipeline stage.
- 2026-11-29. Carson's answers to the pins and opportunity-lead questions (each the recommended option, quoted as shown to him):
  - Pins: "App's jobs on real houses (Recommended)". Each job in the app's Pipeline and Index (P-1032 to P-1047) is pinned on a real Sioux Falls house at or near its address, coloured by its pipeline step; an address not found gets a marked approximate spot. Real customers replace them as they are added.
  - Storm opportunities: "Automatic per storm day (Recommended)". When a storm day is stored, every building within 1 km of a hail report of 1 in or more, a wind report of 58 mph or more, or radar hail of 1 in or more becomes an opportunity lead. Do-not-knock buildings and open jobs are skipped. A person files any of them as a full lead.
  - Leads: "Straight into Leads (Recommended)". Phone calls, website, ads, canvassing, referrals and word of mouth each start as a full Lead with its source; Opportunity Leads hold only storm opportunities. The sources Ad, Word of mouth, Canvass and Storm opportunity are added.
  - Upload: "Yes, it's private (Recommended)". Real job data may go into the private Draft 1 artifact, and still never into git.
- 2026-11-29. Storm history depth. Carson: "I am okay with the history being only til 2020. We don't have to beat them in the weather history. Because we have permit history and they don't". Radar hail history stays from Oct 14, 2020 (the pinned "Radar history starts Oct 14, 2020; before that, reports only."); no older radar archive (such as the IEM MESH grids from about August 2019) is added. The edge over HailTrace is the City permit history. The spec sentence that no public grids exist before October 2020 is to be reworded to say Rooftec's radar history starts then, since older public grids do exist.
- 2026-11-29. The Maps page layout. Carson, with a screenshot of Draft 1's Maps board and a hand-drawn line just right of the left navigation: "I want the map to take up all of the background to roughly the right of the line. I drew it by hand so it's not perfect but I want it to the right of the line. And then I want you to rearrange the maps tabs specific buttons." Read as: on the Maps page the live map fills the whole area right of the navigation column, from the top to the bottom of the window, and the page's own parts (search, the Properties and Storms list, the map buttons, the keys) sit over it; the Maps page's own buttons are rearranged for that layout. This is newer than the pinned Maps board's layout and governs it for the Maps page.
- 2026-11-30. Carson's answers to the three open calls (sent from another of his chats):
  - The map's opening view: "I want to map to default open to a specific distance from your location. Or if you don't allow location on the device. The location of the company." The Maps page opens at a set distance around the device's location, and at the company's location when location is not allowed. The distance itself is not named yet; it gets a constants.md row (unset until Carson gives a value, with the build's default stated as Proposed).
  - Commission on a filed storm opportunity (D11): "It's the same as a canvassing lead. Company leads will be less." A storm opportunity a rep files counts like a lead he found canvassing (COM-4, 20% of profit); company leads stay at the lower company rate (COM-3, 12%).
  - Icons: keep the Rooftec design's existing icons, not Apple's SF Symbols.
- 2026-11-30. The opening distance. Carson: "I want the distance to be the same as Google Maps". The map opens around the device's location at the zoom Google Maps uses when it shows "your location": about zoom 15, a few blocks across (roughly 1 to 2 km on a phone screen; Google does not publish the number, so it is matched by eye and stays adjustable (unchecked)). The company's location, when location is not allowed, opens at the same zoom.

### H. A32 customer documents: the dated lines written before the templates (2026-12-10)

Written by A32b before it built a template (plan 1.4e; A32's dated-lines rule). Each line is also in `docs/changes/2026-12-10-A32b.md`, which carries the split and the checks.

- 2026-12-10. The split: 38 template files (19 switched-on kinds, English and Spanish) pass the 30-file rule of plan 4.1. A32b (the English wording and the renderer) goes first, A32c (the Spanish wording versions) next, then A32 (the engine and the screen, after A31a). The task count goes from 72 to 74.
- 2026-12-10. Question 43: the drafts are the templates for practice mode; "pending counsel" prints once in the footer and never inside a statutory form; the draft wins over the engine's old wording from A32 on.
- 2026-12-10. 1.4e: two notice forms (door-to-door on every agreement; storm-damage when the work repairs storm damage, insurance pays any part, or either answer is unknown), and SDCL 37-24-5.4 cited beside 16 CFR 429.1.
- 2026-12-10. 1.4e, rule 3: the statute text was read again on 2026-12-10 and saved in `docs/reference/legal/statutes/`; a test allows only the two named differences in the door-to-door form ("YOUR RESIDENCE"; "OR SEND A TELEGRAM").
- 2026-12-10. Question 45, Path B: no emergency authorization is issued; D12 gets no template.
- 2026-12-10. Question 47: a change order stays a practice copy.
- 2026-12-10. Question 48: the excise sentence prints under each total on the quote, agreement, change order and invoice, for the accountant to confirm.
- 2026-12-10. Question 55: the Owner or an Admin signs the certificate of completion for the company.
- 2026-12-10. Question 56: "license" and "color" print; the selection sheet is titled "Material and Color Selection Sheet"; a test fails on "licence" or "colour" outside a statute's own words.
- 2026-12-10. Question 57: the proposals REVIEW.md section 11 lists as applied are taken on practice-mode papers; the crew's warranty to the company and the ten-year keep time stay held.
- 2026-12-10. Question 54 and 1.4j: the party line and signature block come from the company's legal settings; no template carries "doing business as".
- 2026-12-10. Not switched on, no template: the adjustment invoice, D18, D22, D06 part 2, the app-sent part of D11, D23 and D12.
- 2026-12-10. Spanish papers (rows W38, W40, W59; 1.4h): written at $0 in A32c as stored wording versions with fingerprints, in practice mode with "pending counsel"; no paid translation.
- 2026-12-10. A32b readings for Carson to overrule: the D11 drafting note "(counsel to confirm, header note, item 6)" prints as the pending-counsel mark instead; the D06 work order and D21 reminders keep their drafts' footers; the D14 office record stays off the customer letter; the D02 emergency sentence stays while Path B is in effect (A32 passes every emergency flag as false); D17 is one kind with two parts.
- 2026-12-10. 16 CFR 701.3 was read again on 2026-12-10 and saved; the warranty's three quoted sentences are compared with it word for word.
- 2026-12-10. A32c: the Spanish statutory forms and bold statements are translated in full, with the State's caption kept beside the Spanish one ("AVISO DE CANCELACIÓN (NOTICE OF CANCELLATION)"); the word-for-word statute test covers English only, and the Spanish forms are for counsel to confirm. A Spanish version records the day it was translated and no approval date. Word choices for counsel: "garantía real", "instrumento negociable", "pagaré", "tarifa de reposición", "nuestro estimado", "tapajuntas (flashing)", "entablado", "lista de pendientes". The approved English oral script (D09) names "Carson"; the Spanish keeps it until Carson's dated line moves it to a field. The translation rules are kept in `docs/reference/legal/spanish-translation-rules.md`.
- 2026-12-10. A32 (engine): one permission authority, the route checks; a list or search row shows only when its own route would open. The General contractor is refused the quote, agreement, change-order, invoice, receipt and credit-memo papers by default and reads the work order of a job he is assigned to; a stored Customer amounts (Read) or Payments (Read) grant lifts the refusal for the matching papers (question 34). The certificate, warranty and cancellation notice are held back from Sales, the Project manager and Crew in the list until `permissions.md` names a rule (open item). No migration: the wording version lives in code, and the first task that prints a template records it on that document's own table. Server labels stay plain English, as the other server-sent labels.
- 2026-12-10. Carson: "The estimates and measurements will be coming from my roof layer studio artifact in a form on the server. i am still working on the kinks but you can implement it as a draft 1 on rooftec."
- 2026-12-10. Carson: "just do recommended."
- 2026-12-10. Carson (relayed by the coordinator): "you can pull from its knowledge and base so far to put it into place."
- 2026-12-10. Carson (relayed by the coordinator): "Make sure it's just a copy."
- 2026-12-10. Coordinator, recommended, for Carson to overrule: a confirmed studio total is written as an entered value (typed report total), so it reaches a customer line exactly as a measured value does.
- 2026-12-10. Coordinator, recommended, for Carson to overrule: copy only. blender-suite and blender-skills are read-only; Rooftec keeps a copy inside this repository with a header naming the source, file and commit. No code is copied from blender-suite (no licence file): only field names and units.
- 2026-12-10. A33 split: A33a (agreement rules, engine), A33b (papers from the templates), A33c and A33d (screen parts); task count 74 to 77. A33a's dated lines: the practice-copy gate (question 59, 1.4e, 1.4j); Spanish papers print as practice copies and stay practice copies until a lawyer approves the Spanish wording (W40, W59); unknown storm or insurance answer is yes; an unreadable postmark is honored (question 57); refund on the tenth business day, provisional, with the storm target "not set" until its constant is signed (C2); the override only after both windows (question 53); the General contractor reads without amount and acts on nothing; Sales attach a signed copy on a job they sold (migration 110).

### I. Maps and canvassing port from Storm Atlas (2026-12-10)

Carson's words, word for word, recorded for A41 (Maps) and A42 (Canvass):

- 2026-12-10, Carson: "for the mapping I eventually plan on pulling information we have already from storm atlas my local app."
- 2026-12-10, Carson: "its still a work in progress but the property maps section is the most advanced we have got so far. so implement what you want from that into our plan instead of starting from scratch. It can be for mapping and canvassing."

How it is read (the Maps and Canvass lane, 2026-12-10):
- 2026-12-10. A41 and A42 port from Storm Atlas: the private repository `carson14dy/storm-atlas`, commit `e969d5e`, a code-only snapshot of Storm Atlas commit `6a338b0`. That repository is read only. Rooftec has no submodule, dependency or runtime link to it, and each ported piece names its source file and commit in a header and in a dated line of its task's change note.
- 2026-12-10. Storm Atlas's Python data builders are reference for TypeScript server jobs (pg-boss, started by a person); a builder that must stay Python runs as a separate process after its licence is checked (W9).
- 2026-12-10. The Storm Atlas data import (its hail footprints, stores and archives) is an open item and is not built in A41 or A42. A41's layer seam is typed for it: its descriptors list the sources in part 1, and its read half comes in part 2, where the import plugs in as one more source.
- 2026-12-10. Not ported: the keyless Google tiles in Storm Atlas's basemaps (their terms forbid it), and the two public-building addresses in `montana_points.py`.
- 2026-12-10. A34 split: A34a (payments rules, engine), A34b (papers from the templates), then screen parts. A34a's dated lines: payment notices carry no amount; the money-paper "Send by email" and "Send by text" wait for A38's link kind, and in-person hand-over stays Owner/Admin only; the reminder cadence, cap and hours read "not set" until Carson signs them as constants; the seller's commission answer holds only the allowed fields and the Project manager and General contractor never read it; no payment-service code in the client bundle.
- 2026-12-10. A30 open items, Carson: "just do recommended". Crew record no checklist answers or hidden conditions (no change); Owner/Admin, Sales and the Project manager link existing job photos to inspection records on an open job, refused with 409 after acceptance for a role without `photo.upload` (office upload stays held, open item); Crew do not use the `inspection` photo stage; an Owner-stored Full on Measure may reach the General contractor, default Read; measurements stay accepted after acceptance and the screen shows the locked job as change-order work; the job's order waste feeds the Measure takeoff's order quantities while customer prices keep QTY-3. See docs/changes/2026-12-10-A30-engine.md.
- 2026-12-10. A38a: customer links may carry a change order, the certificate and warranty, and the money papers (invoice, receipt, credit memo); a link shows the stored paper only, answers `not_current` once its paper is superseded or voided, and never lets a change order reach signing; only the Owner or an Admin creates a money-paper link; a Spanish sale's money-paper links wait for A34b; the check payee is the display-name field of draft D15. The A38 screen follows the A32 Document screen, which ports the shared PAGE:DOCS logic.
- 2026-12-10. A41 split under the size rule: part 1, the Maps server (pull request 126); A41b, the live `/maps` page beside the old screens; A41c, the rail's drawing tools, territories, note pins, the several-day storm calendar, opportunity leads and the Dashboard's leads map card. `map.tsx` stays until A42 and `property.tsx` until its writes have a home, so A41's "done when" line is not met until then.
- 2026-12-10. A42 split under the size rule: A42a-1 the canvass rules (W19, W20, the cap test, the roles), A42a-2 the Storm Atlas walk list, A42b the Canvass board, A42c the canvass phone; W10 waits for the first task that files a lead from a door.

Carson's words, word for word, recorded for the Roof Layer Studio intake follow-up (2026-12-10, relayed by the coordinator). The two street addresses are redacted because this repository is public:

- 2026-12-10, Carson: "I don't have any projects in final form there but the [address redacted] home is built and setup and so is the [address redacted] house."
- 2026-12-10, Carson: "Label as Measured."
- 2026-12-10, Carson: "Yes" (the studio and the pipeline should write null, not 0, for an unmeasured line).
- 2026-12-10, Carson: "it's my file so you can copy code"
- 2026-12-10, Carson: "warn it"

How it is read (the studio intake follow-up lane, recommended, 2026-12-10; details in docs/changes/2026-12-10-studio-intake-followup.md):
- 2026-12-10. A confirmed studio line is method `studio_model_total`, label `measured`. Draft-1 `entered` rows stay as they are.
- 2026-12-10. Whole-roof totals stay the imported lines until a studio project is final.
- 2026-12-10. A studio 0 or null is unknown in Rooftec. The studio-side change is a draft pull request on carson14dy/Blender-Suite, for Carson to merge.
- 2026-12-10. Blender-Suite is first-party code. Pure logic may be copied with a header naming its source file and commit; nothing that imports bpy is copied.
- 2026-12-10. The Measurements route saves and warns "may double count the roof area". The studio confirm's 409 stays (open item for Carson).

- 2026-12-10. A42b adds `/canvass` beside the old `/map` Canvass tab. The plan row's "retires `CanvassPanel.tsx`, `CanvassSection.tsx`" is not met until the board gains controls for renaming and reassigning a territory, and `/map` loses its building panel. P-101's sample lines are fixed by a shell re-pin, which is pixel-identical (A42b T0s).
- 2026-12-10. Carson, 2026-12-10, on the four open questions of A29's screen and A30: "1. yes 2.no, he can read it if he wants but cant change some stuff 3. yes 4. yes". (1) Sales log calls, book and change visits and record outcomes on a job that is their own (sold or accountable, `isOwnJob`); the Owner, an Admin and the Project manager keep every job; the General contractor stays refused. The job's `may.logCall` and `may.bookVisit` and the New menu's Log a contact follow it; migration 078 lets the arrived stamp follow the same rule. (2) Typed text is not hidden from the General contractor: he reads call notes, and his lead writes stay refused; no code change. (3) The add-section sheet offers "This total includes waste" for a first area typed from a report: a dated deviation from the design, which has no such box. (4) The Project manager lists the photos of every job and Sales those of a job they own, to link them to inspection records; listing only, no original and no upload. See docs/changes/2026-12-10-carson-answers-a29-a30.md.
- 2026-12-12. A48a part 1 (Reports engine): margin and the CPA export are Owner/Admin only (permit fee and profit; deleted jobs and typed references), receivables and unpaid invoices by age follow payment.read (Owner/Admin by default, a stored Payments Read opens them), the timers follow project.read; the CPA export is a cash ledger (no basis parameter), unsigned cents with a direction column, credit memos as their own rows; margin is unknown while MNY-4 or PRC-5 is unset, a cost is unknown or a cost line is still estimated; invoice age buckets 0–30, 31–60, 61–90, 91+ days. Engine lane readings, for Carson to overrule.
- 2026-12-12. A32 paper: the paper is the stored file's own lines (`pdfLines` over the bytes the file route serves), as the Quote tab shows a stored version; no PDF frame, because every response carries X-Frame-Options DENY (`server/frame-guard.ts:43`). The design's drawn blocks are not rebuilt, so "screen done for every document kind" is not met for the paper region. Proposed by the coordinator.
- 2026-12-12. A32 one read path: `/api/documents/:id` and `/file` use the list's own checks (`storedRows`, `capsOf`, `mayOpenRow`, `heldBack`). No role gains `closeout.read`, `material.read` or `permit.read`; the per-kind routes are unchanged. Proposed by the coordinator.
- 2026-12-12. A32 General contractor: he opens the pick list, work order, inspection report, certificate and warranty, and is refused (403 "gc") on quote, agreement, change order, invoice, receipt and credit memo. `docs/spec/permissions.md` is silent, so the line cites the plan row (Carson, 2026-11-17). Proposed by the coordinator.
- 2026-12-12. A32 work order: lines come from stored `content_json` (pure `workOrderLines`), and the file is rendered on request. The fingerprint is the stored `content_sha256`; its file answer carries no fingerprint header. Proposed by the coordinator.
- 2026-12-12. A32 chip: "Stored" for stored kinds; the pick list and the inspection report (printed on request) show no chip and no fingerprint; "Superseded" and "Preview" are not used. Proposed by the coordinator.
- 2026-12-12. A32 foreign bytes: a job file upload or foreign agreement bytes that are not the app's own text PDF get a download-only panel, served as an attachment; `pdfLines` never reads foreign bytes. Proposed by the coordinator.
- 2026-12-12. A32 refusals: held-back kinds and rows hidden for a non-money reason answer 404, as the list hides them. Crew refused on a money kind get reason "gc" ("This document is for the office and sales."); Sales and the Project manager on payment kinds get "owner"; Sales on an amounts kind on a job not theirs get "own". Proposed by the coordinator.
- 2026-12-12. A32 W34 job files keep their per-kind rule (`mayOpenProjectFile`) in the list, the viewer and the file route. Proposed by the coordinator.
- 2026-12-12. A32 fingerprint headers (`x-rooftec-document-sha256`, `etag`) only for roles that see the fingerprint, and only for stored bytes. Proposed by the coordinator.
- 2026-12-12. A32 route: its own module outside every layout (a bare board); the viewer is read by its own loader. An Overview row carries `documentId` only when the viewer would open that document for the actor. Proposed by the coordinator.
- 2026-12-12. A32 test data: the FX14 test may seed synthetic City owner, mailing and contractor values (`tests/unit/city-no-real-rows.test.ts` allow list), as `a15-sweeps` and `a37` are. Proposed by the coordinator.
- 2026-12-12. A43 screen: brief decisions 1 to 10 (`docs/briefs/a43-pricebook-screen.md`): flags come from the write routes' own checks, per line and per person, and the client never branches on role for a write; reads per tab; the Suppliers tab and the General contractor's add-product and full Suppliers rights are held controls (engine gap); restore on a supplier price clears it to unknown; money is parsed by the exact parser, and an empty field never posts 0; one press is one event (superseded on the key rule by the done-gate line below); import is a preview that saves nothing, then a confirm with the file's fingerprint. Proposed by the coordinator.
- 2026-12-12. A43: GET `/pricebook/costs` is not called; GET `/pricebook` carries the General contractor's supplier prices. Rate rows come from GET `/settings` plus each line's history. Proposed by the coordinator.
- 2026-12-12. A43 standing price: one slot (the Emergency tarp, N18-9), Owner/Admin only, read only when `may.standing`. Recipe tab read-only (no recipe write route). Import entry only with `may.import`. Proposed by the coordinator.
- 2026-12-12. A43 done gate (coordinator): on price entry and add product the body `key` stays the same while the request is unchanged and the server has not answered (a lost reply or a 5xx), and the server replays its first answer, so the price is recorded once; a 4xx answer or a changed request gets a new key; supplier restore and flags mint a key per press behind a busy guard; rate set, rate restore and the standing price take no server key (open item). Seeing a price follows `showsCosts` (new hole `pgSeePrice`), writing follows the server's flags: the Owner viewing as Jaran or a granted Sales sees prices and no controls. LAB-2 and LAB-4 take a plain decimal (`pitchOf`). Screen done is not measured: the pixel gate renders the sample build; the A43 row stays open.
- 2026-12-12. A43 notes: the "state, not price" note shows only for a role that does not see prices (done gate: was "may not price"); an unavailable product's price reads "unknown"; held-control toasts name the reason (viewing as someone else, the role, or not built yet). Proposed by the coordinator.
- 2026-12-12. A43 PG-RATE "Why" field is not drawn (propose false), so no reason is dropped; "pieces" replaces the design's "10 ft pieces" because the live data carries no length (recorded in the parity DIFFERENCES); restore and the stale or unavailable confirmations are page-owned boxes (K6 is not available on this page). Proposed by the coordinator.
- 2026-12-12. A48b (Reports screen): /reports draws the Reports board for the Owner and an Admin; may.reports on /api/me/access decides the board (full, read: the design's Sales board with paperwork dates and every other section "Owner only", none: the permission panel); totals rows only from the server's company-total keys; the W8 counts, door counts, fix log, baseline and review results are off; the legacy logic stays (parity test) and "screen done" waits for A48a part 2. Engine lane readings, for Carson to overrule.
- 2026-12-12. A48a W8 (count reports): quotes accepted of approved per person (current seller, join order) and per source, retired jobs by reason (completed left out), leads and jobs by source (a job is an executed agreement); Owner/Admin only by role; counts only, no ranking. Engine lane readings, for Carson to overrule.
- 2026-12-12. Reports board W8 parts (A48b follow-up): /reports draws leads by source, quotes accepted of approved and retired jobs by reason from the W8 routes for the Owner and an Admin only; a Reports Read makes no count request; the server's rows in its order; all time until a period control exists. Engine lane readings, for Carson to overrule.
- 2026-12-12. A48a part 2 (pilot records, migration 170): paperwork fix log on a Rooftec-signed document (quote, agreement, change order, cancellation notice, execution record) with withdrawals, baseline of five measures (latest current), review results of five figures passed or not (latest per figure current); Owner/Admin only by role; append-only; a fix line blocks a job's purge. Engine lane readings, for Carson to overrule.
- 2026-12-12. Reports board pilot records (A48b follow-up): /reports draws and writes the paperwork fix log, the baseline and the review results through the pilot routes, Owner/Admin only; a Reports Read makes no request; one save key per attempt; no withdraw control (the design draws none). Engine lane readings, for Carson to overrule.
