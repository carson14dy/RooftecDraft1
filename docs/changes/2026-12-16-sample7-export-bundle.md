## 2026-12-16: Sample 7, part 1: download the project bundle

Branch `claude/sample7-export-bundle` (PR 326). Brief: `docs/briefs/sample7-export-bundle.md`. Task record: `docs/tasks/sample7-export-bundle.md`.

### Scope

**Settings.** Below the board, the Owner/Admin sees "Download project bundle". It downloads the sample jobs by default; All jobs is the other choice.

**Command.** `node server/cli.js export-bundle --email <owner> --out <file.zip> [--sample-only | --project <id or job number>...]`. With no flag it exports all jobs.

**The zip (format `rooftec-bundle/1`)** holds:
- `bundle.json`: the manifest, with every file's SHA-256;
- `projects/<job>/project.json`: the job's records table by table, people, history and the audit rows;
- `documents/`: the job's documents as the app serves them;
- `signatures/`: the returned signed files, with the signing records;
- `photos/<stage>/`: the photo originals, with `photos.json`;
- `models/`;
- `csv/`;
- `README.md`.

**How it is read.** One read-only, repeatable-read snapshot, streamed one job at a time. A bundle over the zip's 4 GB limit is refused in plain words.

**What it leaves out:**
- auth tables, sessions, passwords, two-factor values and link token hashes, including those inside audit JSON;
- other members' private notes, tasks and lists;
- notifications.

No migration.

### Decisions

- **Carson's recommended choice** (coordinator's design, 2026-12-16; "just do recommended"):
  - an Owner action in Settings, plus a CLI command;
  - the sample jobs by default in Settings;
  - the layout above.
- **Lane, 2026-12-16 (recommended):**
  - The CLI with no flag exports all jobs, while the Settings control defaults to the sample jobs.
  - The exporting member's own notes and tasks, and the job's step log, come in.
  - Caption and camera pose read "not recorded": the app stores neither.
- **Lane, 2026-12-16 (recommended), for part 2:** the import loads rows as a restore does (ids, times and audit kept), not by replaying each service. A replay makes new hashes, times and audit rows. Carson can say otherwise.

### Checks

- **Typecheck and unit tests:** passed.
- **Database test** (`tests/integration/sample7-bundle.test.ts`): 13 of 13 on local PostgreSQL 16.
- **End-to-end** (`tests/e2e/sample7-bundle.spec.ts`): 1 of 1 locally.
- **Real CLI export of the sample:** 8 jobs, 173 files, and every hash matched. This ran on the development path and the production path.
- CI on PR 326 is the evidence of record.
