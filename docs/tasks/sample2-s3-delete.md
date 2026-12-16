# Sample 2: Remove deletes the sample's S3 files

- **Task:** Carson DeYoung, 2026-12-16: "Delete files too (Recommended)".
- **Goal:** the sample job's Remove deletes the sample's own files from the S3 store, every version, and only those.
- **Files:** `server/blob/s3.ts`, `tests/unit/s3-store.test.ts`, `docs/changes/2026-12-16-sample2-s3-delete.md`, this record. Not done (scope request): `infra/aws/iam.tf`, `scripts/infra-check.mjs`, `tests/unit/infra-check.test.ts`.
- **Effort:** not measured.
- **Checks and defects:** see the checks below; no exit line touched.
- **Wall clock:** not measured. **Provider wait / user wait:** not measured. **Cost:** not measured; no paid service used.
