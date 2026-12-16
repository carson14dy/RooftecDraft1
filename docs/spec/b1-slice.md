# Stage B1 slice

Approved by Carson DeYoung on 2026-11-06 (drafted in session 1).

- **Sources:** plan §6, §7, §17 and §19 (tasks T4–T10; milestones P01 and P02), plus G15, Dec. 3, Dec. 9, Dec. 19 and Dec. 21/G3.
- **Exit lines served:** A.5, B1.1, B1.2, B1.3, B1.4, B1.5, B1.6.

## What B1 is

- **Scope (G15).** A useful private property and project workflow that works with every public source unavailable and no numeric screening range.
- **B2 comes later.** Stage B2 adds rights-cleared sources and blocks neither Stage C nor the pilot.
- **No outside activity in P01.** P01 has no UI, live source, external effect or deployment (§19).

## Milestones and tasks

| Milestone | Tasks | Evidence before advancing |
|---|---|---|
| P01 (with T1–T3) | T4, T5, T7 (with CG1 and LP1), and the record export and restore part of T9 | FX01 (nonvisual parts), FX02 (Owner and Crew) and FX03–FX05 pass. Retry and concurrency proof. Isolated restore of records |
| P02 | T6, T8, T9 (photos, backups and offsite copy), T10, plus CG9 | FX01 (stale responses), FX12 and FX13. All B1 exit lines. The design assets (G3) arrive before T6 |

| Task | Size | Key acceptance (§19) | Read with |
|---|---|---|---|
| T4 Tenancy, authentication, audit | L | No public sign-up. A revoked session is denied. Audit rows on every change. CI fails a table without `company_id` or RLS. Source and evidence tables carry capability modes (CG18, invariant 10) | [data-model](data-model.md), [permissions](permissions.md), [invariants](invariants.md) 1, 5, 7, 8, 10 |
| T5 Tenant and authorization negative tests | M | Company B is denied on A's IDs for every route class. RLS returns zero rows when `authorize()` is bypassed. Crew sees no prices | [permissions](permissions.md), FX02 |
| T6 Property, map and address entry, sources unavailable | L | The correct property survives reload. No stale cross-property data under delayed responses. A pin-only property saves. Works with the geocoder down | FX01; design assets first |
| T7 Idempotent lead and project creation | M | A double tap, retry or two tabs make exactly one Project | FX01, invariant 4 |
| T8 Local-first photo capture and resumed upload | L | 20 offline photos survive a restart and upload once each. A half-cut upload resumes without a duplicate | [photo-contract](photo-contract.md), FX12 |
| T9 Export, backup and restore | L | The export opens without the app. The second operator restores the 3 GB set. Uploads stop at the cap | [backup-restore](backup-restore.md), FX13 |
| T10 Pilot host, field HTTPS, B1 exit review | M | Today's job opens offline after pre-sync. The host reboots with no loss. A10 passes on both pilot phones | [photo-contract](photo-contract.md); §2 row 22 |

## Requirements

### Property, map and address (T6)
- **Identity before address.**
  - A pin-only property is allowed, and `location_source` is stored (A9, A23).
  - A geocoder outage never blocks private project creation. An approximate point never shows as a verified roof or parcel match (A23).
