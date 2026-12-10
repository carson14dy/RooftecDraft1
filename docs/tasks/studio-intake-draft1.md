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
| Gates | Advisor plan gate: done (2026-12-10). Done gate: see change note |
| Checks | See change note, final run. Numbers are added by the coordinator |
| Defects found in review | 7 SHOULD-FIX fixed, and 1 more (`savedOn`) fixed |
| CI defect | The A15 sweep could not fill `:importId`; fixed by seeding a synthetic import |
| Exit lines | Not run. The brief names no rev 17 exit line. FX03 and FX04 (`t11-draft-quote`) unchanged, no expected value changed |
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
| `npm run typecheck` | See change note, final run |
| `npm test` | See change note, final run |
| `npm run test:integration` (new file, t11-draft-quote, t11-measurements, a30-inspection-*) | See change note, final run. Local database on PostgreSQL 16 with PostGIS (CI uses 18) |
| `npm run secrets:check`, `npm run licenses:check`, `npm run constants:check` | See change note, final run |
| Re-run | `npm run typecheck`; `npx vitest run tests/unit/studio-intake.test.ts`; `npm run test:integration` with `TEST_DATABASE_URL` set |
