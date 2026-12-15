---
publish: false
type: session
project: Rooftec
date: 2026-12-15
tier: L
status: in review
---
# 2026-12-15 owner8: job files on the S3 store, and every stored file in the nightly backup

- Mission: A28's two open items, under Carson's owner-only direction of 2026-12-14. Tier L. Advisor gates: plan and done. Reviewer: pass. Pull requests #269 (store) and #271 (backup, stacked on #269).
- Built: `BlobStore.put` on both adapters (S3: one PUT by the server's role with the SHA-256 and if-none-match guards; 412 is the same original, checked; one retry on 409). Job files, crew papers, the model file's POST and studio files use it. The backup snapshot lists `STORED_FILE_TABLES`; backup.sh mirrors them with the photos; the restore drill ends with FILES VERIFIED.
- Lessons: in POSIX sh, a function called as an `if` condition runs with `set -e` off, so a failed `age` would leave a vouched short copy; call it plainly and report through variables. A drill restores old dumps as they were, so a query that names a newer table must check `to_regclass` first. `spawnSync` in an integration test leaves the test's keep-alive socket to the app stale (ECONNRESET); use async `spawn`.
- Open for Carson: the project export leaves out Roof Layer Studio files (recommended: add them).
- Record: docs/tasks/owner8-blob-store.md, docs/tasks/owner8-backup-files.md; change notes of the same names in docs/changes/. Brain not reachable (`../dyt-brain` absent): parked here.
