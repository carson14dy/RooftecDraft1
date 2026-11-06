> **Superseded:** the active plan is [docs/plan/rooftec-plan-rev19.md](plan/rooftec-plan-rev19.md) (revision 19, November 5, 2026).

# Plan v16 review: what to improve and which decisions you can finish

## Verdict

Plan v16 is disciplined. Its guardrails, honesty labels, rights discipline and behavioral exit criteria are the right controls. The five review lenses converge on one weakness: the plan defers what the first build needs. It does not choose a stack, data model, tenancy or authentication, and it does not define the slice that ships when sources are unavailable [PRO-01, PRO-02, ENG-03, ENG-04, ENG-09]. Most of these gaps are Carson's to close now.

The most urgent fix is the repository. carson14dy/SiouxFallsApp is public, and the plan's first task writes property-level evidence into it [PRO-03, LEG-02, OPE-08]. This session kept residential addresses at block level and recorded only parcel identifiers and permit numbers, but the full plan, pricing policy and pilot details are still headed into a public branch. Make it private [ENG-02].

## Decisions you can finish today

Each row is a Decision for Carson. A recommended default appears only where a cited finding supports one. Otherwise it is Carson's call.

| Decision or gap | The choice to make | Recommended default | Unblocks | Finding ids |
|---|---|---|---|---|
| G1 Platform and stack | Approve the Stage B stack, with constraints set first. | Set the constraints now: one responsive web app, one hosted spatial database, hosted auth. The stack panel favors proposal 3 (docs/research/stack-options.md). | Stage B; G11, G12 | PRO-02 |
| G2 Repository visibility | Keep the repo public or make it private. | Make it private before the coverage note is committed. If it stays public, keep addresses, prices and customer data out. | Section 3 task | PRO-03, ENG-02, LEG-02, OPE-08 |
| 1 Who uses the first version | Default roles and the permission matrix. | Use the three baseline names. Owner and Crew in Stage B, Estimator in Stage C, custom roles in Stage D. Permissions are action, resource and scope. | Stage B permissions | PRO-10, ENG-08, FIE-11 |
| 2 Roofing jobs first | The first repair or replacement on a roof system. | Carson's call. PRO-12 uses steep-slope asphalt-shingle replacement as its example. | Stage C scope | PRO-12 |
| 3 Imagery and basemap rights | Which sources may be displayed, measured or traced. | Esri for display only, with no tracing or AI. OpenFreeMap for display with attribution, rendered tiles only. | Stage B map | LEG-05, LEG-06, LEG-08, LEG-09 |
| 4 Data use and rights | The rights ledger gate, and who owns vendor accounts. | Gate Stage B on docs/rights-ledger.md. Store rights as data flags. Carson owns the accounts. | Stage A exit | LEG-01, ENG-14, OPE-13 |
| 5 Measurement sources | Which path runs in Stage C, and the first import format. | Carson's call on format. Field input and typed-in report totals first. Reserve 5 to 10 of his own completed jobs as held-out cases. | Stage C; validation | OPE-09, PRO-12 |
| 6 Missing measurements | The warning presentation (policy is resolved). | An inline warning on the line, plus a summary in the estimate header that cannot be dismissed. | Stage C warning test | FIE-08 |
| 7 Multiple structures | Toggle behavior and drawn-region shape. | A tap toggles a group, and a chip list removes groups. Drawn regions are editable polygons with undo. | Stage C group tests | FIE-09 |
| 8 Screening range | Scope, pitch, formula, and where the range may appear. | Full replacement. Area x slope factor x (1 + waste) x entered $ per square, with no shipped defaults. Never on customer outputs. | Stage B range | PRO-11, OPE-04 |
| 9 Roof age and storm evidence | Evidence order, and how storm history is used. | Carson's call on order. Roof History stays "rights unresolved" until the City answers. No weather data in Stages B or C. | Roof History; Stage D | PRO-08 |
| 10 Corrections and versions | Who edits measurements, and when accepted versions change. | Versioned estimates. Accepted versions are immutable. Manual overrides survive an AI rerun. | Stage C quote | ENG-07 |
| 11 Material calculations | The recipe for the first system. | Carson's call. Waste and coverage come from the chosen products. | Stage C costing | PRO-13 (input) |
| 12 Labor | Labor rates by pitch tier, story and tear-off. | Carson's own rates only, with no local averages. | Stage C costing | PRO-13 (input) |
| 13 Prices | Stale-price threshold, and how a missing price shows. | Carson's call on both. Seed starter templates from the pilot pricebook. | Starter templates | PRO-13 |
| 14 Selling price and profit | Markup or margin label, overhead method, and who sees cost. | Carson's call on the first two. Cost visibility follows row 1. Customer outputs follow section 5. | Customer outputs | PRO-14 |
| 15 Quote and change approval | Approval rule, e-sign, and cancellation window. | Storm and insurance contracts carry the SDCL 37-24-51 disclosure and detachable cancellation notice. In-home sales carry the FTC cooling-off notice. The workflow holds material orders and dispatch while the 72-hour cancellation window is open. Attorney approves wording. | Agreement templates | LEG-12 |
| 16 Payments | Deposit policy, sandbox processor, and v1 reminders. | Store processor tokens only. Funds settle to the contractor's own merchant account. LLM steps stay advisory. | Payment path | LEG-13, ENG-12 |
| 17 Installation readiness | The readiness checklist and sign-off. | Carson's call. Use the eight stage sections in G13. | Installation gate | none (see G13) |
| 18 Inspection and closeout | Required versus conditional evidence per stage. | Carson's call. Photo provenance is in G17. | Closeout records | none (see G17) |
| 19 Leads and projects | How a lead, a project and a property relate. | A lead is a stage-1 project. "New lead" and "+ Project" are one action. | Leads screen | none (see G13) |
| 20 Offline and field actions | Which field actions work offline, and device policy. | Carson decides crew device ownership. Lost devices are revoked server-side. Photo and offline scope is in G17. | Field tests | OPE-12 |
| 21 Screens | Third tab, panel behavior, touch and contrast rules. | Overview and Roof History in Stage B; Measurements in Stage C. 48 dp targets. 4.5:1 text and 3:1 controls. Footprint stays visible. | Screen build | FIE-07, FIE-01, FIE-02, FIE-06 |
| 22 Project 3D | What 3D does first, and when. | Stage B is 2D only. 3D follows Stage C (see G15). | Stage B scope | none (see G15) |
| 23 Solar | Whether solar is in the pilot. | Out of scope until after Stage F, so roofing works alone (see G16). | Stage E sequencing | none (see G16) |
| 24 Readiness and affordability | Pilot users, property pool, season, ceilings, and data loss. | A monthly model-spend ceiling. Categories 2 and 3 at $0 until a test is approved. Caps per task and per week of review time. | Stage F go or no-go | OPE-01, OPE-02, OPE-11, FIE-13 |
| G3 Approved mock | The mock and its coverage statement, under docs/design/. | Add the mock now. Anything Stage B needs beyond it goes through the screenshot checkpoint. | Stage B UI | OPE-14, FIE-05 |
| G4 Publisher contact | Which publishers may be asked which questions. | Authorize one written City GIS inquiry, with notes to county offices. Decide on a free developer account for Esri and OpenFreeMap. | Rights ledger | PRO-04, LEG-03 |
| G7 Task approval and records | Where task approvals and records live. | One record per task: model, cost, wall-clock time, waiting hours, checks, defects. Backfill the section 3 investigation as task 1. | Task comparison | OPE-03 |
| G8 Company identity and jurisdiction | Legal identity, license held, and service area. | Carson's call. Inputs are in section 3. | Pricing, permits, tax | none (see section 3) |
| G9 Customer records | Retention period, export rights, and consent wording source. | Lock the field list now and add per-channel consent flags. Retention is Carson's call, with attorney review. | Stage B schema | LEG-10 |
| G10 Tax treatment | Tax lines on estimates. | Excise tax as a separate line on gross receipts, with a configurable rate. The CPA enters rates. | Estimate schema | LEG-14 |
| G11 Authentication | Sign-in and session model. | Invite-only membership. MFA for owner and admin. Server-side session revocation. | Stage B permissions | ENG-09 |
| G12 Tenancy | Single-company or multi-company keying. | company_id on every company-owned table from the first migration. One company row in the pilot. | Schema | ENG-03 |
| G13 Entity model | Property, structure, roof section, project and stage model. | Property owns Structures and RoofSections. Parcels and permits attach as identity rows. A Project owns the eight stages. | Stage B folder and map | ENG-04, ENG-05, ENG-06, PRO-09 |
| G14 Address search | Whether address search is in Stage B. | Yes. Choose the geocoder after a terms check. Show the address with a loading state at once. | Selection flow | FIE-10 |
| G15 Stage B1 slice | What ships when public sources are unavailable. | B1: basemap search, contractor-entered Overview and Roof History, range always unavailable with a reason, 2D only. B2 adds sourced panels. | Stage B start | PRO-01, PRO-05, PRO-07, FIE-14 |
| G16 Pilot operating mode | Parallel run or replacement, and the job count that gates Stages D and E. | A parallel run. N real jobs before Stage D or E; Carson sets N. Carson approves corrections. Stage E moves after F. | Stage D and E sequencing | PRO-06, OPE-06, OPE-10 |
| G17 Photo capture and offline | The photo contract, and how much of the crew view works offline. | Save photos on the device before any upload. Show queued, failed or synced. Offline scope is Carson's call. | Stage B and C tests | FIE-03, FIE-12, FIE-04, ENG-11, PRO-15 |
| G18 Audit, backups and export | Acceptable data loss, audit scope, and restore tests. | Append-only audit from Stage B. Daily encrypted backups and a restore drill before real customer data. 24 hours and one business day are reasonable defaults. | Stage B exit | ENG-10, OPE-05 |

