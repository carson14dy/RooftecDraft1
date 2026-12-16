## 2026-12-16: Sample 7, part 2: load a project bundle into a local Rooftec

Branch `claude/sample7-import-bundle`. Brief: `docs/briefs/sample7-export-bundle.md`. Task record: `docs/tasks/sample7-export-bundle.md`.

### Scope

**Command.** `node server/cli.js import-bundle <file.zip> --email <the target company's Owner or Admin>`.

**Order of work.** It streams the zip into a temporary folder, then checks the format (`rooftec-bundle/1`), the database version and every file's SHA-256. Only then does it load. Any refusal is in plain words, before anything is written.

**What it loads.** The rows go into the person's company, which must hold no jobs other than the bundle's.
- Ids and times are kept. The audit history is kept with new audit numbers in the original order; the step log's sequence numbers are renumbered the same way.
- The source company's id becomes the target's.
- Rows that bootstrap already made (area, stages, lead sources, team) are matched by name.
- The exporting Owner becomes the importing person.
- Everyone else becomes a name-only, revoked member who cannot sign in.

**Files.** Photos, model files and job files go through the blob store's checked put. The row takes the key the store returns.

**Afterwards.** Sequences and the job counter move past the imported values. One audit row, action `import`, records the load (migration 375).

**Re-runs.** A second run prints "Already loaded: nothing changed."

### How rows are loaded (the T12 exception)

- **Mechanism.** One transaction as the database owner. User triggers on the loaded tables are switched off, and their foreign keys are made deferrable. The rows are inserted, then every foreign key is checked (`set constraints all immediate`). Deferrability and triggers are restored before commit. Any failure rolls the whole load back.
- **Why.**
  - The insert triggers would renumber jobs, clear the sample flag and write new audit rows.
  - The state guards refuse rows that arrive already synced or accepted.
  - Replaying each service would make new hashes, times and audit rows, so the audit could not be kept.
- **The guard.** `tests/unit/no-trigger-bypass.test.ts` names `server/bundle-import.ts` as its one exception. The exception allows user triggers only and never the replication role. The file must switch them on again. The database test proves none is left off after a success or a failure.

### Decisions

- **Lane, 2026-12-16 (recommended; Carson can say otherwise):**
  - Load as a restore does, rather than replaying services.
  - Match people as above.
  - Keep migration 375 inside the lane's block 370-379, because another lane used 370.
- **Needs Carson's yes:** the T12 exception above. It is a product-rule change.

### Checks

- **Typecheck and unit tests:** typecheck passed; `npm test` passed (381 files).
- **Bundle import unit tests** (`tests/unit/bundle-import.test.ts`): 27 of 27.
- **Database tests** (`sample7-import.test.ts` and `sample7-bundle.test.ts`): 24 of 24 on local PostgreSQL 16. They cover:
  - every refusal, with nothing written;
  - rollback after a forced failure, with no trigger or key left altered;
  - a re-run that changes nothing;
  - a target whose own audit numbers overlap the bundle's;
  - round trips of the sample jobs and of two real jobs, including the job counter.
- **Real CLI run:**
  - Export the sample from one database, then import it into a freshly migrated and bootstrapped one. Result: "Loaded 8 projects (P-90001 … P-90008): 1243 rows, 126 stored files, 5 binary cells."
  - A second run: "Already loaded: nothing changed."
  - The first run had found the audit-number clash that is now fixed.
- **Review:** 2 blockers (a key taken from the JSON; secret columns supplied by the bundle) and 4 should-fixes. All are closed on re-check. The NITs left are listed in the task record.
- CI on the pull request is the evidence of record.
