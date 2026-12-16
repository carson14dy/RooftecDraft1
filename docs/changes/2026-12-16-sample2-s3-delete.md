## 2026-12-16: Sample 2, Remove deletes the sample's files on S3 too (all versions)

Branch `claude/sample2-s3-delete`. Draft: the IAM half is not in this pull request (see Open).

### Scope
- `server/blob/s3.ts`: `delete(key)` was one plain `DeleteObjectCommand`. The photo bucket is versioned (`infra/aws/storage.tf`), so that only added a delete marker and the bytes stayed as a noncurrent version. It now lists the versions under the key (`ListObjectVersions`, Prefix = the key, exact `Key` kept, paged), then deletes each version and delete marker by its version id (`DeleteObjects`, up to 1000 a call). A refused version throws, which `purgeSampleJob` reports as a failed file (rows are already gone).
- `tests/unit/s3-store.test.ts`: two cases (every version and marker of the one key, a longer key sharing the prefix left alone, paging; a missing key answers false, a refused version throws).
- Only the sample job's Remove calls `blobs.delete` (`server/sample-job.ts:587`, after a check that no remaining row names the key). No other caller exists in `server/`.
- Which bucket: job files, model files and studio files are all written to the one photo bucket (`PHOTO_BUCKET`, `server/blob/index.ts:138`).

### Decisions
- Carson, 2026-12-16: "Delete files too (Recommended)".

### Open
- IAM: the server role holds only `s3:PutObject` and `s3:GetObject` on photos (`infra/aws/iam.tf:31-36`, "No delete"). Until it also holds `s3:DeleteObject`, `s3:DeleteObjectVersion` (on `<photos>/*`) and `s3:ListBucketVersions` (on the bucket), production Remove reports the files as failed and leaves them. `scripts/infra-check.mjs:592` fails any `s3:Delete*` on the photo bucket, so the grant needs that check (and its cases in `tests/unit/infra-check.test.ts`) changed first. Not done here: those files were outside the ticket. Any grant takes effect only after an infra apply by Carson.
- Backups: the nightly mirror (`ops/backup`) keeps an encrypted copy of each original, and the offsite copy is never deleted by the app. A sample file already mirrored stays in that encrypted backup until the backup expires. Backups are not changed.

### Narrower grants considered (coordinator's question), not taken
- Tag-conditioned delete (`s3:ExistingObjectTag`): as far as I know S3 does not accept that key on DeleteObject or DeleteObjectVersion (it applies to Get and tagging actions), so it would not narrow the grant. Not verified against a real bucket.
- No delete grant, tag at Remove and a tag-filtered lifecycle expiry: needs `s3:PutObjectTagging`, a photos-only lifecycle rule (the file today is one `for_each` over all buckets) and changes to `scripts/infra-check.mjs`. The server could still tag, and so expire, any photo by a code error. Keys are the file's SHA-256, so a real upload of identical bytes within the day would expire with the sample copy. Neither is a clear gain; both widen infra work, so the PR is on HOLD for Carson's choice.

### Checks
- `npx tsc --noEmit`: passed. `npx vitest run tests/unit`: 308 files, 5223 passed. `npm run secrets:check`: no credentials found. `tofu` not installed: not run.
- `npx vitest run tests/unit/s3-store.test.ts tests/unit/blob-store-contract.test.ts`: 35 passed.
