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

### 3. Where does map imagery come from?
- **Agreed:** MapLibre + OpenFreeMap for street/basic 3D context; conditional Esri World Imagery for aerial; separate measurement sources; crew photos; licensed matched front-of-house imagery as a goal; Nearmap optional; Vexcel deferred.
- **Still open:** Esri terms for caching/tracing; local capture dates; a front-of-house imagery source with usable rights.
- **Can Carson close it now?** **Partly.** Display-with-attribution uses are decidable now from published terms (see rights ledger). Measurement/tracing from Esri imagery and front-of-house imagery rights are **not yet** closable without provider terms review or a paid product.
- Evidence (2026-11-02 session): `docs/research/map-imagery-terrain.md`, `docs/research/source-rights-ledger.md`.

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

### 9. What establishes roof age and history? — OPEN
- **Can Carson close it now?** **Yes** for the policy: an evidence hierarchy (e.g., finaled re-roof permit with FINALIZEDATE > issued permit > owner statement > visual estimate), conflict display rather than silent merge, and a named reviewer role. Source availability for Sioux Falls is documented in `docs/research/city-permits.md` and `docs/sioux-falls-coverage-note.md`. Missing permits never imply roof age.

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

### 14. How are selling prices and profit handled? — CORE RESOLVED
Both cost-plus and direct selling price; internal cost/overhead/profit comparison for authorized roles only; customers see scope, options and final price.
- **Still open:** markup vs margin convention, overhead allocation method, discounts, commissions, detailed role access, tax treatment.
- **Can Carson close it now?** **Partly.** Markup-vs-margin labeling, overhead allocation method (percentage of job cost vs fixed per job), and which roles see internal figures are Carson's to decide now. Tax treatment structure must reflect South Dakota's contractor's excise tax (see `docs/research/regulatory-tax.md`) and needs his accountant's confirmation.

### 15. What approves a quote or change? — OPEN (document categories and e-sign goal adopted)
- **Can Carson close it now?** **Partly.** For his own company Carson can set the approval rule now (e.g., owner approves before any customer send; estimator can draft), the customer-acceptance method (e-signature), and version-history behavior. The e-sign provider shortlist is in `docs/research/providers.md`; selecting one and creating an account is a separately authorized step.

### 16. How much payment functionality belongs in the app? — PARTIALLY RESOLVED
Durable workflow tracking deposits/balances/status; eventual payment integration; sandbox and no-payment branches required.
- **Can Carson close it now?** **Partly.** Deposit policy (percentage/timing), which processor to evaluate in sandbox first, and whether reminders exist at all in v1 are decidable now. Activation of real charges stays a later authorization.

### 17. What makes installation ready? — OPEN
- **Can Carson close it now?** **Yes.** Carson can write his company's readiness checklist (signed agreement, deposit state, materials ordered/delivered, permit issued where required, crew assigned, weather window, safety review) and name who signs off and what an admin may override. Jurisdiction and safety items stay explicit.

### 18. Which inspection/closeout records are mandatory? — OPEN
- **Can Carson close it now?** **Yes.** Required vs conditional evidence per stage (exposed deck photos, dry-in, flashing, final photos, punch list, cleanup, warranty registration, payment status) for the first system chosen in Decision 2.

### 19. How do leads become projects? — PARTIALLY RESOLVED (private customer records adopted)
- **Still open:** New lead vs + Project relationship, repeat jobs, duplicate review, assignment, next actions, suppression; field-level access, consent, retention and schema for customer records.
- **Can Carson close it now?** **Yes** for the product rules (one property can have many leads and projects; a lead converts into a project rather than duplicating; duplicates flagged by address match). Retention period and consent wording are policy choices Carson can make now, with attorney review before launch (`docs/research/regulatory-tax.md`).

### 20. What works offline? — OPEN
- **Can Carson close it now?** **Yes** for the minimum field actions (view assigned job + instructions + checklist; capture photos and notes into a queue that syncs later; mark checklist items). Access duration and conflict rules follow from that. Technical approach follows the stack decision (gap G1).

### 21. What belongs in each screen? — OPEN
- **Can Carson close it now?** **Yes.** Overview and Roof History are kept; the third tab is undecided and Measurements is the standing candidate. Also decide the boundary: property summary (read-mostly) vs job editors (inside the project folder).

### 22. What does Project 3D do first? — PARTIALLY RESOLVED (basic map vs detailed project 3D)
- **Can Carson close it now?** **Not needed now.** Defer until Stage E; a small Blender feasibility test is optional and must not block the core path.

### 23. What completes each solar workflow? — OPEN
- **Can Carson close it now?** **Yes, by deferring.** The cleanest decision is "solar is out of the pilot scope; roofing-only must work alone". If kept, the first mounting/work-type pair must be chosen. Utility/interconnection context is in `docs/research/regulatory-tax.md`.

### 24. What proves readiness and affordability? — OPEN
- **Can Carson close it now?** **Yes, by supplying inputs.** Pilot users (names/roles), number and type of pilot properties, acceptable screening tolerance, maximum monthly operating cost, backup/export requirements, and who handles support. The plan forbids inventing these; only Carson can set them.

---

## Gaps: decisions the plan needs but does not list

### G1. Platform and technical stack
The plan says "do not pick a framework before inspecting the workspace", but the workspace is empty, so this is an unmade decision that blocks all of Stage B. Options and a judged recommendation: `docs/research/stack-options.md`.
**Can Carson close it now?** **Yes**, using the panel's recommendation or overriding it.

### G2. Repository visibility and secrets policy
`carson14dy/SiouxFallsApp` is public. Planning content (pricing policy, pilot details, permission models) and any future config should not be public by default. **Decide now:** make the repo private, or keep it public and keep business inputs out of it.

### G3. The approved static mock
The plan says "preserve the approved static mock"; it is not in the repo. **Decide now:** add the mock (and the Leonardo-inspired palette reference) under `docs/design/`, or record that it must be recreated.

### G4. Publisher and provider contact authorization
The plan forbids contacting publishers (City GIS, County, Schneider/Beacon, Esri). Several rights rows cannot close without asking. **Decide now:** authorize specific questions to specific publishers, or accept that those sources stay display-only/unresolved.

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