G5 (Beacon viewing) and G6 (own forms) have no kept finding. G5 waits on the pending county results.

## Decisions that need your inputs

Only Carson can supply these. Keep them out of any public repository until G2 is decided [OPE-08].

| Input | Why it is needed | Where it goes | Finding or research id |
|---|---|---|---|
| Pilot pricebook: 10 to 20 Menards SKUs with price dates; labor $ per square; waste %; dump and delivery lines; one completed roof | Starter templates, the recipe, and the range's bounds | Private pricing file, not the repo | PRO-13, OPE-14 |
| Default role names and permission matrix | Stage B server-side enforcement | Decision 1; replaces the proposed matrix | PRO-10, OPE-14; roles-and-competitors.md "Needs Carson" cells |
| Pilot users (roles, counts, phones) and property pool in the pilot jurisdiction | Stage B and F tests; no property is invented | Decision 24 baseline in docs/decisions/ | OPE-01 |
| Monthly model-spend ceiling; per-task cap; weekly review-hour cap | Stop rules for spend and review time | CURRENT_STATE and task records (G7) | OPE-02 |
| Approved static mock, with palette and type references | Stage B UI; the plan says do not redraw it | docs/design/ (G3) | OPE-14, FIE-05 |
| Company identity, City license held, bond and insurance dates, service area | Pricing, permit authority, tax | G8 | regulatory-tax.md and city-permits.md questions |
| Measurement vendor in use, and one anonymized sample report | Import format for decision 5 | Decision 5 | PRO-12; providers.md questions |
| Which product the "RoofLink comparison" roles came from | Avoids importing a competitor's list by mistake | Decision 1 | roles-and-competitors.md, question 1 |
| Crew device class and device ownership | Device budget and field policy | Decisions 20 and 24 | OPE-12, FIE-13 |
| Own completed jobs reserved as held-out cases | Independent measurement references | Private file; never used in development | OPE-09 |
| Customer data elements beyond name, phone, email and address | Breach-law exposure; the field list | G9 | LEG-10; regulatory-tax.md questions |

