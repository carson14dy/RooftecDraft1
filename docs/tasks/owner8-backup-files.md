# Task record: Owner 8, every stored file in the nightly backup

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | Owner lane 8, part 2: the nightly backup and the restore drill cover every blob the app stores (A28's open item of 2026-12-10; exit line B1.6). |
| Approved | Carson DeYoung, 2026-12-14: "for now lets just focus on making the app a private app for just me as the owner with the ability to access and do everything", with blocked features finished on the recommended choice. The coordinator started this lane on 2026-12-15. |
| Tier | L (backups). The advisor's plan gate and done gate ran. No brief was filed and the mission skill was not run: the lane's prompt served as the brief, and the coordinator session built it with one reviewer pass. |
| Goal | Job files and crew papers, model files and Roof Layer Studio files are encrypted into the mirror, copied offsite and verified each night, and the restore drill checks each against its SHA-256. |
| Branch | `claude/owner8-backup`, stacked on `claude/owner8-blob-store` (part 1). |
| Files | `server/backups.ts`, `ops/backup/backup.sh`, `ops/backup/restore-check.sh`. Tests: `tests/integration/owner8-backup-files.test.ts` (new), `tests/unit/backups.test.ts`. Docs: `ops/backup/README.md`, `docs/spec/backup-restore.md`, `docs/plan/open-items.md`, CURRENT_STATE.md, change note. |
| Migration | None. |
| Effort | Not measured |
| Wall clock | Not measured |
| Provider wait, user wait | Not measured |
| Cost | $0 new spend. CI billed minutes: not measured. |

## Checks and defects
- **Red first.** Against the old `backup.sh`, `restore-check.sh` and `server/backups.ts`, all 5 tests of `owner8-backup-files` fail; with the change they pass.
- **Defect found while building.** The first version called the mirror function as an `if` condition, which turns `set -e` off inside it, so a failed `age` would have left a vouched copy of a short file. It now always returns 0 and reports through variables.
- **Test harness.** `spawnSync` left the test's keep-alive socket to the app stale (ECONNRESET on the next request); the new test runs the scripts with async `spawn`, as `a53-backups` does.
- **Local, on PostgreSQL 16 with PostGIS 3.4, age and rclone 1.60** (Docker Hub refused the pinned PostgreSQL 18 image with 429, so CI's PostgreSQL 18 run is the one of record):
  - `npm run typecheck`: clean.
  - `tests/unit/backups.test.ts`: 14 passed, among them the guard that every migration table with a `blob_key` is `photo` or in `STORED_FILE_TABLES`, and that the drill queries each.
  - Integration: `owner8-backup-files` (5), `t9-backups`, `a53-backups`, `a50-settings`, `owner8-s3-job-files`: 5 files, 37 tests passed.
- **Not run.** No backup or drill against production; no `tofu` command.
- **Exit lines.** B1.6 (backups before real customer records): the backup and the drill now cover every stored original; the drill by the second operator is still Carson's (backup-restore.md open item 1). Recorded as not run.
- **Reviewer.** Pass for both parts; its one SHOULD-FIX (an S3 409) is part 1's and fixed there.
- **Done gate.** A drill of a dump from before migration 100 or 140 would have stopped at a table that dump lacks. The drill now asks only the tables the restored database has (`to_regclass`); the guard test checks its table list is `STORED_FILE_TABLES`. Rerun: `owner8-backup-files` and `t9-backups`, 18 passed.
- **After the deploy.** The first night mirrors every existing file. A row whose original is not where the store reads (for example, a file filed on disk before `PHOTO_BUCKET` was set) fails that run by design, with "job file <id>'s original could not be read from the photo bucket" in the journal.
