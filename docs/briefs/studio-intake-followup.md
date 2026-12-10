# Brief: Studio intake follow-up (Carson's answers of 2026-12-10)

Project: Rooftec
Tier guess: L (measurements that reach customer documents; a product rule changes; a migration)
Skill stack: Feature build

## Goal
A confirmed Roof Layer Studio total is a `measured` value with the studio as its source. The Measurements screen and the draft quote warn "may double count the roof area" when a whole-roof studio total sits beside another section's area. Carson's two built houses are shown to load through the importer (locally, never committed). The studio side gets a small pull request so an unmeasured line is written as null.

## Why
Carson answered draft 1's open items on 2026-12-10 (see the change note `docs/changes/2026-12-10-studio-intake-followup.md`). Draft 1 labelled confirmed studio values `entered` and refused nothing on the ordinary Measurements route.

## Scope
- In:
  - Migration 141 (block 140–149): measurement method `studio_model_total`. It is allowed for roof_area, the five edges and the two counts (never plan_area); the existing rule `label_fits_method` then makes it `measured`. Never `includes_waste`. The studio confirmation guard (migration 140) accepts `studio_model_total`/`measured`, and still accepts `typed_report_total`/`entered` so draft-1 rows restore.
  - `server/studio-intake.ts`: the confirm writes method `studio_model_total`, label `measured`, source = the studio's source label (format, version, saved time, import id). Who and when stay in `recorded_by`, `recorded_at`, `studio_import_confirmation`. The studio confirm's 409 `would_double_count` stays.
  - The ordinary measurement route does not accept `studio_model_total` (only the studio confirm writes it).
  - Domain: `MeasurementMethod` gains `studio_model_total`. A new warning code `whole-roof-may-double-count`, text "may double count the roof area", raised by the draft engine when a non-excluded section's current roof area is a studio whole-roof total (method `studio_model_total`) and another non-excluded section on the same Property has a current roof or plan area. It is in the Measurements warnings set, so the save route returns it and the screen shows it; the draft quote shows it from the same engine.
  - Pricing is unchanged: a `measured` roof area prices as before. No golden value changes.
  - Item 4: pure data-shape logic copied from Blender-Suite into TypeScript where it helps, each with a header naming source file and commit. Nothing that imports bpy.
  - Plan-gate changes (advisor, 2026-12-10): the enum value goes in its own migration 141 (server/migrate.ts runs each file in one transaction, as 012 notes); constraints and guard in 142. The engine's whole-roof flag comes from a `studio_import_confirmation` join (so draft-1 `typed_report_total`/`entered` studio rows warn too), passed on `DraftSectionInput`; `AreaMethod` is not widened. The ordinary route answers 400 for `studio_model_total`. The new warning blocks nothing (no approval or send gate). The parser reads `null` as plain unknown (no note), proven by a unit test.
  - Item 1 shape gap: the studio-lab site `detail.json` has no `facets` array, puts `wasteSuggestedPct` at the top level and gives pitches as text (`"5.95/12 ± 0.05"` by roof name). The parser accepts that variant; the pitch text is read with a TypeScript copy of Blender-Suite `property-model-pipeline/propmodel/units.py` `parse_pitch` (ac02c0b).
- Out: per-face areas, step flashing, headwall, drip edge, penetration counts (open until a project is final); the studio confirm's 409; pitch/waste write-back; the screen link.

## Context pointers
- Draft 1: `docs/changes/2026-12-10-studio-intake-draft1.md`, `server/studio-intake.ts:414-466`, `db/migrations/140_studio_intake.sql:159`, `db/migrations/007_measurements.sql:112-127`.
- Engine and warnings: `packages/domain/src/draft.ts`, `packages/domain/src/warnings.ts`, `server/measurements.ts:374-460` (`MEASUREMENT_WARNINGS`, `roofToDraftInput`), `app/components/measurements/WarningsSummary.tsx`.
- Tests: `tests/integration/studio-intake.test.ts`, `tests/unit/studio-intake.test.ts`.

## Constraints
- Invariant 3: draft, inferred and illustrative values never reach a customer document; only a person's confirm makes a measured row.
- Invariant 6: a studio 0 stays unknown unless confirmed per line as zero.
- No addresses, house files or derived values from Carson's houses in git. Fixtures stay synthetic.
- No new dependencies.

## Acceptance checks
- [ ] `npm run typecheck` exits 0; `npm test` passes.
- [ ] Integration: a confirm writes `studio_model_total`/`measured`; a draft-1 style `typed_report_total`/`entered` confirmation still inserts (restore).
- [ ] Integration: studio total on section A, then ordinary roof area on section B → 201 with `whole-roof-may-double-count`; the draft quote carries it.
- [ ] Integration: ordinary roof area on section B first, then studio total confirmed on section A → still 409 `would_double_count` (the guard holds); an ordinary area saved later onto a third section beside the studio total warns.
- [ ] Unit: the engine raises the warning only with a studio total plus another section's area; not for an excluded section; not for two ordinary areas.
- [ ] FX03 and FX04 unchanged.

## Open questions
- None blocking: Carson answered all five on 2026-12-10.
