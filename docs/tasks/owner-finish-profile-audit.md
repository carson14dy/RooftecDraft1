# Task record: Owner finish, profile name limits and audit

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | The server checks the name's limits; a name or password change writes an audit row with no password material. |
| Approved | Carson DeYoung, 2026-12-14: "just do recommended". Build with the recommended option; he may change it later. |
| Branch | `claude/owner-finish-profile-audit`, from main. |
| Goal and files | See the [change note](../changes/2026-12-14-owner-finish-profile-audit.md). |
| Effort, provider wait, user wait, wall clock | Not measured |
| Cost | $0: no paid service, no package added. |

## Tier and review
Tier L (authentication and audit). It went to a builder before a plan-gate call. It was then reviewed: the reviewer pass gave two SHOULD-FIX findings (an update without a name must pass through untouched; a session with no company must be refused, not left unaudited), both fixed here. It goes to the done gate next.

## Checks and defects

| Check | Result |
|---|---|
| `npm run typecheck` | exit 0 |
| Integration: new file, profile-sign-in, table-guard, a16b-view-as | pass (local PostgreSQL 16) |
| `npm test` | 6116 passed, 5 skipped, 1 todo |

## Exit lines
None of the rev 17 exit lines is touched.
