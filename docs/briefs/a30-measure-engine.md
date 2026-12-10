# Brief: A30 engine — Project: measure and inspect (server, database, tests)

Project: Rooftec
Tier: L (role rules, a lock on measured values, a database guard rewrite)
Skill stack: Feature build

## Goal
The server and database behind the Measure tab: the inspection checklist (six lines, answers with history), findings, hidden conditions, an inspection photo stage, per-job waste, and, once a quote version is accepted, the lock on answers and findings (measured values are locked by the version's pins, not by the route). The screen (`app/pages/project/measure/`) waits for A28.

## Why
Plan row A30 (`docs/plan/rooftec-app-plan.md:1642-1646`). The Measure tab's design (`design/canvas/v1/Project-Measure.dc.html`) needs these records, and the General contractor (Jaran) must read it without customer amounts and report what he finds on his own jobs.

## Scope
- In: migrations 075 and 076; `packages/domain/src/inspection.ts`; `server/inspection.ts`; small edits to `server/authorize.ts`, `server/photos.ts`, `packages/domain/src/photos.ts`, the route registration; integration and unit tests.
- Out: the screen; pricing or a change-order link for a hidden condition (A36b, C14); a value for QTY-3 (stays unset); Crew writes on inspection records.

## Decisions (coordinator, 2026-12-10; recorded in the change note)
1. `measurements/view.ts` does not exist; the kept view is `server/measurements.ts`.
2. The General contractor already reads Measure: the access table's Measure cell is "read" for him (`packages/domain/src/access.generated.ts:46-52`, plan line 271 "Jaran reads it without any customer amount and changes nothing"), which `AREA_ACTIONS.measure.read` turns into `measurement.read`. No code change; an integration test proves GET 200 and POST 403.
3. Migration 075 only adds `inspection` to `photo_stage` (a new enum value cannot be used in the transaction that adds it). 076 holds everything else.
4. `inspection` is not a required closeout stage: `PHOTO_STAGES` stays the four required stages; a separate `INSPECTION_STAGE` is accepted by the photo route. 076 redefines `completion_record_guard` (live body at `db/migrations/032_closeout_callback.sql:271-429`, copied verbatim) so its loop skips `inspection`.
5. Actions (plan row :283 for Jaran, :287 Materials): `inspection.record` (checklist answers, findings) in `AREA_ACTIONS.measure.full` (Owner/Admin, Sales, PM; Jaran stops at read: "Change a measurement or a finding" is denied); `waste.set` in `AREA_ACTIONS.materials.full` ("Waste for the order is entered on Materials": Owner/Admin and the General contractor, whose Materials writes follow the "count" rule like his other Materials writes); `hidden.report` for Owner/Admin and the General contractor's extras, on a job assigned to him only (the "assigned" rule, never "count"). Linking a photo to a checklist line, finding or hidden condition follows `photo.upload` and its assignment rule ("add photos to any inspection line").
6. Lock: measurements are Property rows, append-only, and an accepted version pins the rows it was priced from (009 `estimate_version_measurement`), so its values never change. The pin is the lock on measurements: there is no route lock on `POST /projects/:id/measurements` (dropped 2026-12-10, coordinator decision, because FX07 and the change order re-measure after acceptance: t12-fx07-version-chain and t15-change-order-api). A new measurement after acceptance is accepted (201) and the accepted version's pinned measurement ids and values stay as they were. Checklist answers and findings are per Project: the database refuses them once the Project has an accepted version. Photos, hidden conditions and order waste stay writable (they happen during the work and the ordering).
7. Hidden condition: record only (what: soft decking, extra layer, other; where: a section or the whole roof; sheet count optional; note), one current per job (a new report supersedes the last, the old stays in history), with at least one photo of the project linked at creation. No price, no change order (Q47, C14, A36b).
9. The Measure view (`GET /projects/:id/inspection`) serves sections and measurements (from `server/measurements.ts`), the checklist with history, findings, the current hidden condition with history, linked photos, job waste, and the takeoff from the existing draft-quote computation (`server/draft-quote.ts`, never stored). Each takeoff line carries `customerPrice` only for an actor who reads that job's amounts (the job-scope amounts helper), and a material price only for an actor who may read supplier prices (the existing check); for anyone else the key is absent, never null or zero. A value from a draft or inferred source gives an unknown line.
8. Waste per job: append-only percent (0 to 100) with a reason, order waste (Materials). Absent stays unknown and QTY-3 stays unset. It is stored and served, and the Measure view shows it; feeding it to order quantities is A31-or-later wiring (open item) unless a slot already exists. The draft quote keeps QTY-3.

## Context pointers
- Guards to mirror: `gc_assigned_guard()` `db/migrations/042_job_scope.sql:178-191` attached at `:224`; `gc_assigned_member()` `:128-134`; `is_active_member()` `db/migrations/009_quote_versions.sql:38`; tenant RLS + audit `db/migrations/028_crew_records.sql:65-75`; append-only measurement guard `db/migrations/007_measurements.sql:149-172`.
- Photos: `server/photos.ts:268,289-291`, `packages/domain/src/photos.ts:9-15,76`, `packages/domain/src/closeout.ts:58-93`.
- Roles: `server/authorize.ts:58-59,131,176`, `server/job-scope.ts:48-74` (`jobFacts`, `assertGcScope(..., "assigned")`), amounts on a job (`mayReadJobAmounts`).
- Tests: `tests/integration/helpers.ts` (`createWorld`, `addMember`, `newProject`, `buildRoof`), `tests/integration/quote-helpers.ts` (`prepare`, `approve`, `accept`), `tests/integration/a15-job-scope.test.ts:47,150-156`, `tests/integration/t11-draft-quote.test.ts` (FX03 `:206-214`, FX04 `:51`).

## Acceptance checks
- [ ] `npm run typecheck` exits 0; `npm test` passes.
- [ ] Integration (TEST_DATABASE_URL): t11-draft-quote (FX03, FX04 unchanged), t11-measurements, t15-closeout-*, t8-photos, a15-job-scope pass, plus the new `tests/integration/a30-inspection.test.ts`:
  - checklist answer and finding written by Owner/Admin and Sales, history kept (a change supersedes, the old answer stays);
  - after acceptance: a new measurement is accepted (201) and the accepted version's pinned measurements and hashes are unchanged (the pin is the lock; no route lock, 2026-12-10), checklist and finding writes refused (route 409 and database); the accepted version's pinned measurements unchanged; photo link, hidden condition and waste still accepted;
  - Jaran: GET measurements and inspection 200 with no customer price key; POST measurement 403; with one General contractor in the company and an unassigned job, his photo link and hidden-condition report are refused, and on his assigned job accepted;
  - Owner/Admin's view carries the customer price key (positive control); Sales on a job they did not sell does not;
  - a section with only a draft value gives an unknown customer line, never a priced one;
  - closeout completes with the four required stages and no inspection photo;
  - waste: Owner/Admin and Jaran set it; Sales and PM are refused;
  - hidden condition: a second report supersedes the first; the view shows the current one with its history.
- [ ] `npm run secrets:check`, `npm run licenses:check`, `npm run constants:check` pass.

## Open questions
- None blocking. Crew writes on inspection records, and wiring per-job waste into the draft quote (if no slot exists), go to Carson as open items.
