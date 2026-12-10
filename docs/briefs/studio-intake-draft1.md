# Brief: Roof Layer Studio intake, draft 1 (server, database, form, tests)

Project: Rooftec
Tier: L (measurements feed pricing; a product rule on draft and measured values; migration)
Skill stack: Feature build

## Goal
On a job, the Owner or an Admin loads a Roof Layer Studio project file (`<slug>.rooftec.json`), sees a preview of what will come in, and saves it. The raw file is kept unchanged; its measurements arrive as **draft** lines labelled "from Roof Layer Studio v1, <saved date>". A person with `measurement.write` confirms them, line by line or all at once, which writes real measurement rows with who and when. The studio's own price total is kept as an internal reference only.

## Why
Carson, 2026-12-10: "The estimates and measurements will be coming from my roof layer studio artifact in a form on the server. i am still working on the kinks but you can implement it as a draft 1 on rooftec." and "just do recommended." Measurements feed pricing, so a draft value must never reach a customer line until a person confirms it (invariant 3, R8).

## Studio format (read from carson14dy/blender-skills, branch claude/missoula-project, `handoffs/studio-lab/site/js/project-file.js`; note in `docs/reference/roof-layer-studio-format.md`)
- `format: "rooftec-studio-project"`, `version: 1` (integer), `name`, `savedAt` (ISO UTC).
- `measured`: flat, feet and square feet, rounded to 2 decimals: `areaSqft, squares, eaveFt, rakeFt, ridgeFt, hipFt, valleyFt, iceSqft, iceRows, ventFt, nailCount, deckRepairSheets, category`. **The studio writes 0 for a line it has not measured** (`toQuantities`, `quote.js:95`), so 0 cannot be told from a measured 0.
- `waste: {pct, source}` (source default "suggested"); `house: {source:"preset", presetId, pitch (x/12 of a preset house, illustrative)} | {source:"glb", fileName, units}`; optional `measure: {id, tier, version, gauges{planeId: in12}, tapes[], entries[], validationLog[]}`.
- `priceSnapshot: {savedOn, sources, items, totals{storeId:{amount,status}}}`: retail shelf prices in USD.
- `job: {location, lat, lon, tz}`: a real address in a real file. Never logged, never in git, never in a fixture.

