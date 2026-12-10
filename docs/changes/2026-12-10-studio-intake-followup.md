## 2026-12-10: Roof Layer Studio intake follow-up (Carson's answers)

- **Scope:** draft 1's open items, answered by Carson. A confirmed studio line is a `measured` measurement with the new method `studio_model_total` (migrations 141 and 142, block 140–149). The engine warns "may double count the roof area" on the Measure screen and the draft quote. The parser reads the studio-lab variant of the pipeline `detail.json`, with a TypeScript copy of Blender-Suite's pitch parser. Brief: [studio-intake-followup](../briefs/studio-intake-followup.md). Task record: [studio-intake-followup](../tasks/studio-intake-followup.md).
- **Carson's answers, 2026-12-10, word for word (relayed by the coordinator):**
  1. "I don't have any projects in final form there but the [address redacted] home is built and setup and so is the [address redacted] house." The two street addresses are redacted here because this repository is public and git holds no addresses (CLAUDE.md); the full text is in the coordinator's brief to this lane.
  2. "Label as Measured."
  3. "Yes" (the studio and the pipeline should write null, not 0, for an unmeasured line).
  4. "it's my file so you can copy code"
  5. "warn it"
- **Recorded readings (the lane, recommended, 2026-12-10, for Carson to overrule):**
  - Answer 1: draft 1's whole-roof totals stay the imported lines. Per-face areas, step flashing, headwall, drip edge and penetration counts stay open until a studio project is final.
  - Answer 1, compatibility check (local only, nothing committed): the first house's pipeline `detail.json` (blender-skills, the studio-lab site, the same file on 11 branches) did not load in draft 1. That variant has no `facets` array, gives the waste at the top level and gives pitches as text by roof name. The parser now reads it. No export of the second house exists on any branch of blender-suite or blender-skills. No `*.rooftec.json` studio project file is committed on any branch.
  - Answer 2: method `studio_model_total`, label `measured`. The source names the studio format, version, saved time and import. Who and when are on the measurement row (`recorded_by`, `recorded_at`) and on `studio_import_confirmation`. Draft-1 rows already confirmed as `typed_report_total`/`entered` stay as they are: measurements are append-only. The confirmation guard accepts both shapes, so a restore of draft-1 rows still works. A `measured` studio roof area prices exactly as before (it priced as `entered`, and both reach a customer line the same way). Invariant 3 holds: only a person's confirm turns a draft line into a measurement.
  - Answer 3: Rooftec keeps reading a 0 from the studio as unknown, and reads `null` as plain unknown with no note. Studio side: draft pull request [carson14dy/Blender-Suite#2](https://github.com/carson14dy/Blender-Suite/pull/2) (branch `claude/null-not-zero`), for Carson to merge. It changes only `property-model-pipeline/scripts/studio/package_house.py` (plus `smoke.py`'s reader and a test). The studio page's `quantities()` in blender-skills `handoffs/studio-lab/site/js/layers.js` (branch `claude/house-body`) also defaults ice, nail and deck lines to 0. That repository was read-only and Rooftec does not import those lines, so it is an open item.
  - Answer 4: Blender-Suite is first-party code by DeYoung Technologies. `packages/domain/src/studio-pitch.ts` is a TypeScript copy of `parse_pitch` (blender-suite `property-model-pipeline/propmodel/units.py`, commit ac02c0b). Its header names the source. Nothing that imports bpy is copied (W9). The licence list covers npm packages only, so first-party copied code needs no entry there.
  - Answer 5: the warning `whole-roof-may-double-count` is computed by the draft engine from state, not from the order of saving. It is raised when a section's current roof area came from a studio confirmation (draft-1 `entered` rows included) and another non-excluded section on the Property has a roof or plan area. The ordinary Measurements route saves and returns it; the draft quote shows it. It blocks no approval or sending.
  - Answer 5, "or vice versa": the studio confirm's own refusal (409 `would_double_count`, draft 1) stays. Carson's question was about the Measurements route, and the studio confirm is a bulk step where a refusal costs nothing. Because the warning depends only on state, relaxing that refusal later needs no engine change. Open item for Carson.
  - Answer 5: the ordinary Measurements route does not accept the method `studio_model_total` (400); only the studio confirm writes it.
- **Compatibility check, result (local only, 2026-12-10):** after the parser change, all 11 copies of the first house's `detail.json` load as `property-model-pipeline-detail` v1 with house source `glb`. Ten of eleven lines are known. Hip is unknown because the file writes 0. Vents and pipe boots are not in that file. Nothing from the file is committed; `fixtures/studio/synthetic-detail-site.json` is made up.
- **Tests added:** `packages/domain/test/whole-roof-double-count.test.ts`, the `ordinaryMethodFor` cases in `packages/domain/test/measurement.test.ts`, and additions to `tests/unit/studio-intake.test.ts`: the site variant, null as plain unknown, and the pitch-parser copy. `tests/integration/studio-intake.test.ts` adds or updates these cases:
  - a confirm writes `studio_model_total`/`measured`;
  - a draft-1 `typed_report_total`/`entered` confirmation still inserts;
  - a studio total on A, then an ordinary area on B, gives 201 with the warning, and the draft quote carries it;
  - an ordinary area on B first, then a studio confirm on A, still gives 409;
  - `studio_model_total` on the ordinary route gives 400;
  - a studio area corrected and a studio eave retracted through the ordinary route both give 201.
- **Golden fixtures:** FX03 and FX04 are unchanged. No expected value changed.
- **Exit lines touched:**
  - **Passed:**
    - B2.3: a studio 0 or null stays unknown (tests/unit/studio-intake.test.ts).
    - C.1: unknown vs zero (as B2.3), and confirmed rows are append-only (draft-1 rows untouched).
    - C.2: a draft line still gives an unknown customer line (tests/integration/studio-intake.test.ts).
    - F.8: $0 new spend.
  - **Not run here:** `tests/e2e/studio-intake.spec.ts`, which needs the login secrets; CI runs it.
- **Review:** one pass found 2 SHOULD-FIX and 2 NIT.
  - SHOULD-FIX: the Measure screen sent `studio_model_total` back on retract and correct (400). Fixed with `ordinaryMethodFor`.
  - SHOULD-FIX: a studio roof area was shown as "Measured on the roof". Fixed to "Studio model total".
  - NIT: `docs/spec/data-model.md` is updated. The studio confirm's 409 looks only at roof areas, not plan areas; the brief allows this.
  - The re-check passed.
- **Local checks (2026-12-10, head a6af291):**
  - `npm run typecheck`: exit 0.
  - `npm test`: 233 files passed, 1 skipped; 4196 tests passed.
  - `npm run words:check`: ok.
  - `npm run build`: built.
  - `npm run licenses:check`: current, 182 packages, no copyleft (on 6c7613d; no package changed after).
  - `npm run constants:check`: matches v0.6.
  - `npm run secrets:check`: no credentials.
  - Database tests ran on a local PostgreSQL 16 + PostGIS 3.4, 147 tests, all passed: studio-intake, t11-measurements, t11-draft-quote, t11-schema, a15-sweeps, t9-export-restore. a30-inspection-api and a47-purge passed on 6c7613d. CI's PostgreSQL 18 shards are the record.
- **Open items for Carson:**
  - Per-face areas and pitches, step flashing, headwall, drip edge and penetration counts wait for a final studio project.
  - Whether the studio confirm should warn instead of refusing a whole-roof area beside another section's area.
  - Merge carson14dy/Blender-Suite#2.
  - blender-skills `layers.js` still writes 0 for the ice, nail and deck lines.
  - No export of the second house was found on any branch.
  - The Spanish for "Studio model total" was written in-session.
- **Environment:** the local database tests ran on PostgreSQL 16 (CI uses 18). The checker installed PostGIS 3 for PostgreSQL 16 in this container only.
- **2026-12-10, merge of main (A30's Measure screen):**
  - Main replaced `app/components/measurements/SectionsTable.tsx` with `app/pages/project/measure/`. The new screen carries the same fixes:
    - its retract and correct sheets send the kind's ordinary method for a `studio_model_total` head (`ordinaryMethodFor`);
    - it labels a studio total "Studio model total";
    - it shows the whole-roof warning in its own group, worded by the server.
  - Tests are added in `tests/unit/a30-measure-writes.test.ts` and `tests/unit/a30-measure-bag.test.ts`.
  - Checks after the merge: typecheck exit 0; `npm test` 240 files passed, 1 skipped, 4367 tests passed; `words:check` ok; build built; secret scan clean.
  - Database: studio-intake, t11-measurements, t11-draft-quote and t11-schema ran on PostgreSQL 16 here, 92 passed.
