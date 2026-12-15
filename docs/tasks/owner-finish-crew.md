# Task record: Owner finish, the crew phone

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | The Owner who opens `/crew` goes to the office (the job's Production tab with `?job=`, else the Dashboard); crew phone code kept. |
| Approved | Carson DeYoung, 2026-12-14 (owner-only direction), through the coordinator. |
| Branch | `claude/owner-finish-crew`, from main. |
| Goal and files | See the [change note](../changes/2026-12-14-owner-finish-crew.md). |
| Effort, provider wait, user wait | Not measured |
| Wall clock | Not measured |
| Cost | $0: no paid service, no package added. |

## Checks and defects

| Check | Result |
|---|---|
| `npm run typecheck` | exit 0 |
| `npm test` | 324 files passed, 1 skipped; 6119 tests passed, 1 expected fail, 5 skipped, 1 todo |
| End-to-end, database, pixel gate | Not run locally: CI |

## Exit lines
None of the rev 17 exit lines is touched.