## Decisions that need research, a provider answer or an expert

These cannot close from research alone. Each needs a Stage A check, a publisher reply, a provider answer or a qualified reviewer.


| Item | Who or what resolves it | Finding or research id |
|---|---|---|
| Framework pick | A half-day to one-day spike on two or three stacks against the G1 constraints, approved by Carson. | ENG-01 |
| Footprint source and match quality | Stage A license and match check on City, Overture or Microsoft footprints. Carson sets the pitch and low-high rule. | ENG-15; map-imagery-terrain.md |
| Geocoder provider | Stage A terms check: storage, attribution, rate limits, commercial use. | FIE-10 |
| City CC BY 4.0 versus "not intended for use in mapping products for resale" | A written City reply (authorized under G4), then an attorney before paying users see City-derived records. | LEG-03; city-permits.md questions 2 and 3 |
| Esri tracing, AI extraction and 3D derivatives | An Esri answer or a directly licensed imagery source. Attorney review. | LEG-05; map-imagery-terrain.md questions 3 and 6 |
| Esri account and legal entity | Carson authorizes a free ArcGIS account and names the customer entity. Access does not settle use rights. | PRO-04; map-imagery-terrain.md question 1 |
| Excise tax rates and gross-receipts base | A CPA supplies current values and confirms the base. | LEG-14; regulatory-tax.md |
| Cancellation notices, FTC notice and ESIGN wording | Attorney approves the templates. | LEG-12 |
| Privacy notice, consent wording, and customer record retention period | Attorney before launch; CPA on retention if needed. | LEG-10; G9 |
| OSM footprints in the property record | OSMF guidelines or attorney review before any footprint enters the record. | LEG-06 |
| Beacon viewing terms | Carson decides G5. Counsel if bulk use or an integration is considered. | LEG-02; G5 |
| Measurement report import terms | A vendor answer or attorney review. EagleView limits use to internal use; Hover bars third-party availability (research summary; see docs/research/providers.md). | providers.md, section (c) |
| County sources and Beacon | County GIS access is intermittent (HTTP 200 once, then a firewall block) and no county source publishes a reuse license; Beacon and Lincoln County are behind bot walls. Only a written county reply or counsel can settle production use (research summary; see docs/research/county.md). | G4, G5 |
| Footprint source rights for screening | The City Building Footprints layer is the only free local source with per-building height, but its CC BY 4.0 notice carries the resale sentence; Microsoft and Overture alternatives are ODbL or have a license conflict. A written City reply or counsel decides (research summary; see docs/research/screening-geometry.md). | ENG-15; G4 |
| Coverage of real Sioux Falls properties | The Section 3 investigation ran on five properties (City Hall, a 1910 house with detached structures, a Lincoln County parcel, a 2025 build, a townhome whose one roof spans three parcels). The City identity chain reads anonymously and reproduced on re-run, but no case yielded a roof measurement, roof age or rate basis, no image was viewed, both county sources were blocked, and City production rights stay unresolved (see docs/sioux-falls-coverage-note.md). | G4, G5, G15 |

