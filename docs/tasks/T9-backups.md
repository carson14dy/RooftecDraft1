# Task record: T9, backup part

This is the G7 record. Only measured values appear; anything not measured says so. The records part (export and isolated restore, P01) is in [T9-records.md](T9-records.md).

| Field | Value |
|---|---|
| Task | T9, P02 part: encrypted nightly backups of the database and photos, offsite copies, durability, photo export and the restore drill (Stage B1; size L) |
| Approved | Carson DeYoung, 2026-11-06: work through the plan's tasks in order without approval stops; plan restated and approved the same day |
| Goal | backup-restore.md "Backups at $0", "Restore drill" and "Export"; photo-contract.md item 3 (durable means inside a completed backup); FX13's photo part; S38 as far as this environment allows |
| Session | Claude Code, cloud session: https://claude.ai/code/session_01P7Y4wp3c7ywkEoXoJivsPx |
| Model and effort | Model not written here: this environment keeps model identifiers out of repository files, and the session page shows it. Effort: max (session setting) |
| Branch | claude/admiring-volta-gtlk1p, restarted from main after PR 11 merged |
| Carson's answers (2026-11-06) | The Oracle server is not set up; the R2 and B2 accounts are not created. Offsite copies were built and tested against a local rclone remote |

## Decisions (the implementer's; Carson confirms)

- **Encryption: age** (BSD-3-Clause, a separate tool on the host), to X25519 public keys (backup-restore.md open item 3).
  - Carson makes the key on his own computer and keeps it offline. The server holds only public keys.
  - With no key, a run stays local-only: nothing leaves the server and nothing is marked durable.
- **Durable means inside a completed, verified offsite copy.** A copy on the same server does not survive a wiped host. Until an offsite copy exists, phones keep every photo.
- **Offsite: rclone** (MIT, a separate binary). It copies only, never deletes, and verifies with `rclone check`. Credentials stay in the server's rclone config.
- **Photos and backups live in `/var/lib/rooftec`, not under `/opt/siouxfallsapp`.**
  - The deploy's `rsync --delete` mirrors that folder from git and removes anything else in it. That would have deleted the P01 runbook's default backup folder (`/opt/siouxfallsapp/backups`) and any photos kept there.
  - No deploy had run, so nothing was lost. The rsync now also excludes those two names.
- **The restore drill compares the restore with facts taken inside the dump's own snapshot.** It no longer compares with the live database: the backup itself writes after the dump (durability, audit rows), and the live server keeps changing.
- **Exports come in parts below 4 GB.** fflate writes no ZIP64, so a zip stops at 4 GiB; every part holds every record. The pilot's 2–3 GB of photos fits in one part.

## What was built

- **Migration 006:** `backup_run`, an installation-wide system table on the table guard's list. The app may only read it.
- **Reconcile** (`server/reconcile.ts`): split into `describeDatabase` (facts: counts, hashes, foreign keys, row-level security, company tables, each company's rows) and `compareFacts`. `reconcile(source, restored)` works as before.
- **Backup steps** (`server/backups.ts`, through `server/cli.js`):
  - `backup-start` and `backup-finish`;
  - `backup-snapshot`: holds one read-only snapshot for `pg_dump --snapshot`, and reports the snapshot's facts and synced photos;
  - `mark-durable`;
  - `reconcile-facts`, which reads a file or stdin, because the CLI runs in a container that cannot see host files;
  - `backupNotice`, the Owner's notice rule (PHO-2's 24 hours plus two for the run).
- **`ops/backup/backup.sh`** (rewritten):
  1. the snapshot and dump;
  2. age encryption;
  3. an incremental encrypted photo mirror, each original checked against its SHA-256 first;
  4. rclone copy and check per remote;
  5. durability only after a verified copy;
  6. the outcome recorded, and the last 14 dumps kept.

  It is configured by environment variables, so CI runs it as is.
