# Task record: Owner finish, consent stamp cleared on a changed phone or email

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | A changed phone or email clears the consent stamp, so the page reads consent as not recorded for the new value. |
| Approved | Carson, 2026-12-14: build with the recommended option; he may change it later. A changed phone or email clears the consent stamp (the more protective option). |
| Branch | `claude/owner-finish-consent-stamp`, from main. |
| Goal and files | See the [change note](../changes/2026-12-14-owner-finish-consent-stamp.md). |
| Effort, provider wait, user wait, wall clock | Not measured |
| Cost | $0: no paid service, no package added. |

## Checks and defects

- `npm run typecheck`: exit 0.
- Integration (local PG16+PostGIS): owner-reach-lead-contact, table-guard, a29-lead-engine, a29-lead-read: 65 passed; t9-export-restore, a37-closeout-engine: 68 passed.
- `npm test`: 6116 passed, 1 expected fail, 5 skipped, 1 todo (323 files passed, 1 skipped).
- The page reads a null stamp as "not recorded" already; `words:check` not needed (no words changed).

## Exit lines
None of the rev 17 exit lines is touched.