- **Geocoder (F1, needs Carson's decision).**
  - The City address-point locator goes first, with the Census Geocoder as fallback.
  - The Census point is stored as a draft.
  - The City point's coordinates stay a display value until the City answers (W10, G14); only its source ID and time are stored.
  - The Census notice is shown.
- **Stale responses.** Selecting a new property never shows a late response from the previous one (B1.1).
- **Map (Dec. 3).**
  - MapLibre with OpenFreeMap street display, with OpenStreetMap and OpenMapTiles attribution (§18).
  - Esri imagery is conditional and display-only: no tracing, AI extraction or extra caching.
- **Parcel queries.** The City's parcel layer is kept whole in the app's parcel store, owner names on record included, and shown by role (Carson, 2026-11-17; [permits-lead-source.md](permits-lead-source.md)). Every other public source is requested by named fields only.
- **Roof history (Dec. 9).**
  - Entries are contractor-entered, and a conflict keeps both sources and the reviewer's selection.
  - Public permit history stays unavailable while rights are unresolved, and a missing permit never means no work.
- **Design (Dec. 21/G3, changed by Carson on 2026-11-06).**
  - A new design replaces the earlier approved mock and the ivory, sepia and terracotta direction. Claude drafts design draft #1 (layout, palette and logo) under `docs/design/` right after session 2, and Carson changes it later. It covers the B Overview and Roof History screens.
  - Touch targets are 48 × 48 dp and spacing is 8 dp.
  - Text contrast is 4.5:1 and controls 3:1, with no hover-only information.
  - The visual checkpoint is reused.

### Leads and projects (T7)
- **One record per job (Dec. 19).**
  - A lead is a stage-1 Project.
  - New lead and + Project are one idempotent create-or-open action with duplicate detection.
  - Moving stages never creates another Project, and a Property can have repeat Projects.
- **Duplicates (A9/S42/S43/P15).**
  - A warning on a matching address and unit, a point within 15 m, or a matching phone or email; never a block.
  - One open Project per Property and work type, with an explicit repeat job.
  - Merge and unmerge keep tenant boundaries and raw source IDs.
  - Values are in [constants.md](constants.md) DUP-1 and DUP-2.
- **Accountability (A18/S13).**
  - Every open Project has an accountable person, next action and due date. Gates 3, 2026-12-16 (Carson, 2026-12-16: "Nothing for the owner should be blocked"): a missing one warns with Acknowledge; a new lead saved without them stores "No next action set (warning acknowledged)." and today as its due date.
  - Stage-1 action classes come with a restore and a reason, and call activity is logged.
- **Lead source (N18-2, LP1).**
  - Required at create, from a fixed list plus "other".
  - The list includes "City permit record" and "Neighbor of a Rooftec job" ([permits-lead-source.md](permits-lead-source.md)).
- **Appointments (CG1).**
  - Appointment states and encounter outcomes stay distinct.
  - A reschedule suppresses drafts tied to the old time.
  - A stage move never creates signature, payment, delivery or readiness evidence.
- **Retirement (S44).** Retirement reasons and an archive view are part of the pilot. The PII purge job comes after the pilot.
- **Timers (W1).** Event stamps for "inquiry received" and "first contact".
- **Customer records (G9).** Entered by hand into private company records, with per-channel consent. No private contact data on public maps and no autonomous prospect outreach. The owner on record from the City's parcel layer is kept in the app's parcel store and shown by role (Carson, 2026-11-17). It is not a customer record, and no phone number or email address is taken from a public source.

### Tenancy, authentication and audit (T4, T5)
- **Tenancy.** `company_id` is on every company-owned table from the first migration, with one pilot company (G12).
- **Authentication** follows G11; see [permissions.md](permissions.md).
- **Audit.** The append-only audit runs from Stage B and covers creates, updates, deletes, role changes and exports (G18).

### Photos, export and host (T8–T10)
- **Photos:** [photo-contract.md](photo-contract.md).
- **Export, backup and restore:** [backup-restore.md](backup-restore.md).
- **Pilot host (§2 row 22, decided by Carson on 2026-11-06):**
  - one AWS EC2 server (`t4g.small`, us-east-2), set up by the files in `deploy/` and `infra/aws/` (task A52 of the app plan), runs the same Compose stack as development;
  - deploys run only when Carson presses "Run workflow" in GitHub Actions;
  - crew phones reach it at https://app.rooftecstudio.com, a stable address that never changes once crews use it ([photo-contract.md](photo-contract.md), point 9);
  - the rehearsal (A53b) and the first deploy (A54) check the AWS charges against the approved list, disk encryption and the HTTPS address before the pilot.

## Open items

| # | Item | Needed before | Owner |
|---|---|---|---|
| 1 | Design draft #1 (layout, palette, logo): Claude drafts it right after session 2, then Carson changes it | T6 | Claude, then Carson |
| 2 | Geocoder rule F1 | T6 | Carson |
| 3 | The AWS charges against the approved list, and disk encryption on the AWS server. The field address is app.rooftecstudio.com (Carson's domain, decided 2026-11-18); it needs a DNS A record in Carson's AWS zone once the server exists (§2 row 22) | A53b, A54 | Carson, implementer |
| 4 | Second restore operator (§2 row 21) | The T9 restore drill | Carson |
| 5 | The company-owned storage account outside AWS for the second backup copy (Backblaze B2 or Cloudflare R2), including whether it needs a card on file (§2 row 28) | A54 | Carson |
| 6 | Lead-source list, the eight stage names and work types ([data-model.md](data-model.md) open items 1, 2 and 5) | T7 | Carson |
| 7 | Signatures on the duplicate rules (§2 row 6), now provisional | T7 | Carson |
