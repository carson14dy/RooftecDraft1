# Backup, restore and export runbook

T9 ([docs/spec/backup-restore.md](../../docs/spec/backup-restore.md)), for Carson and the second restore operator.

| What | Where |
|---|---|
| Originals: photos, job files and crew papers, model files, Roof Layer Studio files | In the S3 photo bucket (`PHOTO_BUCKET` set), or until then on the server in `/var/lib/rooftec/photos`; either way content-addressed, one key scheme for all of them: `companies/<company>/photos/<aa>/<sha256>`, or `companies/<company>/areas/<area>/photos/<aa>/<sha256>` for a job with an area |
| Backups | `/var/lib/rooftec/backups`: `db/` (dumps), `photos/` (the encrypted mirror of every original, photos and other files alike), `recipients.txt`, `backup.env` (copy `backup.env.example`) |
| The nightly job | `ops/backup/backup.sh`, run by the systemd timer `rooftec-backup.timer` at 03:17 Sioux Falls time |
| The restore drill | `ops/backup/restore-check.sh` |

Both folders sit outside `/opt/siouxfallsapp` on purpose: each deploy mirrors that folder from git and removes everything else in it.

## What the nightly backup does

1. **Snapshot.** Records the run, then holds one database snapshot. `pg_dump` saves exactly that snapshot, and the same snapshot gives:
   - its facts (row counts, content hashes, relationships, row-level security, each company's rows), which the restore drill checks against;
   - its synced photos;
   - every other stored original (owner 8, 2026-12-15): the job files and crew papers (`job_document`), the model files, ended ones too (`job_model_file`), and the Roof Layer Studio files (`studio_import`). `STORED_FILE_TABLES` in `server/backups.ts` names them, and a unit test fails when a migration adds a table with a `blob_key` that is not there.
2. **Encrypt.** Encrypts the dump and the facts with [age](https://age-encryption.org) to the public keys in `recipients.txt`. The server never holds the private key.
3. **Mirror.** Keeps one encrypted copy of each original: each synced photo and each other stored file. The same bytes are one original and one copy. With the S3 photo store on (`PHOTO_BUCKET`), each new original is read from the photo bucket through the server's role (get only: the role cannot list or delete there, and nothing is ever written to that bucket). Its SHA-256 is checked before it is encrypted. An original that cannot be read, or does not match, fails the run and is never copied or marked durable.
   - **Sidecar check.** A copy counts only when its sidecar (`<copy>.meta`) vouches for it: the copy's own SHA-256 and the set of keys it was encrypted to.
   - **Encrypted again.** A copy that fails the check is encrypted again from the original, which is checked against its SHA-256 first. A crash can leave a copy short, the disk can change it, or `recipients.txt` can change.
   - **Flushed to disk** before it gets its name, so a hard crash cannot leave a short copy that looks finished.
4. **Offsite, twice.** Copies the dump and the whole mirror with [rclone](https://rclone.org), then verifies the copies there.
   - **First copy:** the S3 backup bucket (`BACKUP_BUCKET`), reached through the server's own role. No key is in any file; the role can add, read and list there and cannot delete.
   - **Second copy:** the storage account outside AWS (`SECOND_COPY_REMOTES`). With no second-copy setting the run still succeeds and records "second copy: not configured". A second copy that fails fails the run, which raises the notice in the app.
   - `RCLONE_REMOTES` still takes any further remotes.
   - It never deletes anything offsite.
   - A dump is never changed once there.
   - A copy that was encrypted again replaces the remote one. That is the same original, checked against its SHA-256. Sidecars stay on the server.
5. **Durable.** Marks the photos inside this backup durable, once at least one remote has verified. Only then may the crew phones let go of them (photo-contract.md item 3). The other files have no durable mark, because no phone holds them; a file that is missing or changed fails the run instead.
6. **Record.** Records the outcome, which Owner/Admin sees in the app, the free space left on the backups disk (`backup_run.free_disk_bytes`) and the second copy's result (`backup_run.second_copy`: `ok`, `failed`, `not_configured` or `skipped`), and keeps the newest 14 local dumps (`KEEP_DUMPS`, 1 or more).

**More than one run.** One run at a time: a run that finds another still going ends at once (`backup skipped`) and records nothing. A run that stopped half way leaves nothing behind that counts: the next run removes its work folder and half-written copies.

**A corrupt original.** When a photo's original on the server no longer matches its SHA-256, the run moves it aside as `<file>.corrupt-<time>`, not deleting it. The server then reports the original missing, and the phone that took the photo sends it again: the phone still has it, because the photo was never marked durable.

**A corrupt or missing file.** A job file, model file or studio file has no phone to send it again. When its original is missing, or no longer matches its SHA-256, the run fails with "job file <id>'s original …" (or model file, studio file) and leaves the file where it is; a good earlier copy in the mirror is kept. Restore it from the mirror (decrypt `photos/<key>.age` with the backup key into the same key under `/var/lib/rooftec/photos`), and the next night is whole again. The app's notice says "a stored file's original …", never a photo's.

The summary line counts both: "N photos in the backup, N new, N marked durable; N of M other stored files in the backup, N new".

The outcome is one of three:

| Status | Meaning |
|---|---|
| `ok` | Encrypted, copied offsite and verified; photos marked durable |
| `local_only` | No key in `recipients.txt` (the dump stays on the server, unencrypted) or no offsite remote. Nothing leaves the server; no photo is marked durable, so the phones keep them |
| `failed` | A step failed: a missing or changed original, a failed offsite copy (either of the two), a stopped run. The full reason goes to the server's journal; photos already verified offsite are still marked durable |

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
- **Without this file, no backup can be read.** If it is lost, make a new key and add its public key to the server. Older dumps still need the old key.

**Changing keys.** Adding or removing a line in `recipients.txt` makes the next night encrypt every photo copy again to the new set. Each copy then replaces its offsite copy (up to the whole 8 GB once).
- **Add the new key first.** Test it with the restore drill, and only then remove the old key's line.
- **Dumps keep their keys.** Each dump stays encrypted to the keys of its own night.

Put **only the public key** on the server. Port 22 is closed, so use the AWS console's browser terminal (EC2, the server, Connect, Session Manager; then `sudo -iu ubuntu`):

```bash
echo "age1...your public key..." >> /var/lib/rooftec/backups/recipients.txt
```

One key per line. Add the second operator's key the same way if they make their own.

### 2. The offsite copies: the S3 backup bucket, then the storage account outside AWS

**First copy: the S3 backup bucket, no key.** The OpenTofu files (`infra/aws/`) already made it, and the server's role may add, read and list there and cannot delete. Copy the example settings and put the names in (they are names, not secrets; take them from `tofu output`):

```bash
cp /opt/siouxfallsapp/ops/backup/backup.env.example /var/lib/rooftec/backups/backup.env
```

Then edit it: `BACKUP_BUCKET` is `backup_bucket`, `PHOTO_BUCKET` is `photo_bucket`, `AWS_REGION` is `us-east-2`. Set `PHOTO_BUCKET` only when the app itself uses the S3 photo store (A52b); while photos are on the server's disk it stays commented out. rclone reads the role's short-lived credentials from the server's metadata service by itself (`env_auth`): no access key goes in this file or in `rclone.conf`.

**Second copy: the storage account outside AWS (you create it; a session never signs up).** Open item 2 in backup-restore.md.

1. In the company's name, create an account at Backblaze B2 or Cloudflare R2. Before you enter a card, check on the provider's own pricing page whether the account needs one and whether it bills past its free tier (§2 row 28; not verified here). The 8 GB photo cap (PHO-1) keeps the photos small. A paid tier needs your yes first.
2. Make one bucket, for example `rooftec-backups`, private.
3. Make one storage key that can use only that bucket (the narrowest the provider allows). Copy it once into a password manager. Never put it in chat, in git or in `backup.env`.
4. On the server (the AWS console's browser terminal, `sudo -iu ubuntu`), give rclone the key:

   ```bash
   rclone config
   ```

   Make one remote, `b2` (Backblaze B2) or `r2` (an S3 remote with provider Cloudflare). The key stays in `~/.config/rclone/rclone.conf` on the server.
5. Name it in `/var/lib/rooftec/backups/backup.env`:

   ```bash
   SECOND_COPY_REMOTES="b2:rooftec-backups"
   ```

Run the backup by hand once (`sudo systemctl start rooftec-backup`) and check that it ends `backup ok` with `second copy: ok`. Until the second account exists, every run says `second copy: not configured`, which is not an error.

**Outside uptime check (you create it).** A server that is completely down can tell nobody, so a free outside check emails you (plan 3.4, item 12).
1. Create a free account at an uptime-check service of your choice. No service was verified here; a paid tier is never chosen without your yes.
2. Add one check that loads `https://app.rooftecstudio.com/healthz` every few minutes and emails you when it fails.
3. Look at its first email, so you know it reaches you.

### 3. A rebuilt or replaced server

0. Deploy the app first, with `deploy/.env` complete (`ROOFTEC_DB_LOGIN_SECRET` included), and let it start once. A dump carries no roles: the app's migrations create `rooftec_app` and `rooftec_auth`, which the dump's GRANT lines name (`rooftec_web` is created then too; it holds only a membership, which a dump never names). Without them `pg_restore --exit-on-error` stops.
1. Restore the newest dump with the restore drill.
2. Copy the originals back into `/var/lib/rooftec/photos`: photos either from the phones (they resend any photo the server does not have, A10) or decrypted from the offsite mirror with the backup key; job files, model files and studio files only from the mirror.
3. Optionally, before the first night, seed the local mirror from a remote. This saves sending every copy offsite again:

   ```bash
   rclone copy b2:rooftec-backups/photos /var/lib/rooftec/backups/photos
   ```

   Copies without sidecars are encrypted again and replace the remote ones; nothing is lost either way.

### 4. Retention

- **Local:** the newest 14 dumps; the mirror is kept whole.
- **Offsite:** the script never deletes anything there. Bucket lifecycle rules wait for the retention numbers that counsel and the CPA set (backup-restore.md open item 5).

## Failure notification (A11/S45)

- **In the app:** Owner/Admin sees a notice in the sidebar, and under the top bar on a phone, when:
  - the last backup failed, with a short reason. Photo ids, counts and remote names stay in the server's journal, because the runs cover every company on the server;
  - no backup has completed within PHO-2's 24 hours, plus two hours for the run itself;
  - backups stay local-only;
  - the backups disk is more than PHO-6's 80 percent full after a run (A50a). This is a bell notice, raised once each time the disk crosses the line. Settings, Data and backups shows the disk's figure and the last five restore checks.
- **On the server:** `systemctl status rooftec-backup` and `journalctl -u rooftec-backup`. The timer runs a missed night at the next start.

## The restore drill: second operator, within one business day

Use an offsite copy (the storage account outside AWS shown here; the S3 backup bucket works the same with an AWS sign-in), on a computer with Docker, `age` and `rclone`, and a clone of this repository.

1. **Download the newest backup and the mirror:**

   ```bash
   rclone copy b2:rooftec-backups/db ./drill/db --include "rooftec-<STAMP>.*"
   ```

   ```bash
   rclone copy b2:rooftec-backups/photos ./drill/photos
   ```

2. **Start an empty stack** from the repository (`npm run stack`, ops/compose.yaml).
3. **Run the check** with the backup key:

   ```bash
   AGE_IDENTITY=~/rooftec-backup-key.txt COMPOSE_FILE=ops/compose.yaml ops/backup/restore-check.sh ./drill/db/rooftec-<STAMP>.sha256
   ```

   `COMPOSE_FILE=ops/compose.yaml` points it at the development stack. On the server, leave it out.
4. **Read the result.** It must end with all three of these lines:
   - `RECONCILED: counts, hashes, relationships and tenant access match.`
   - `PHOTOS VERIFIED: N originals match their SHA-256.`
   - `FILES VERIFIED: N stored files match their SHA-256.` (job files and crew papers, model files, Roof Layer Studio files; owner 8)

   Any `PROBLEM`, `MISSING` or `MISMATCH` line fails the drill.
5. **Record it.** Write the time taken and the result in a task record (`docs/tasks/`). Then drop the restored database; the script names it.
   - **The app's own record (A50a):** after cleaning up, the script writes one `restore_check` row (passed or failed) to the database named by `RESTORE_RECORD_DB`, default `rooftec`, through the same psql it uses. Settings, Data and backups shows it. If that write fails, for example on a drill computer with no Rooftec database or a server before migration 081, the script prints one line and its result and exit code stay as they are.
   - **Decrypted files** are removed when the script ends, pass or fail. If you set `RESTORE_WORK` to keep them for inspection, they stay: delete them when done.

The drill compares the restore with the facts saved inside the backup itself, so changes on the live server since then do not matter.

### Upgrading the server (A50a)
`backup.sh` now passes `--disk-total-bytes` to `server/cli.js backup-finish`. The app image and the scripts may be updated in either order:
- an older app ignores a flag it does not know;
- the newer app takes a missing total as unknown, never 0, and raises no disk notice.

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

- **Parts:** a zip stops at 4 GB. The export is planned when you click. If it needs more than one part, the sidebar shows one button per part ("Download part 1 of 2", …).
  - **The same set.** Every part holds every record, and all parts of one export cover the same photos, pinned by `asOf` (`GET /api/exports/parts`). A photo synced in between waits for the next export.
  - **Checking.** Each manifest lists its part's photo ids.
- **Audit:** each export writes an audit row (`action = export`).
- A hash proves the bytes, not a signature.

## Waiting on Carson (backup-restore.md open items)

1. The backup key, generated on your computer, with its public key on the server (item 3).
2. The company-owned storage account outside AWS (B2 or R2) and the free outside uptime check. Creating them is yours; a session never signs up (item 2).
3. The second restore operator, before the first real customer record (item 1).
4. The device for the third copy (item 4).
5. Who runs the monthly export test during the pilot (item 6).
