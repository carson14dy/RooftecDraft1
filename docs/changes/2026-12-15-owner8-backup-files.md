## 2026-12-15: Owner 8, every stored file in the nightly backup and the restore drill

Task record: [docs/tasks/owner8-backup-files.md](../tasks/owner8-backup-files.md). Branch `claude/owner8-backup`, stacked on `claude/owner8-blob-store` (part 1).

A28's open item (2026-12-10): the nightly backup mirrored photos only, so job files and model files were in the export but not in the backup, and the restore drill never checked them. Carson, 2026-12-14: the app is his alone for now, and blocked features are finished with the recommended choice.

### What changed
- **`server/backups.ts`.**
  - `backup-snapshot` also prints `FILE <kind> <id> <key> <sha256>` for every other stored original, from the same snapshot as the dump: `job_document` (job files and crew papers), `job_model_file` (ended ones too) and `studio_import`. The tables are listed once, in `STORED_FILE_TABLES`.
  - `PHOTO` lines, `mark-durable` and the photo counts in `backup_run` are unchanged.
  - The Owner's reasons (`publicReason`) name a stored file in its own words ("a stored file's original is missing on the server", "… did not match its fingerprint and was left in place", and the photo-bucket and key cases). The photo reasons now match only a photo's line, so a file's problem never reads as a photo's.
- **`ops/backup/backup.sh`.**
  - The mirror step is one function, `mirror_one`, run for each photo and each other file. It is never called as a condition, so `set -e` still stops the run on any failed `age` or `sync`.
  - A photo keeps its handling exactly: a changed original on disk is moved aside for the phone to send again, and it is marked durable once offsite.
  - A stored file has no phone behind it: a missing or changed original fails the run and is left where it is; a good earlier copy stays in the mirror. No durable mark.
  - The files share the photos' mirror folder (`photos/`) and offsite path, since they share one key scheme.
  - The summary adds "N of M other stored files in the backup, N new".
- **`ops/backup/restore-check.sh`.** Step 5 checks every synced photo and every stored file of the restored database against its SHA-256: `PHOTOS VERIFIED` as before, then `FILES VERIFIED: N stored files match their SHA-256.` A missing, unreadable or mismatched file prints `MISSING`, `UNREADABLE` or `MISMATCH` with its kind and fails the drill. A dump from before a table's migration (100 or 140) lacks that table; the drill asks only the tables the restored database has. The drill's record reads "photos and stored files verified" on a pass and "stored files did not verify" on that failure.
- **Docs.** `ops/backup/README.md`, `docs/spec/backup-restore.md`, `docs/plan/open-items.md` (A28's second item closed; "Owner 8" items 2 to 4).
- No migration, no infra change, nothing new offsite. Nothing was run against production; no `tofu` command was run.

### Choices made for Carson
1. Carson, 2026-12-14: build with the recommended option; he may change it later. One mirror for every original: the files sit in the photos' mirror folder and offsite path.
2. Carson, 2026-12-14: build with the recommended option; he may change it later. A missing or changed stored file fails the night's run (the more protective option) and is left in place.

### Found, not built
The project export carries photos, job files and model files but not Roof Layer Studio files (`docs/plan/open-items.md`, "Owner 8" item 4).

### Checks
See the task record.
