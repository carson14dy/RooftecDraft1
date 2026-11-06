# Backup, restore and export runbook

T9 ([docs/spec/backup-restore.md](../../docs/spec/backup-restore.md)), for Carson and the second restore operator.

| What | Where |
|---|---|
| Photo originals | `/var/lib/rooftec/photos` on the server, content-addressed: `companies/<company>/photos/<aa>/<sha256>` |
| Backups | `/var/lib/rooftec/backups`: `db/` (dumps), `photos/` (the encrypted photo mirror), `recipients.txt`, `backup.env` |
| The nightly job | `ops/backup/backup.sh`, run by the systemd timer `rooftec-backup.timer` at 03:17 Sioux Falls time |
| The restore drill | `ops/backup/restore-check.sh` |

Both folders sit outside `/opt/siouxfallsapp` on purpose: each deploy mirrors that folder from git and removes everything else in it.

## What the nightly backup does

1. **Snapshot.** Records the run, then holds one database snapshot. `pg_dump` saves exactly that snapshot, and the same snapshot gives:
   - its facts (row counts, content hashes, relationships, row-level security, each company's rows), which the restore drill checks against;
   - its synced photos.
2. **Encrypt.** Encrypts the dump and the facts with [age](https://age-encryption.org) to the public keys in `recipients.txt`. The server never holds the private key.
3. **Photo mirror.** Copies each new photo original into the mirror, checked against its SHA-256 first and encrypted as its own file. Originals never change, so old ones are never rewritten.
4. **Offsite.** Copies the new files to each remote in `RCLONE_REMOTES` with [rclone](https://rclone.org), then verifies the copies there. It only adds files and never deletes them.
5. **Durable.** Marks the photos inside this backup durable, once at least one remote has verified. Only then may the crew phones let go of them (photo-contract.md item 3).
6. **Record.** Records the outcome, which Owner/Admin sees in the app, and keeps the newest 14 local dumps (`KEEP_DUMPS`).

The outcome is one of three:

| Status | Meaning |
|---|---|
| `ok` | Encrypted, copied offsite and verified; photos marked durable |
| `local_only` | No key in `recipients.txt` (the dump stays on the server, unencrypted) or no offsite remote. Nothing leaves the server; no photo is marked durable, so the phones keep them |
| `failed` | A step failed: a missing or changed original, a failed offsite copy, a stopped run. The reason is recorded; photos already verified offsite are still marked durable |

Run it by hand with:

```bash
sudo systemctl start rooftec-backup
```

```bash
journalctl -u rooftec-backup -n 50
```

## One-time setup (Carson)

### 1. The backup key: backup-restore.md open item 3

On **your own computer**, not the server:

```bash
age-keygen -o rooftec-backup-key.txt
```

The file holds the private key and, in a comment, the public key (`age1…`).
- Keep the file offline: a password manager plus a printed copy in a safe place.
- Give a copy to the second restore operator once named.
- **Without this file, no backup can be read.** If it is lost, make a new key, put its public key on the server, and keep looking for the old one: older backups need it.

Put **only the public key** on the server:

```bash
ssh ubuntu@YOUR_SERVER 'echo "age1...your public key..." >> /var/lib/rooftec/backups/recipients.txt'
```

One key per line. Add the second operator's key the same way if they make their own.

### 2. Offsite copies: open item 2, once you create the accounts

Create a Cloudflare R2 bucket and a Backblaze B2 bucket in the company's name. Check whether either needs a card or bills past its free tier first (§2 row 28); the 8 GB photo cap (PHO-1) keeps the photos small. Then, on the server:

```bash
rclone config
```

Make two remotes, `r2` (S3 provider, Cloudflare) and `b2`. Give each the narrowest key the provider allows for its bucket. The keys stay in `~/.config/rclone/rclone.conf` on the server, never in git or chat. Then set the remotes in `/var/lib/rooftec/backups/backup.env`:

```bash
RCLONE_REMOTES="r2:rooftec-backups b2:rooftec-backups"
```

Run the backup by hand once and check that it ends `backup ok`.

### 3. Retention

- **Local:** the newest 14 dumps; the photo mirror is kept whole.
- **Offsite:** the script never deletes anything there. Bucket lifecycle rules wait for the retention numbers that counsel and the CPA set (backup-restore.md open item 5).

## Failure notification (A11/S45)

- **In the app:** Owner/Admin sees a notice in the sidebar when:
  - the last backup failed (with its reason);
  - no backup has completed within PHO-2's 24 hours, plus two hours for the run itself;
  - backups stay local-only.
- **On the server:** `systemctl status rooftec-backup` and `journalctl -u rooftec-backup`. The timer runs a missed night at the next start.

## The restore drill: second operator, within one business day

Use the offsite copy, on a computer with Docker, `age` and `rclone`, and a clone of this repository.

1. **Download the newest backup and the photo mirror:**

   ```bash
   rclone copy r2:rooftec-backups/db ./drill/db --include "rooftec-<STAMP>.*"
   ```

   ```bash
   rclone copy r2:rooftec-backups/photos ./drill/photos
   ```

2. **Start an empty stack** from the repository (`npm run stack`, ops/compose.yaml).
3. **Run the check** with the backup key:

   ```bash
   AGE_IDENTITY=~/rooftec-backup-key.txt COMPOSE_FILE=ops/compose.yaml ops/backup/restore-check.sh ./drill/db/rooftec-<STAMP>.sha256
   ```

   `COMPOSE_FILE=ops/compose.yaml` points it at the development stack. On the server, leave it out.
4. **Read the result.** It must end with both of these lines:
   - `RECONCILED: counts, hashes, relationships and tenant access match.`
   - `PHOTOS VERIFIED: N originals match their SHA-256.`

   Any `PROBLEM`, `MISSING` or `MISMATCH` line fails the drill.
5. **Record it.** Write the time taken and the result in a task record (`docs/tasks/`). Then drop the restored database and delete the decrypted files; the script prints both.

The drill compares the restore with the facts saved inside the backup itself, so changes on the live server since then do not matter.

## Back up and check now (P01 commands, still valid)

```bash
node server/cli.js reconcile <restored database>
```

This compares a restored copy with the live database as it stands now. Run it only on a quiet server; the drill above is the real test.

## Export the company's records and photos

Owner/Admin: **Export records and photos** in the sidebar (`POST /api/exports`). The download is a zip that opens without Rooftec:

| File | What it is |
|---|---|
| `records-summary.pdf` | A readable summary of the open Projects |
| `csv/<table>.csv` | Every company record, with ids, UTC times and consent flags |
| `photos/<project>/<stage>/<photo id>.<ext>` | The photo originals, byte for byte, hashed again as written |
| `manifest.json` | Ids, relationships, versions, units, counts, sizes and SHA-256 hashes, and what was left out and why |
| `SHA256SUMS` | Check with `sha256sum -c SHA256SUMS` (Linux) or `shasum -a 256 -c SHA256SUMS` (macOS) |
| `README.txt` | The same instructions, inside the zip |

- **Parts:** a zip stops at 4 GB. Past that, the export comes in parts (`?part=2`, …), each with every record; the `x-rooftec-export-part` header says "1 of 2".
- **Audit:** each export writes an audit row (`action = export`).
- A hash proves the bytes, not a signature.

## Waiting on Carson (backup-restore.md open items)

1. The backup key, generated on your computer, with its public key on the server (item 3).
2. Company-owned R2 and B2 accounts. Creating them is yours; a session never signs up (item 2).
3. The second restore operator, before the first real customer record (item 1).
4. The device for the third copy (item 4).
5. Who runs the monthly export test during the pilot (item 6).
