# Task record: Owner reach, your name and password in Settings

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | A member changes their own name and password in Settings, Your profile. |
| Approved | Carson DeYoung, 2026-12-14 (owner-only direction), through the coordinator (owner reach lane 3). |
| Branch | `claude/owner-reach-profile`, from main at `7758b3b2`. |
| Goal and files | See the [brief](../briefs/owner-reach-profile.md) and the [change note](../changes/2026-12-14-owner-reach-profile.md). |
| Effort, provider wait, user wait | Not measured |
| Wall clock | Builder about 15 minutes (measured by the agent run); the rest not measured |
| Cost | $0: no paid service, no package added. |

## Checks and defects

| Check | Result |
|---|---|
| `npm run typecheck` | exit 0 |
| `npm run port:check` | 109 generated files match |
| `npm run words:check` | ok |
| `npm test` | 6094 passed; 2 load timeouts that pass alone |
| Integration, end-to-end, pixel gate | Not run locally: CI |

## Exit lines
None of the rev 17 exit lines is touched.