- **`ops/backup/restore-check.sh`** (rewritten): checksums, decryption with the backup key, a restore into an isolated database, reconcile against the snapshot's facts, then every synced photo decrypted and checked against its SHA-256. It works on the server, or on a laptop against the development stack.
- **Nightly timer:** `rooftec-backup.service` and `.timer`, at 03:17 America/Chicago. The deploy workflow installs them, creates the folders and installs age and rclone when missing. `cloud-init.yaml` does the same on a new server.
- **Export with photo originals:** `photos/<project>/<stage>/<photo id>`, streamed with fflate's `Zip` so originals never sit in memory. Each is hashed again as it is written; the manifest and `SHA256SUMS` come last with those hashes; missing or changed originals are named; `?part=N` serves later parts.
- **Owner screens:** the backup notice in the sidebar, and under the top bar on a phone, plus an "Export records and photos" button: a form post, so the browser streams the zip to disk.
- **constants.md, version 0.4:** PHO-2's 24 hours as a machine-readable value. The golden fixtures' version stamp moved to 0.4; no expected value changed.
- **CI:** the database job installs age and rclone, and fails rather than skips the backup tests without them.
- **Runbooks:** `ops/backup/README.md` (key setup and recovery, offsite remotes, retention, failure notification, the second operator's drill, exports) and Step 8 in `infra/oracle/README.md`.

## Checks

| Check | Result |
|---|---|
| Backup tests, the real scripts end to end (`t9-backups`) | 8 of 8 pass: an encrypted dump and photo mirror, copied offsite, verified, then durable; an incremental second night; no key gives local-only with nothing durable; a failed remote gives a failure, the Owner's alert and nothing durable; a changed original fails the run while the sound photos become durable; a restore from the offsite copy reconciles with the snapshot, with 3 of 3 photos verified; a drill with altered facts fails; tampered files are refused |
| Export and restore tests (`t9-export-restore`) | 14 of 14 pass, now including the photo original in the zip, the 404 for a missing part, and a restore whose rows changed though their count did not |
| All database tests | 105 of 105 pass (PostgreSQL 16 + PostGIS 3.4 locally) |
| Unit tests | 128 of 128 pass, including 6 for the backup notice |
| Playwright, locally | 9 of 9 pass, including the new one: the Owner sees the backup notice, and the sidebar button downloads the zip with the photo original |
| Mutation: durable without a verified offsite copy | 2 backup tests fail |
| Mutation: no hash check on originals | The changed-original test fails |
| Mutation: reconcile ignores changed content | 2 tests fail (export-restore and the drill) |
| Mutation: the drill ignores a failed reconcile | The altered-facts drill test fails |
| Touch targets in the Owner sidebar | 5 controls at 1440 and 390 px, all 48 px tall |
| The timer's calendar spec (`systemd-analyze calendar`) | Valid; the next run is 03:17 Central, 09:17 UTC |
| Typecheck, constants (0.4), secret scan, licences (147 production packages, no copyleft; no new dependency), build, YAML of both workflows and cloud-init | Pass |
| CI on the pull request | Reported in the PR |

## Exit lines and fixtures

| Item | Result |
|---|---|
| FX13 (full) | Passed here: export with photos, PDF and CSV, IDs, versions and a manifest; reopened without Rooftec; isolated restore of database and photos, reconciled; tenant access afterward. **Not run:** the second operator's timed drill from a real offsite copy |
| B1.3, B1.6, F.5, F.6 | Passed for what runs here. The drill on the host by the second operator remains |
| S38 (3 GB set stored, backed up, restored) | **Not run** at 3 GB: this environment's disk allowance. The tests ran with small sets; the 3 GB drill belongs on the host (T10) |
| photo-contract.md item 3 | Built: `durable_at` is set only after a verified offsite copy. A10's wipe test needs the host and the phones (T10) |
| "Uploads stop at the cap" (T9) | Passed in T8 (PHO-1) |

## Limits and findings

- **The deploy would have deleted backups kept under `/opt/siouxfallsapp`.** Fixed before any deploy: data moved to `/var/lib/rooftec`, and rsync excludes the old names.
- **Nothing is offsite or durable until Carson acts:** the age key on his computer with its public key on the server, then the R2 and B2 accounts. Until then runs are local-only and the app says so.
- **Not run against the real stack:** the host scripts' default commands (`docker compose exec …`) have no Docker daemon here. CI ran the same scripts through `docker exec` on its PostgreSQL 18 container; the first real night is on the host (T10).
- **The second operator** is still to be named (backup-restore.md open item 1), before the first real customer record.

## Adversarial review before merge (2026-11-06)

**The review.** Six reviewers each took one risk lens: durability, shell, restore, export, security and infra. Every finding then had one or two skeptics try to refute it, and reproduce it where they could.
- **Result:** 21 findings, all confirmed, none refuted, about a dozen distinct defects.
- **Testing:** every fix has a regression test that failed on the code before it.

| Defect (severity as confirmed) | Fix |
|---|---|
| A mirror copy was trusted just because it existed, and nothing was flushed to disk. After a hard crash, an empty copy could go offsite, verify against itself and be marked durable, and the phone would delete its photo (critical; reproduced on ext4) | Each copy is written under a name unique to the run, flushed with `sync`, then renamed. A sidecar holds the copy's SHA-256 and key-set fingerprint. A copy whose sidecar does not vouch for it is encrypted again from the checked original, or removed so it can never replace a good offsite copy |
| A changed `recipients.txt` never reached the mirror, so after the documented key replacement, "ok" backups held photos nobody could open (high) | The sidecar's key fingerprint differs, so the whole mirror is encrypted again to the new keys and replaces the offsite copies. The runbook says: add the new key, test it, then remove the old one |
| No lock between runs; two runs wrote the same `.part` name (high) | `flock` on `backups/.lock`: a second run ends at once and records nothing. Temporary names are unique per run; leftovers are removed under the lock |
| A lost local mirror made `rclone copy --immutable` fail every night, so no photo was ever durable again (high) | Photo copies go offsite without `--immutable`; the sidecar check means only vouched copies replace remote ones. Dumps keep `--immutable` |
| A client that disconnected mid-export left the stream waiting for `drain` forever, holding the original's file open (medium) | `drain` races `close` and `error`; nothing is written to a closed response; the read stream closes |
| The Owner's backup notice could show another company's photo ids, counts and remote names (high) | The run records a generic `reason`. The app's role may select only status, times, encryption, offsite and reason (column grants in migration 006) |
| Export parts 2 and up could not be reached from the app, and parts could shift between downloads (medium, low) | The export is planned on click (`GET /api/exports/parts`). Several parts get one button each, all pinned to one photo set by `asOf`; each manifest lists its part's photo ids |
| A corrupt original with the right size failed the backup forever, and the phone was never asked to resend it (low) | The run moves it aside (`.corrupt-<time>`). The server then reports it missing, and the phone, which still has the photo, sends it again |
| `KEEP_DUMPS=0` deleted a local-only run's only dump (low) | Refused below 1, recorded as a failed run before any dump is touched. Pruning runs on every outcome; stale work folders are removed |
| The restore drill left the decrypted dump behind when it failed (low) | A folder the script made is removed on every exit; the restored database is always named |
| The export said "kept on the phone" for a missing original that was already durable (low) | The wording now depends on durability; durable photos point to the offsite backups |
| The deploy made the host folders owned by the SSH user, not uid 1000 (low) | `install -o 1000 -g 1000`; `apt-get update` before installing age and rclone |

**Checks after the fixes:**
- database tests 114 of 114, with backups 13 of 13 and export and restore 15 of 15;
- unit tests 134 of 134;
- Playwright 9 of 9.

On the scripts as they stood before the second round, 6 of the new backup tests failed: crash, re-key, lock, moved-aside original, drill cleanup, and the drill itself, broken by the short copy.

## Open items for Carson

1. Make the backup key (`age-keygen`) on your own computer and put its public key on the server once it exists (ops/backup/README.md).
2. Confirm: age encryption; durable only after a verified offsite copy; photos and backups in `/var/lib/rooftec`; corrupt originals moved aside so the phone resends them; photo copies replaced offsite when encrypted again (key change, rebuilt mirror).
3. The golden fixtures' constants-version stamp moved from 0.3 to 0.4 (PHO-2 made machine-readable); no expected value changed.
4. Unchanged: the R2 and B2 accounts, the second operator, the third-copy device, and who runs the monthly export test.

- **S46, numbering across a restore** (added 2026-11-08): acceptance-pack.md assigns the no-reuse-across-a-restore check to T9, but no document number exists while NUM-1 is unset (T14); the test joins the task that sets NUM-1.
- **The S3-compatible blob adapter** (added 2026-11-08): photos still use the local-disk adapter; the S3 adapter waits on Carson's R2 and B2 accounts, as T8's record and the changelog state.

## Time and cost

| Field | Value |
|---|---|
| Wall clock | 14:50 UTC (branch restarted after PR 11) to 15:20 UTC (first records); the review and its fixes to 17:15 UTC; 2 h 25 min in all, including two worker restarts |
| User wait | Not measured (two questions, answered in plan mode) |
| Provider wait | Not measured |
| Cost | Not measured; Carson to fill in from usage |