## Improvements to the plan itself

Each bullet is a Recommendation to change plan text. Findings covered in sections 2 to 4 are listed by id only.

### Product scope

The plan guards its boundaries well, but it does not say what ships first.

- Section 7, Stage E: move Project 3D and solar after Stage F. [PRO-06]
- Section 4, project documents: name two v1 outputs, a proposal PDF (scope, options, selling price) and an invoice record. Defer e-sign packets, supplements and work orders to Stage D. [PRO-14]

Covered in sections 2 to 4: PRO-01, PRO-02, PRO-03, PRO-04, PRO-05, PRO-07, PRO-08, PRO-09, PRO-10, PRO-11, PRO-12, PRO-13, PRO-15.

### Engineering

The evidence and rights discipline is strong, but stack, identity, permissions and workflow mechanics are deferred.

- Section 1: add a hygiene rule for the first commit. No credentials, customer data, caches or imagery in git; .gitignore and secret scanning from day one. [ENG-02]
- Sections 1 and 7: replace "use the existing stack" with the G1 constraints. The framework is a short spike. [ENG-01]

Covered in sections 2 to 4: ENG-03, ENG-04, ENG-05, ENG-06, ENG-07, ENG-08, ENG-09, ENG-10, ENG-11, ENG-12, ENG-14, ENG-15.

### Legal and rights

The plan does not overclaim rights, but it defers legal decisions that Stage B will fix into schemas.

- Section 4, "satellite-derived dimensions": use a source whose license permits derived measurement, verified in Stage A. [LEG-05]
- Section 4, "preserve the approved mock": treat map attribution and export credits as required mock elements, not a redraw. [LEG-09]
- Stage B acceptance: add a unique OpenFreeMap User-Agent and a documented fallback basemap. [LEG-08]

Covered in sections 2 to 4: LEG-01, LEG-02, LEG-03, LEG-06, LEG-10, LEG-12, LEG-13, LEG-14.

### Operations and pilot

The plan is careful about what Claude may not do, but Carson's inputs and the pilot's operating terms are undefined.

- Section 6 and Stage F: fix the pilot shape as local-first development, then one small hosted instance. Choose the vendor in Stage A. [OPE-13]
- Stage F: name in CURRENT_STATE the tools that stay in use, so the parallel run has a system of record. [OPE-10]

Covered in sections 2 to 4: OPE-01, OPE-02, OPE-03, OPE-04, OPE-05, OPE-06, OPE-08, OPE-09, OPE-11, OPE-12, OPE-14.

### Field use

The plan is strong on policy but silent on device, touch, photos and phone layout.

