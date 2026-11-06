# Backup, restore and export runbook

This is the P01 part of T9 ([docs/spec/backup-restore.md](../../docs/spec/backup-restore.md)). It covers:
- the database backup;
- the isolated restore with its reconciliation;
- the record export.

P02 adds nightly encryption, the offsite copies to Cloudflare R2 and Backblaze B2, photos, and the timed restore drill by the second operator. Those wait on Carson's accounts and choices, listed at the end.

## Back up the database (on the server)

```bash
/opt/siouxfallsapp/ops/backup/backup.sh
```

- **What it writes:** `/opt/siouxfallsapp/backups/rooftec-<UTC time>.dump`, a custom-format `pg_dump`, with a `.sha256` file beside it. The folder is readable only by its owner.
- **Encryption:** none yet. Until P02 adds it and the offsite copies, keep these files on the server's encrypted disk only (T10 confirms the encryption).

## Restore into an isolated database and reconcile (FX13)

```bash
/opt/siouxfallsapp/ops/backup/restore-check.sh /opt/siouxfallsapp/backups/rooftec-<UTC time>.dump
```

1. Checks the dump against its SHA-256.
2. Restores it into a new database, `rooftec_restore_<time>`, beside the live one. The live database is only read.
3. Runs `node server/cli.js reconcile`, which compares the restore with the live database:
   - every table: the same row count and the same content hash;
   - every foreign key present and validated;
   - row-level security still enabled, forced and with its policies;
   - tenant access afterward: as the app's runtime role, each company sees exactly its own rows, and an unknown company sees none.

It ends with `RECONCILED`, or lists each problem and exits with an error. The restored copy stays for inspection; the script prints the command that drops it.

Run it against a fresh backup, so nothing changes between the backup and the comparison. Changes made after the backup show up as count or hash differences.

## Export the company's records

An Owner/Admin requests `POST /api/exports` while signed in; the export button arrives with the screens. The download is a zip that opens without Rooftec:

| File | What it is |
|---|---|
| `records-summary.pdf` | A readable summary of the open Projects; opens in any PDF reader |
| `csv/<table>.csv` | Every company record, with ids, UTC times and consent flags; opens in any spreadsheet |
| `manifest.json` | Ids, relationships, versions, units, counts, sizes and SHA-256 hashes, and what was left out and why |
| `SHA256SUMS` | Check with `sha256sum -c SHA256SUMS` (Linux) or `shasum -a 256 -c SHA256SUMS` (macOS) |
| `README.txt` | The same instructions, inside the zip |

Each export writes an audit row (`action = export`). A hash proves the bytes, not a signature.

## Waiting on Carson (backup-restore.md open items)

1. The second restore operator, before the first real customer record.
2. Company-owned R2 and B2 accounts. Creating them is Carson's; a session never signs up.
3. The encryption method and who holds the keys.
4. The device for the third copy.
5. Who runs the monthly export test during the pilot.
