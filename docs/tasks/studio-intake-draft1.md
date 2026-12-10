# Task record: Roof Layer Studio intake, draft 1

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | Roof Layer Studio intake, draft 1: on a job, the Owner or an Admin loads a studio project file (or the pipeline's `detail.json`), sees a preview, and saves it. Its measurements arrive as draft lines and a person with `measurement.write` confirms them. Brief `docs/briefs/studio-intake-draft1.md` |
| Approved | Carson DeYoung, 2026-12-10: "The estimates and measurements will be coming from my roof layer studio artifact in a form on the server. i am still working on the kinks but you can implement it as a draft 1 on rooftec." and "just do recommended." Relayed by the coordinator, 2026-12-10: "you can pull from its knowledge and base so far to put it into place." and "Make sure it's just a copy." |
| Goal | The brief's acceptance checks: the raw file kept unchanged; draft lines are not measurements and never reach a customer line; confirm writes a `measurement` row labelled `entered`; a re-import does not overwrite a confirmed value; an accepted version's pins do not change; the estimate is seen only by `cost.read` roles |
| Branch | `claude/studio-intake-draft1` |
| Goal files | See "Files" below |
| Effort | Not measured |
| Tier | L (measurements feed pricing; a product rule on draft and measured values; migration 140) |
| Agents | Explore x3; builder x4 tickets (T1 parser, T1b detail.json, T2a migration and action, T2a-2 widen, purge and export, T2b routes and tests, T3 screen, T3b words) plus a fixer x1; reviewer x2 passes; checker |
| Gates | Advisor plan gate: done (2026-12-10). Done gate: passed (2026-12-10) after the records, the screenshot setting and a merge of main |
| Checks | All local checks pass (below); database result from CI's PostgreSQL 18 shards |
| Defects found in review | 7 SHOULD-FIX fixed, and 1 more (`savedOn`) fixed |
| CI defect | The A15 sweep could not fill `:importId`; fixed by seeding a synthetic import |
| Exit lines | Passed (tests/integration/studio-intake.test.ts unless named): B1.2 the same file again gives the same set; B1.3 RLS hides another company's sets, the raw file is stored by its SHA-256 under the company and travels in the export; B1.5 import refused 403 for every role but the Owner/Admin, confirm 403 for the General contractor; B2.3 a 0, missing, negative, out-of-range or rounds-to-0 studio value stays unknown (tests/unit/studio-intake.test.ts) and only a person confirms a 0 on purpose; C.1 unknown vs zero and accepted-version immutability (a confirm after acceptance leaves the pinned measurements as they were); C.2 a draft line gives an unknown customer line in the draft quote, and the studio estimate never prints; F.3 the estimate goes only to cost.read roles, never the General contractor (a15-sweeps too); F.5 t9-export-restore carries the raw studio file; F.8 $0 new spend. FX03 and FX04 (t11-draft-quote) unchanged, no expected value changed |
| Wall clock | Not measured |
| Provider wait, user wait | Not measured |
| Cost | $0: no paid service, purchase or package. Model usage is Carson's own |

## Files

- `packages/domain/src/studio-intake.ts`, `packages/domain/src/index.ts`
- `db/migrations/140_studio_intake.sql`
- `server/studio-intake.ts`, `server/api.ts`, `server/authorize.ts`, `server/measurements.ts` (exports `chainHead`), `server/export.ts`, `server/reconcile.ts`, `server/index-delete.ts`
- `app/routes/project-studio-import.tsx`, `app/routes.ts`
- `public/words/en.json`, `public/words/es.json`
- `tests/unit/studio-intake.test.ts`, `tests/unit/authorize.test.ts`, `tests/unit/client-bundle.test.ts`
- `tests/integration/studio-intake.test.ts`, `tests/integration/a47-purge.test.ts`, `tests/integration/t9-export-restore.test.ts`, `tests/integration/a15-sweeps.test.ts`
- `fixtures/studio/*.json` (synthetic only)
- `docs/reference/roof-layer-studio-format.md`, `docs/spec/data-model.md`, `docs/spec/permissions.md`, `docs/briefs/studio-intake-draft1.md`

## Checks

| Check | Result |
|---|---|
| `npm run typecheck` | Pass, exit 0 |
| `npm test` | Pass: 214 files, 3705 tests (1 file, 5 tests skipped) |
| Database tests, file by file on local PostgreSQL 16 + PostGIS 3.4 | Pass: studio-intake, t11-draft-quote (FX03, FX04 unchanged), t11-measurements, a30-inspection-api, a47-purge, t9-export-restore, a15-sweeps (19 of 19). The full local run printed no summary while sharing the database and is not counted; CI's three PostgreSQL 18 shards are the record |
| `npm run secrets:check`, `npm run licenses:check`, `npm run constants:check`, `npm run build` | Pass |
| Re-run | `npm run typecheck`; `npx vitest run tests/unit/studio-intake.test.ts`; `npm run test:integration` with `TEST_DATABASE_URL` set |

## Late additions (2026-12-10)

- `tests/e2e/studio-intake.spec.ts`: the Owner previews, saves and confirms; illustrative lines stay unconfirmable; the General contractor sees no estimate and cannot import; no sideways scroll at 1440 and 390 px. Passed locally (2 of 2) and in CI on 08c5e55.
- Defects after review: lines tables hidden at 390 px (fixed); the export test still sent a file name (fixed). CI on 08c5e55: every job passed.
- A28 link (after A28 merged, 2026-12-10): `studio_import.model_file_id`, set at save to the job's live model file; test "the job's model file (A28)" in tests/integration/studio-intake.test.ts. Local checks after the main merge: typecheck clean; `npm test` 3922 passed; studio-intake 27, plus t9-export-restore, a15-sweeps, a47-purge, a28-model-file and t11-draft-quote 138 passed; studio e2e 2 of 2.
