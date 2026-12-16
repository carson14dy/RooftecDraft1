# Backup, restore and export

Approved by Carson DeYoung on 2026-11-06 (drafted in session 1).

- **Sources:** plan §17 (durability and export) and §19 (hosting), plus G18, A10/A11 (amended), A11/S45, S38, S6, S46, S48, Dec. 4 and CG21.
- **Exit lines served:** B1.3, B1.6, F.1, F.5, F.6.
- **Tasks:**
  - T9: record export and restore in P01; photos, backups and the offsite copy in P02.
  - T10: host reboot with no loss.

## Targets (G18, recorded)

- **Data loss and recovery.** At most 24 hours of data loss, and recovery within one business day ([constants.md](constants.md) PHO-2).
- **Audit.** The append-only audit of creates, updates, deletes, role changes and exports runs from Stage B.
- **Backups.** Daily and encrypted.
- **Export.** PDF, CSV and photo export.

## Backups at $0 (§19)

- **Database.** A nightly encrypted `pg_dump` goes to the AWS S3 backup bucket through the server's own role, which can add and read backups and cannot delete them. It is then copied to a storage account outside AWS that Carson creates (Backblaze B2 or Cloudflare R2; Carson, 2026-11-17). A third copy goes on a second device.
- **Photos.** Stored in a private AWS S3 bucket as they arrive (Carson, 2026-11-18). Copied, encrypted, to the S3 backup bucket and to the storage account outside AWS the same night.
- **Every other stored file.** Job files and crew papers, model files (ended ones too) and Roof Layer Studio files are in the same bucket, under the same key scheme, and are copied with the photos the same night. The restore drill checks each against its SHA-256, as it checks photos. A missing or changed file fails the night's run; it has no durable mark, because no phone holds it (owner 8; Carson, 2026-12-14: build with the recommended option; he may change it later).
- **Cap.** Uploads stop at the cap (PHO-1).
- **Host.** The pilot runs the same Compose stack on one AWS EC2 server in us-east-2 (Carson, 2026-11-17 and 2026-11-18). The setup files encrypt its disk, and the rehearsal (A53b) confirms it.
- **Later.** Point-in-time restore is step 1 on the spending ladder, not a pilot requirement. WAL archiving to the offsite copy comes after the pilot (A11/S45).
- **Accounts.** All accounts are company-owned (Dec. 4). Carson's AWS account holds the photo bucket and the backup bucket. Creating the storage account outside AWS for the second copy is Carson's step (§2 row 28; Carson, 2026-11-17). A build session never creates accounts.

## Restore drill (A11/S45; setup item 7)

- **Who and when.** A second person named by Carson restores the database plus photos and every other stored file from the offsite copy within one business day, with matching checksums, before the first real customer record.
- **How.** Restore into an isolated environment. Reconcile counts, hashes and relationships, and prove tenant access afterward (FX13).
- **Runbook.** Kept in `ops/`. It documents key recovery, retention and failure notification (A11/S45).
- **Record (A50a, migration 081).** The drill writes one `restore_check` record, pass or fail, after its cleanup, into the live database named by `RESTORE_RECORD_DB` (default `rooftec`). The record never changes the drill's exit code: a drill with no live database to write to prints one line and goes on. Settings, Data and backups shows the last five.
- **Disk.** `ops/backup/backup.sh` records the backups disk's total bytes beside its free bytes (`backup_run.disk_total_bytes`). A run that finds its disk more than 80 percent full (PHO-6; exactly 80 does not warn) raises one bell notice to the Owner and Admins for each crossing.
- **Numbering.** Document numbers are never reused across a restore (S46).

## Export (G18, CG21)

- **What it contains.**
  - The Project export holds a readable PDF, CSV and the photo bundle.
  - It opens without the app and is tested monthly during the pilot.
- **Manifest.**
  - Lists IDs, relationships, versions, units, counts, sizes and SHA-256 hashes, plus any attachments left out and why.
  - A hash proves the bytes, not a signature.
- **What it leaves out.**
  - Customer exports never include internal cost, overhead or profit (S15).
  - Exports are company-scoped (invariant 1) and carry only permitted photos and source data. A denied export right blocks only that source's use (FX14).

## Project bundle (sample 7, 2026-12-16)

- **What it is.** One zip that the Owner or an Admin downloads. It holds everything the app keeps for the chosen jobs, in format `rooftec-bundle/1`, and the zip's README describes the layout. Download it from Settings, below the board, with "Download project bundle" (the sample jobs, or all jobs). The command is `node server/cli.js export-bundle --email <owner> --out <file.zip> [--sample-only | --project <id or job number>...]`.
- **How it is read.** One read-only snapshot, streamed one job at a time. A bundle past the zip's 4 GB limit is refused.
- **What it leaves out.** Auth tables, sessions, passwords, two-factor values and link token hashes stay out, including any inside audit values. So do other members' private notes and notifications.
- **Loading.** `node server/cli.js import-bundle <file.zip> --email <owner>` loads a bundle into an empty company on a local install.
  - **Checks first:** the format, the database version (it must equal the local `schema_version()`) and every file's SHA-256.
  - **The load:** it works as a restore does. Ids, times and history are kept. User triggers are off and foreign keys deferred inside one transaction, and both are restored before commit. This is the one exception to the T12 trigger guard (Carson, 2026-12-16: approved the T12 exception, "Allow loader exception").
  - **Re-runs:** a second load changes nothing.

## Retention and deletion

- **Soft delete.** Deleted records can be restored. Permanent delete is admin-only, is logged, and is blocked once a record has been approved or used (S6).
- **Retention.** `retain_until` is stored on each record (S48). Counsel and the CPA set the two retention numbers (S48) and the PII purge period (S44).
- **Nightly backups are all kept (Carson, 2026-11-29).** The backup bucket has no expiry rule, and the server role cannot delete a backup. An expiry is added only after counsel and the CPA set the retention numbers above. The Index tab (A47) lists the backup history in full, every kept backup and not only the latest, so a longer history stays in reach there.

## Acceptance

- **T9.** The export opens without the app, the second operator restores the 3 GB set, and uploads stop at the cap.
- **FX13** ([acceptance-pack.md](acceptance-pack.md)).
- **S38.** A 3 GB test set is stored, backed up and restored.
- **§4 pass marks.**
  - The restore drill passes.
  - The export reopens without the app.
  - The wipe test re-uploads 100% of photos from the phones.

## Open items

| # | Item | Needed before | Owner |
|---|---|---|---|
| 1 | Name the second restore operator (§2 row 21) | The restore drill; the first real customer record | Carson |
| 2 | The storage account outside AWS for the second copy (Backblaze B2 or Cloudflare R2), and whether it needs a card on file or bills past its free tier (§2 row 28; not verified) | A54 | Carson |
| 3 | Encryption method and who holds the keys. T9 built: age to X25519 public keys; Carson makes the key on his own computer and keeps it offline, the second operator gets a copy, and the server holds only public keys (ops/backup/README.md). Carson confirms | T9 | Implementer, with Carson |
| 4 | Which device holds the third copy | T9 | Carson |
| 5 | The two retention numbers and the PII purge period | Before production use | Counsel, CPA |
| 6 | Who runs the monthly export test during the pilot | T9 | Carson |
| 7 | Disk encryption and reboot behavior on the AWS server | A53b, A54 | Implementer, with Carson |