- Section 8: add test categories for touch, gloves, phone and outdoor use. [FIE-02]
- Section 4, map: put the phone layout through the screenshot checkpoint before Stage B builds it. [FIE-06]

Covered in sections 2 to 4: FIE-01, FIE-03, FIE-04, FIE-05, FIE-07, FIE-08, FIE-09, FIE-10, FIE-11, FIE-12, FIE-13, FIE-14.

## What this session found that changes the plan

- **City GIS layers the plan does not name.** Building Footprints (Property/5) has 100,308 polygons. Story counts exist on 100,172 features and elevations on 100,120. Their rights are unresolved, and they are not roof pitch or area. Structures (Property/3) has 80,894 points. The 3D Building Wireframe (Community/66) is multipatch, acquired June 2023, with 95,901 features. (research summary; see docs/research/map-imagery-terrain.md)
- **Most footprints are consultant deliverables.** 99,326 polygons come from consultants on a 2 to 4 year cycle, with no per-feature capture date. (research summary; see docs/research/city-permits.md)
- **The plan's Nov 1 permit counts reproduce exactly.** On Nov 2 (UTC) the permit layer returned 182,916 rows, 21,367 Reshingle rows and 794 Reshingle permits issued in 2025. The latest issue date is 2026-10-27, so this is an unrefreshed snapshot. Recommendation: never collect contractor_name, a field the layer carries. (research summary; see docs/research/city-permits.md)
- **The City license conflicts.** The layer metadata cites CC BY 4.0 United States and adds "not intended for use in mapping products for resale." The ArcGIS Online item cites CC BY 4.0 International without that sentence. Rights stay unresolved. (research summary; see docs/research/city-permits.md)
- **OpenStreetMap cannot supply footprints.** A downtown OpenFreeMap tile holds 8 buildings and a residential tile holds 4. A 2020 OpenStreetMap import plan counted under 5,000 OSM buildings against 81,927 City footprints at the time and shows no progress; today's City layer holds 100,308. (research summary; see docs/research/map-imagery-terrain.md)
- **The City hosts a street-level photo for most address points.** Each Address point carries a City-hosted photo link keyed by parcel tag and a photo acquisition year; the years observed run from 2006 to 2026, with 12,448 of 83,670 points carrying no year. Reuse rights are unresolved, so this is a lead for the plan's front-of-house imagery goal, not a cleared source. (session count-only query; see docs/research/city-permits.md)
- **Esri World Imagery: access and use rights are separate.** Access needs an ArcGIS account and key; the free tier is 2,000,000 basemap tiles a month, then $0.15 per 1,000 (retrieved 2026-11-02 UTC). Use is limited to visualization, caching beyond HTTP headers is barred, and tracing in MERK's own app is unresolved. Downtown imagery is City-contributed Sanborn aerial captured 2026-04-21. (research summary; see docs/research/map-imagery-terrain.md)
- **NCEI storm data ends in July 2026.** The yearly file created 2026-10-26 has no later events, so the plan's wording is correct today. Label radar-estimated hail separately from observed reports. (research summary; see docs/research/weather.md)
- **Recommendation: a rolling five-year window.** Use America/Chicago local dates, from the investigation date minus five years up to, but not including, that date. This session used 2021-11-02 through 2026-11-01. (research summary; see docs/research/weather.md)
- **RoofLink publishes no role list.** Its FAQ names Admin, Sales Reps, Project Managers, Team Lead and Regional Sales Manager. The plan's crew wording nearly matches Roofr's Field Technician description. Carson should confirm which product he compared. (research summary; see docs/research/roles-and-competitors.md)
- **South Dakota facts (requires qualified review; read 2026-11-02 UTC).** Contractor's excise tax is 2% of gross receipts (SDCL 10-46A-1), with DOR's 2.041% bid factor. State sales and use tax is 4.2%, reverting to 4.5% on July 1, 2027. Sioux Falls adds 2.00%. Storm contracts carry a 72-hour cancellation right (SDCL 37-24-51), and deductible rebate promises void them (SDCL 37-24-50). Breach notice is due within 60 days (SDCL 22-40-19 to 22-40-26). UETA is SDCL ch. 53-12. The City roofing license needs a $20,000 bond and $300,000 general liability. (research summary; see docs/research/regulatory-tax.md)
- **Published stack prices (list, retrieved 2026-11-02 UTC).** Vercel Pro $20 per month; Hobby is non-commercial only. Supabase Pro from $25 per month, with no daily backups on Free. PowerSync Pro from $49. Temporal Cloud $50 per million Actions. The stack panel puts proposal 1 at about $45 per month before usage. (research summary; see docs/research/devops-cost.md; docs/research/stack-options.md)
- **Google Street View cannot sit beside the map.** Google's terms, as read, bar storing the imagery and showing it on the same screen as a non-Google map. Front-of-house imagery needs another source, such as Mapillary (CC BY-SA, with app registration), or an unavailable state. (research summary; see docs/research/providers.md)

