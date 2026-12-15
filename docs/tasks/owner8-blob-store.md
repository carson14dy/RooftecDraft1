# Task record: Owner 8, job files on the S3 store

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | Owner lane 8, part 1: the Owner's job documents upload and download on the S3 store as on disk (A28's open item of 2026-12-10). |
| Approved | Carson DeYoung, 2026-12-14: "for now lets just focus on making the app a private app for just me as the owner with the ability to access and do everything", with blocked features finished on the recommended choice. The coordinator started this lane on 2026-12-15. |
| Tier | L (blob storage behind infra). The advisor's plan gate and done gate ran. No brief was filed and the mission skill was not run: the lane's prompt served as the brief, with one reviewer pass. |
| Goal | A whole-file `put` on both blob-store adapters, used by every server-side writer, so Add file works while `PHOTO_BUCKET` is set. |
| Branch | `claude/owner8-blob-store`, from main `e476754`. |
| Files | `server/blob/shared.ts`, `server/blob/index.ts`, `server/blob/s3.ts`, `server/job-documents.ts`, `server/project-model.ts`, `server/studio-intake.ts`. Tests: `tests/unit/blob-store-contract.test.ts` (new), `tests/integration/owner8-s3-job-files.test.ts` (new), `tests/support/fake-bucket.ts`. Docs: `docs/spec/photo-contract.md` rule 10, `docs/plan/open-items.md`, CURRENT_STATE.md, change note. |
| Migration | None. |
| Effort | Not measured |
| Wall clock | Not measured |
| Provider wait, user wait | Not measured |
| Cost | $0 new spend. CI billed minutes: not measured. |

## Checks and defects
- **Red first.** With the old `writePartial` plus `commitPartial` in `job-documents.ts` and `studio-intake.ts`, the 4 tests of `owner8-s3-job-files` fail; with `put` they pass.
- **Local, on PostgreSQL 16 with PostGIS 3.4** (Docker Hub refused the pinned PostgreSQL 18 image with 429, so CI's PostgreSQL 18 run is the one of record):
  - `npm run typecheck`: clean.
  - `npm test`: 347 files, 6,315 tests passed (1 expected fail, 5 skipped, 1 todo), with `blob-store-contract` (13 tests: both adapters, plus the S3 bucket's own checks).
  - Integration: `owner8-s3-job-files` (4), `a28-job-files`, `a28-model-file`, `studio-intake`, `a60a-blob-keys`, `a52b-s3-photos`, `a32-document-screen`, `a10-permit-api`, `t9-export-restore`, `t15-tenancy-roles`: 9 files, 151 tests passed (before the new file was added to the run), and the new file's 4.
  - `secrets:check`, `licenses:check`, `constants:check`, `words:check`: pass.
- **Exit lines.** B1.6 (backups) is part 2's. No other exit line is touched.
- **Reviewer.** Pass. One SHOULD-FIX: S3 answers 409 `ConditionalRequestConflict` when two `if-none-match` PUTs of the same key overlap, which `put` passed on as a 500. Fixed: one retry after 250 ms, then the 412 check; two unit tests cover it (`blob-store-contract`, 16 tests). One NIT (a plain `Error` for a bucket object that does not match) left as it is.
- **After the deploy.** `put` has met only the test stand-in: add one job file on the server and download it once.
