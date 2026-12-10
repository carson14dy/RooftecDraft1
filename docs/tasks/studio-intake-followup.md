# Task record: Roof Layer Studio intake follow-up

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | Carson's five answers to studio intake draft 1's open items. Brief `docs/briefs/studio-intake-followup.md` |
| Approved | Carson DeYoung, 2026-12-10, relayed by the coordinator; his words are in the change note and the decision register (two street addresses redacted, the repository is public) |
| Goal | A confirmed studio line is `measured` (method `studio_model_total`); "may double count the roof area" warns on the Measurements route and the draft quote; the parser reads Carson's built house's `detail.json`; a draft PR on Blender-Suite writes null, not 0 |
| Branch | `claude/studio-intake-followup` |
| Goal files | See "Files" below |
| Effort | Not measured |
| Tier | L (measurements reach customer documents; a product rule changes; migrations 141 and 142) |
| Agents | Explore x1; builder x2 (T1 label and warning, T2 parser); checker x2; reviewer x2 (review, re-check); fixer x1; the coordinator ported the fixes to A30's Measure screen after the main merge and added the done-gate tests |
| Gates | Advisor plan gate: passed with fixes (2026-12-10). Done gate: first call not passed (a real pitch value in test data, Blender-Suite#2 wording, the flag after a hand correction, missing tests); all fixed, see the change note |
| Checks | See the change note |
| Defects found in review | 2 SHOULD-FIX: the Measure screen sent `studio_model_total` back on retract and correct (400); a studio roof area was labelled "Measured on the roof". 2 NIT |
| Exit lines | See the change note |
| Wall clock | Not measured |
| Provider wait, user wait | Not measured |
| Cost | $0: no paid service, purchase or package. Model usage is Carson's own |

## Files

- `db/migrations/141_studio_model_method.sql`, `db/migrations/142_studio_measured.sql`
- `packages/domain/src/measurement.ts`, `packages/domain/src/warnings.ts`, `packages/domain/src/draft.ts`, `packages/domain/src/studio-intake.ts`, `packages/domain/src/studio-pitch.ts` (copied from Blender-Suite, first-party)
- `server/measurements.ts`, `server/studio-intake.ts`
- `app/components/measurements/` (warnings summary, method labels, retract and correct)
- Tests: `packages/domain/test/whole-roof-double-count.test.ts`, `tests/unit/studio-intake.test.ts`, `tests/integration/studio-intake.test.ts`; fixture `fixtures/studio/synthetic-detail-site.json` (synthetic)
- Docs: the brief, the change note, the decision register, `docs/reference/roof-layer-studio-format.md`, `docs/spec/data-model.md`, CURRENT_STATE.md
- Outside this repository: carson14dy/Blender-Suite#2 (`property-model-pipeline/scripts/studio/package_house.py`, `smoke.py`, a test)