- **The county parcel layer excludes Sioux Falls.** The 23,121-row Minnehaha layer returned zero parcels over downtown; the Minnehaha half of the city's parcels sits in a frozen Equalization layer (53,152) and the Lincoln half (13,442) is visible only in the City's own layer. County permit tables were readable once and then blocked by a firewall; the county's 2026 report confirms 466 permits and $35,356,476 but the GIS table does not reconcile to both figures on one basis. Beacon and Lincoln County GIS are behind bot walls. (research summary; see docs/research/county.md)
- **Screening geometry exists, pitch does not.** The City footprint layer carries building-top and ground elevations on more than 99.8 percent of 100,308 polygons in EPSG:32164 (US survey feet), but no free source gives roof pitch; USGS 2020 lidar could support a MERK-derived pitch at compute cost only. Footprint times a pitch multiplier is a screening estimate, never a measurement, and Carson must choose the pitch policy and formula shape. (research summary; see docs/research/screening-geometry.md)
- **Five real properties were investigated under the plan's Section 3 rules.** The City GIS identity chain (address point, parcel, footprint, permit record) works anonymously and reproduced exactly on re-run in every case; a parcel is not one roof in three of five cases (City Hall has three footprints on one tag, the 1910 house has two detached structures, the townhome's single footprint spans three parcels); the only re-shingle permit found was an expired 2024 application, which proves authorization, not work; no free source gave pitch, roof area, roof age or a rate basis; no image was viewed; both county sources were blocked. Residential addresses are recorded at block level. (see docs/sioux-falls-coverage-note.md)

## Recommended next bounded task

Recommendation: Carson records the section 2 decisions in the decision register and makes the repository private. He supplies the section 3 inputs, starting with the pricebook and role names. He authorizes the G4 City inquiry so its answer arrives before Stage B. He then authorizes one Stage B1 definition task, not a build. That task produces a data-model sketch that fits G12 and G13, and acceptance tests for the B1 slice in G15, including the photo and offline states in G17 and the audit and restore tests in G18. The first build task starts only after those tests are accepted and the G1 stack choice is recorded.

## Decisions this informs

- Decision 1: who uses the first version, roles and permissions
- Decision 2: first roofing job combination
- Decision 3: imagery, basemap and attribution rights
- Decision 4: data use, rights ledger and accounts
- Decision 5: measurement sources and validation
- Decision 6: missing measurements and warnings (policy resolved; presentation open)
- Decision 7: multiple structures and drawn regions
- Decision 8: screening range
- Decision 9: roof age, history and storm evidence
- Decision 10: corrections and versions
- Decision 11: material calculations
- Decision 12: labor
- Decision 13: prices
- Decision 14: selling price and profit
- Decision 15: quote and change approval
- Decision 16: payments
- Decision 17: installation readiness
- Decision 18: inspection and closeout records
- Decision 19: leads and projects
- Decision 20: offline and field actions
- Decision 21: screens
- Decision 22: Project 3D
- Decision 23: solar
- Decision 24: readiness and affordability
- Gap G1: platform and technical stack
- Gap G2: repository visibility and secrets
- Gap G3: approved static mock
- Gap G4: publisher and provider contact
- Gap G5: Beacon viewing (no kept finding; county results pending)
- Gap G7: task approval and records
- Gap G8: company identity and jurisdiction
- Gap G9: customer records, retention and consent
- Gap G10: tax treatment
- Gap G11: authentication
- Gap G12: tenancy
- Gap G13: entity model
- Gap G14: address search
- Gap G15: Stage B1 slice
- Gap G16: pilot operating mode and gate
- Gap G17: photo capture and offline scope
- Gap G18: audit, backups and export

Not touched by a kept finding: G6 (own forms).

## Evidence ledger

Severity is the critic's rating. Judges' ratings follow in brackets (H high, M medium, L low). "Can decide now" is the critic's flag.

