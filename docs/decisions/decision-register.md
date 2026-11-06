> **Superseded:** the active plan is [docs/plan/rooftec-plan-rev19.md](../plan/rooftec-plan-rev19.md) (revision 19, November 5, 2026).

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
