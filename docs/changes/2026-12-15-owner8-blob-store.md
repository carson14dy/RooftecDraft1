## 2026-12-15: Owner 8, job files on the S3 store

Task record: [docs/tasks/owner8-blob-store.md](../tasks/owner8-blob-store.md). Branch `claude/owner8-blob-store`.

A28's open item (2026-12-10): adding a job file failed while `PHOTO_BUCKET` was set, because the S3 store refuses partial uploads (`server/blob/s3.ts`, `commitPartial`). Carson, 2026-12-14: the app is his alone for now, and blocked features are finished with the recommended choice.

### What changed
- **`BlobStore.put(companyId, sha256, bytes, areaId)`** (`server/blob/shared.ts`): one whole file the server itself received. It checks the bytes against the SHA-256 and writes them under the content-addressed key (`photoKey`), never over an object already there. Returns the key.
  - **Disk** (`server/blob/index.ts`): a partial of its own, checked and moved into place as before; a failed check leaves no partial behind.
  - **S3** (`server/blob/s3.ts`): one `PutObject` with the server's role, carrying `x-amz-checksum-sha256` (the bucket refuses other bytes) and `if-none-match: *` (never a second, billed version in the versioned bucket). A 412 means the original is already there: the bucket's own size and SHA-256 are read and must match, or the write fails. A 409 (another conditional PUT of the same file still under way) is tried once more after 250 ms; a second 409 is passed on.
- **Callers.** `storeJobDocument` (job files and crew members' papers), the model file's POST (`server/project-model.ts`, disk only; S3 keeps its upload link) and the Roof Layer Studio file (`server/studio-intake.ts`, which had the same failure on S3) call `put` instead of `writePartial` plus `commitPartial`.
- **Photos are unchanged:** chunks and resume on disk, the upload link on S3; the S3 store still has no chunk upload.
- **Test stand-in.** `tests/support/fake-bucket.ts` also takes a PUT signed in its Authorization header (the app's own call with the role) and checks the SigV4 signature and payload hash, the SHA-256 and `if-none-match`, answering in S3's XML.
- **No infra change.** The server role already holds `s3:PutObject` on the photo bucket with no condition (`infra/aws/iam.tf`, `PhotosPutGet`). No migration.

### Choices made for Carson
1. Carson, 2026-12-14: build with the recommended option; he may change it later. Files the server receives go to the same private photo bucket in one write by the server's role, with the same guards as a photo's upload link; no new bucket and no upload link for them. Recorded in `docs/plan/open-items.md` ("Owner 8") and `docs/spec/photo-contract.md` rule 10.

### Checks
See the task record.