| Finding | Lens | Title | Severity (judges) | Can decide now |
|---|---|---|---|---|
| PRO-01 | product-scope | Stage B is defined by unresolved sources, not by what ships without them | high (H, H, H) | yes |
| PRO-02 | product-scope | No stack, hosting, auth or tenancy decision for a known-empty workspace | high (H, H, H) | yes |
| PRO-03 | product-scope | First task writes property records into a PUBLIC repository | high (H, H, H) | yes |
| PRO-04 | product-scope | Stage A has no exit path without authority Carson has not granted | medium (M, M, M) | yes |
| PRO-05 | product-scope | Eight-stage folder scope for Stage B is unstated | medium (M, M, M) | yes |
| PRO-06 | product-scope | Own-company real use is sequenced after lead automation, agent workflow, 3D and solar | high (H, M, M) | yes |
| PRO-07 | product-scope | 3D map context and placeholder rules belong after Stage C, not in the first slice | medium (M, M, M) | yes |
| PRO-08 | product-scope | Weather is never assigned to any stage | medium (M, M, L) | yes |
| PRO-09 | product-scope | New lead vs. + Project is deferred but Stage B needs it | medium (M, M, M) | yes |
| PRO-10 | product-scope | Roles are undefined yet Stage B must enforce them server-side | medium (M, M, M) | yes |
| PRO-11 | product-scope | Screening-range formula shape is a business choice treated as research | medium (M, M, M) | yes |
| PRO-12 | product-scope | Stage C's first work/system combination and measurement path are both unchosen | medium (M, M, M) | yes |
| PRO-13 | product-scope | Pilot pricebook and roof example are promised but have no due date or format | medium (M, M, M) | yes |
| PRO-14 | product-scope | Minimum customer-facing outputs for a solo operator are never named | medium (M, M, M) | yes |
| PRO-15 | product-scope | Offline behavior is unassigned though crew photo upload is the one crew action | low (L, L, L) | yes |
| ENG-01 | engineering | Stack decision is circular: Stage B needs an existing stack the repo does not have | high (H, H, H) | no |
| ENG-02 | engineering | Public repository with no secrets, fixtures or environment baseline | high (M, H, H) | yes |
| ENG-03 | engineering | Multi-company (tenant) keying is implied but undecided | high (H, H, H) | yes |
| ENG-04 | engineering | Property, parcel, address, structure and roof-section identity has no decided model | high (H, H, H) | yes |
| ENG-05 | engineering | Lead, + Project, the eight-stage folder and customer contacts overlap without a decided relationship | high (H, H, H) | yes |
| ENG-06 | engineering | Eight stages are described as both a linear sequence and parallel work | medium (M, M, M) | yes |
| ENG-07 | engineering | Four estimate notions and rerunnable measurements have no versioning model | high (M, H, M) | yes |
| ENG-08 | engineering | Server-side permission enforcement has no authorization model and waits on competitor role names | high (H, H, H) | yes |
| ENG-09 | engineering | Authentication is never specified | high (H, H, H) | yes |
| ENG-10 | engineering | Audit log, backups and PII protection arrive too late for the data they must protect | medium (M, M, M) | yes |
| ENG-11 | engineering | Offline (Decision 20) silently gets decided by Stage B unless chosen first | medium (M, M, M) | yes |
| ENG-12 | engineering | Durable workflow has every required property but no mechanism, and the agent's authority boundary is undefined | medium (L, L, M) | yes |
| ENG-14 | engineering | Source rights, provenance and date semantics are research discipline, not schema | medium (M, M, M) | yes |
| ENG-15 | engineering | Screening range has no rights-cleared footprint source, no pitch, and no typed calculation boundary | medium (M, M, M) | no |
| LEG-01 | legal-rights | Rights ledger is a sentence, not an artifact, gate or schema field | high (M, H, M) | yes |
| LEG-02 | legal-rights | Public repository would publish a dossier on identifiable homes in the first commit | high (M, L, M) | yes |
| LEG-03 | legal-rights | City resale notice blocks Roof History; publisher inquiry has no authorized start | high (H, H, M) | yes |
| LEG-05 | legal-rights | Screening range has no rights-clear geometry source; Esri is viewing-only | high (H, H, M) | yes |
| LEG-06 | legal-rights | ODbL produced-work vs derivative-database boundary is undefined | medium (L, M, M) | yes |
| LEG-08 | legal-rights | OpenFreeMap offline caps and no-SLA terms bound Decision 20 and crew caching | medium (M, L) | yes |
| LEG-09 | legal-rights | Attribution must be visible on the map and survive into exports, and the mock may not allow it | medium (L, L, L) | yes |
| LEG-10 | legal-rights | Customer PII scope, contact consent and photo authority must be fixed before Stage B, not Stage D | high (M, M, M) | yes |
| LEG-12 | legal-rights | SD roofing cancellation statute, deductible rule, FTC notice and ESIGN consent are absent from Agreement | medium (M, M, M) | yes |
| LEG-13 | legal-rights | Payment design is open-ended on the two points that create licensing and PCI exposure | low (L, L, L) | yes |
| LEG-14 | legal-rights | South Dakota contractor's excise tax structure is missing from the estimate model | high (H, H, H) | yes |
| OPE-08 | operations-pilot | Repository is public; plan, evidence ledger and pricing inputs are headed into it | high (H, H, H) | yes |
| OPE-01 | operations-pilot | Pilot roster and property pool are undefined | high (M, M, M) | yes |
| OPE-02 | operations-pilot | No cost or review-time ceilings for the first slice | high (H, M, H) | yes |
| OPE-14 | operations-pilot | Inputs only Carson can supply have no owner/date list | high (H, H, H) | yes |
| OPE-05 | operations-pilot | Backup, export and recovery deferred past the first persistent data | high (M, H, H) | yes |
| OPE-03 | operations-pilot | The 3-5 task comparison has no measurement instrument | medium (M, M, M) | yes |
| OPE-09 | operations-pilot | Held-out validation cases not reserved; Carson's own completed jobs unused | medium (M, M, M) | yes |
| OPE-04 | operations-pilot | Screening range has no pilot use or acceptance criterion | medium (M, M, M) | yes |
| OPE-06 | operations-pilot | Support and correction ownership is unnamed | medium (L, L, L) | yes |
| OPE-10 | operations-pilot | Pilot operating mode: parallel run, system of record and rollback undefined | medium (M, M, M) | yes |
| OPE-13 | operations-pilot | Hosting and vendor account ownership for the pilot | medium (M, M, M) | yes |
| OPE-12 | operations-pilot | Minimum crew field actions and device policy | medium (M, M, M) | yes |
| OPE-11 | operations-pilot | No target season for the operating pilot | low (L, L, L) | yes |
| FIE-01 | field-ux | No outdoor legibility floor for the ivory/sepia/terracotta palette and translucent floating controls | medium (L, M, L) | yes |
| FIE-02 | field-ux | Touch target size, gloved use and hover-free interaction are unspecified | medium (M, L) | yes |
| FIE-03 | field-ux | Photo upload is a test category but has no capture-first, resumable upload contract | high (H, H, H) | yes |
| FIE-04 | field-ux | Decide offline as crew-only, append-only field actions before the stack is chosen | high (H, H, H) | yes |
| FIE-05 | field-ux | The approved static mock is absent and its screen coverage is undefined | high (M, H, H) | yes |
| FIE-06 | field-ux | No rule keeps floating controls and the property panel off the selected property, and no phone layout exists | medium (M, M) | yes |
| FIE-07 | field-ux | Third tab: choose "Measurements & sources" or ship two tabs in Stage B | medium (M, M, M) | yes |
| FIE-08 | field-ux | Decision 6 warnings need a persistent-but-not-nagging presentation | high (L, M, M) | yes |
| FIE-09 | field-ux | Decision 7 on touch: settle toggle semantics and store drawn regions as editable polygons, not raw freehand | medium (L, L) | yes |
| FIE-10 | field-ux | Address search and geocoding are missing from the plan | high (H, H, H) | no |
| FIE-11 | field-ux | The crew job view is implied by Decision 1 but never specified, including what customer detail crew may see | medium (M, M, M) | yes |
| FIE-12 | field-ux | Photo evidence provenance: make the checklist step the camera entry point so photos tag themselves | medium (M, M, M) | yes |
| FIE-13 | field-ux | Target field device class and device-side cost budget (cost category 4) are unset | medium (M, M, M) | yes |
| FIE-14 | field-ux | The unavailable-range state needs actionable reason codes, not a generic "unavailable" | medium (M, M, M) | yes |

_Drafted by a writer agent from research results on 2026-11-02; reviewed before commit._