## Design (recommended; adjustments to the coordinator's brief recorded here)
1. **Domain (pure)** `packages/domain/src/studio-intake.ts`: `parseStudioExport(input: string | unknown)` → `{ok:true, export}` or `{ok:false, errors[]}`.
   - Refuses non-JSON, a wrong `format`, and any `version` other than 1 with a clear message naming the version found and the one Rooftec reads (so Carson's changes fail loudly, not silently).
   - Produces draft lines: `roof_area` (sq ft, rounded to whole sq ft, QTY-1), `eave`, `rake`, `ridge`, `hip`, `valley` (feet → whole inches, rounded), plus reference-only lines `waste_pct`, `pitch` (from field gauges, else the preset pitch marked illustrative). A null, missing, non-finite, negative **or 0** value becomes **unknown** (value null), never 0, with the reason "the studio writes 0 for an unmeasured line".
   - The studio estimate: `{savedOn, totals:[{store, amount|null, status}]}`; amounts unknown stay null.
   - Address, lat/lon, selections, product names and item prices are **not** carried into parsed rows (the raw file keeps them).
   - `studioSourceLabel(version, savedAt)` → "Roof Layer Studio v1, 2026-12-10".
2. **Migration 140** `db/migrations/140_studio_intake.sql` (block 140–149):
   - `studio_import` (company_id, project_id, property_id, blob_key, sha256, byte_size, file_name, studio_format, studio_version, studio_name, studio_saved_at, estimate jsonb, imported_by, imported_at); append-only, RLS by company, audit trigger, like 076. Unique (company_id, project_id, sha256): loading the same file twice gives the same set back (idempotent), a changed file makes a new set.
   - `studio_import_line` (import_id, kind text, value numeric null, unit, label data_label check label in ('draft','illustrative'), note); append-only, RLS, audit. Draft and illustrative never sit in `measurement` (007 `label_fits_method`), so the drafts live here, like `section_draft_value`, and nothing prices from this table.
   - `studio_import_confirmation` (line_id unique, measurement_id references measurement, confirmed_by, confirmed_at); append-only, RLS, audit. That is the who/when history; the measurement row also records `recorded_by`.
3. **Blob**: raw file stored content-addressed under a new key kind `companies/<uuid>/studio/<2hex>/<sha256>` (extend `KEY` and add `studioKey` in `server/blob/shared.ts`), written with `writePartial` + `commitPartial` like `server/job-documents.ts:98`. Never overwritten. A28's model file (`server/project-model.ts`) is not on main: the import keeps its own blob row and a nullable link can be added when A28 lands (open item).
4. **Routes** `server/studio-intake.ts`, registered in `server/api.ts` beside measurements:
   - `POST /projects/:id/studio-imports/preview` (Owner/Admin): body `{fileName, text}`; parses, writes nothing, returns lines and errors.
   - `POST /projects/:id/studio-imports` (Owner/Admin): same body; stores blob + rows; 201 (200 on the same file again).
   - `GET /projects/:id/studio-imports` (`measurement.read`): sets newest first, lines with their confirmation and the job's current measurement beside each; the `estimate` key only for `cost.read` (absent, never null, for anyone else; the General contractor never sees it).
   - `POST /projects/:id/studio-imports/:importId/confirm` (`measurement.write`): body `{lineIds | all:true, structureId, sectionId (for roof_area), replace?: boolean, reason?}`. Each confirmed line writes one `measurement` row, method `typed_report_total`, so its label is **entered** (adjustment: 007 sets "a typed report total is entered, everything else is measured"; a studio total is a report total typed in by a person, and `entered` reaches a customer line exactly as `measured` does). Source "Roof Layer Studio v1, <date>, import <short id>". Unknown lines cannot be confirmed (400). Where the job already has a current value for that (section or structure, kind), the line is refused 409 `already_measured` unless `replace:true` with a reason, which writes a correction that supersedes the current head (never a silent overwrite). A line already confirmed answers 409.
   - Owner/Admin gate: an action `studio.import` in `server/authorize.ts` (Owner/Admin only), following how other Owner/Admin-only actions are defined.
5. **Lock**: the accepted version's pins (`estimate_version_measurement`) stay the lock, as A30 decided: a confirm after acceptance makes a new measurement and the accepted version's pinned ids and values do not change (test).
6. **Screen** `app/routes/project-studio-import.tsx` (route `projects/:id/studio-import`), plain form in the existing style: file input or paste box, Preview, Save; the list of sets with each line (draft value, unit, label, current Rooftec value, confirmed by/when), Confirm per line and Confirm all, a structure/section picker. The studio estimate box shows only when the view has the key, captioned "Studio estimate, internal reference; Rooftec prices from its own pricebook". Link from the project's measurements page.
7. **Pricing untouched**: no change to `server/draft-quote.ts`, the pricebook or constants. The studio estimate never feeds a quote and never prints.

## Plan gate rulings (advisor, 2026-12-10; these override the design above where they differ)
- **Preset houses are illustrative.** The studio's `measured` block is computed from the house model shown (`layers.js` `quantities()` reads `this.measure` of the loaded house). With `house.source: "preset"` the numbers describe a sample house: every line is `illustrative` and cannot be confirmed. With `house.source: "glb"` (a model of the real roof) lines are `draft` and can be confirmed. The source label carries the tier: `measure.tier` when present ("field-confirmed"), else "desk" (e.g. "Roof Layer Studio v1, desk, 2026-12-10").
- **Zero.** 0 stays unknown, but the line keeps `studio_zero = true`. A person may confirm one such line deliberately as 0 (`asZero: true`, per line only; never by "confirm all", which skips unknown lines and lists them as skipped). A gable roof's hip 0 can then be confirmed on purpose.
- **Whole-roof area on one section.** Confirming `roof_area` names a section. If another section on the same Property already has a current (not retracted) `roof_area`, the confirm answers 409 `would_double_count` and the person enters areas by section by hand. Test it.
- **Blob.** Follow `server/job-documents.ts:98-99`: `writePartial` + `commitPartial` into the existing content-addressed namespace. Do not widen `KEY` or the adapters.
- **Body size.** `server/api.ts:115` limits JSON to 100 kB. The save and preview routes take the file as the raw body, media type `application/vnd.rooftec-studio+json`, with a route-level `express.raw` limit of 2 MB, mounted the way `server/raw-upload.ts` is; `fileName` as a query parameter.
- **Estimate visibility, two layers.** The studio estimate goes in its own table `studio_import_estimate` (import_id, store text opaque, amount_cents bigint null, status text, saved_on date), base table not selectable by `rooftec_app`, read through a view that returns rows only to roles that hold `cost.read` (mirror `055_price_role_hiding.sql` `can_read_supplier_prices` and the views there; match the app's `cost.read` roles exactly, which exclude the General contractor). The server sends the `estimate` key only with `cost.read`.
- **`entered`, dated line.** 2026-12-10 (coordinator, recommended): a confirmed studio total is written with method `typed_report_total`, label `entered`, `includes_waste` false, because 007 makes a typed report total `entered`; `entered` reaches a customer line exactly as `measured` does (`packages/domain/src/labels.ts:43`). The draft quote already reads `entered` areas as `typed_report_total` (`packages/domain/src/draft.ts:341`).
- **New action `studio.import`.** Mirror every place A30 added `inspection.record` / `waste.set`: `server/authorize.ts`, `packages/domain/src/access.ts` and the generated access table and its generator, the permission store if it lists actions, and `docs/spec/permissions.md`. New tables get their lines in `docs/spec/data-model.md`.
- **Format drift.** Store ids and product ids are opaque strings. Unknown extra keys within v1 are ignored (`jobtools` exists on one branch; `measure` is absent on another).
- **Screen.** Self-contained at its own route. Shared edits are one line each in `app/routes.ts` and `server/api.ts`; do not edit `project-measurements.tsx` (A31a retires it). The fixture uses made-up store ids, product ids and amounts; run `npm run secrets:check` early.
- **Spec pointers for builders:** `docs/spec/README.md`, `data-model.md`, `permissions.md`, `invariants.md`.

## Carson's later words (relayed by the coordinator, 2026-12-10)
- 2026-12-10. Carson: "you can pull from its knowledge and base so far to put it into place." The coordinator names carson14dy/blender-suite `property-model-pipeline/` (commit ac02c0b) as the source of truth for the export format; its pure data-shape and validation logic may be ported to TypeScript; nothing that imports bpy or Blender is copied (W9).
- 2026-12-10. Carson: "Make sure it's just a copy." blender-suite and blender-skills are read-only clones (no push, branch, PR or issue there); what Rooftec uses from them is a copy inside this repository (no submodule, package dependency or runtime fetch); each copied piece carries a header naming the source repository, file and commit, so the copy and the original can drift independently.

## Second accepted document: the pipeline's `detail.json` (coordinator ruling, 2026-12-10)
Read from carson14dy/blender-suite at ac02c0b, `property-model-pipeline/scripts/studio/package_house.py` `detail_json` (:240-268), `verified_block` (:190), `sigma_block` (:201). The measured model's per-house file `houses/<slug>/detail.json` is the measurement source; the studio project file stays the estimate source. The form accepts either; the parser tells them apart:
- `format === "rooftec-studio-project"` → the project file (above).
- otherwise an object with `modelFrame` (string), `verified` (object with `areaM2`) and `facets` (array) → a **pipeline detail**. It has no format or version key at ac02c0b, so Rooftec records it as `studio_format = "property-model-pipeline-detail"`, `studio_version = 1` (meaning "the ac02c0b shape"). If a future file carries a `version` or `formatVersion` key other than 1, it is refused with the same clear message. Anything else is refused ("not a Roof Layer Studio file").
- Lines from `verified` (metres): `roof_area` ← `areaFt2` (whole sq ft); `eave`, `rake`, `ridge`, `hip`, `valley` ← `eaveM`… converted to whole inches (`Math.round(m / 0.0254)`); reference-only lines `step_flashing` ← `stepFlashingM`, `headwall` ← `headwallM`, `drip_edge` ← `dripEdgeM` (inches); `waste_pct` ← `wasteSuggestedPct`; `pitch` ← the facets' most common `rise` (x/12), note "N roof planes". The pipeline writes 0 for a line it lacks (`_m` default), so 0 is unknown with `studioZero`, exactly as for the project file.
- `sigma` (metres, present only where > 0) becomes each line's `uncertainty` in the line's own unit (sq ft: `areaM2 × 10.7639`, rounded to 2 decimals; inches for edges). A confirmed line carries it to `measurement.uncertainty`.
- Label: `draft` (from the fitted measured model). `tier` = "measured model". `savedAt` ← `generated` (local `YYYY-MM-DDTHH:MM`, kept as given). `name` ← `label`. `sources` and `caveats` (string lists, capped) are kept as the set's notes. No estimate (empty).
- **No code is copied**: the pipeline has no licence file, so only field names, units and the shape are matched, written fresh in TypeScript. The parser's header names the source files and commits (blender-suite ac02c0b; blender-skills claude/missoula-project) as Carson asked.
- Kinds widen to `roof_area, eave, rake, ridge, hip, valley, step_flashing, headwall, drip_edge, waste_pct, pitch`; migration 140's line kind check matches; `StudioLine` gains `uncertainty: number | null`; the set gains `notes: string[]`.

## Tests
- Unit `tests/unit/studio-intake.test.ts` (or the repo's unit folder): accepts the documented shape (synthetic fixture `fixtures/studio/synthetic-v1.rooftec.json`, made-up name, no address, lat/lon null); rejects non-JSON, wrong format, version 2, version "1"; 0/null/negative → unknown; ft → inches and sq ft rounding; estimate amounts null stay null.
- Integration `tests/integration/studio-intake.test.ts` (TEST_DATABASE_URL):
  - Owner/Admin preview writes nothing; save stores the blob under its SHA-256 and rows; same file again → same set (200); changed file → new set.
  - Sales, PM, Estimator, General contractor, Crew: import refused 403.
  - Draft lines are not measurements: the draft quote for the job shows unknown lines before confirm (no customer price from a draft).
  - Confirm one line → a `measurement` row with label entered, recorded_by the confirmer, and a confirmation row; confirm all; unknown line refused; re-confirm refused.
  - Re-import after confirm: a new set; confirming its line without `replace` → 409 and the confirmed value unchanged; with `replace` + reason → a correction superseding it.
  - After acceptance: confirm still makes a new measurement, and the accepted version's pinned measurement ids and values are unchanged.
  - GET: Owner/Admin sees `estimate`; General contractor gets 200 with no `estimate` key; confirm by General contractor 403.
  - Database: update/delete on the three tables refused; RLS hides another company's sets.
- FX03/FX04 unchanged (t11-draft-quote passes untouched).

## Acceptance checks
- [ ] `npm run typecheck` exits 0; `npm test` passes.
- [ ] `npm run test:integration` for the new file plus t11-draft-quote, t11-measurements, a30-inspection-*.
- [ ] `npm run secrets:check`, `npm run licenses:check`, `npm run constants:check` pass.

## Open items (Carson)
- Which studio fields he considers final (per-plane areas and pitches from roof.json; step flashing, headwall, drip edge; penetration counts) — draft 1 takes the whole-roof totals in `measured` only.
- Whether a confirmed studio total should be labelled `entered` (draft 1) or `measured`.
- Pitch and waste are shown as reference lines only; writing them to a section pitch or the job's waste is a later step.
- Link to A28's model file once `server/project-model.ts` is on main.
- The studio should write null, not 0, for an unmeasured line (a change on the studio side).
