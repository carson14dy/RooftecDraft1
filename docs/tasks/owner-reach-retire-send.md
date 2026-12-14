# Task record: Owner reach, Pricebook Retire and the Document's Send

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | Pricebook Retire works; the Document's Send goes through the delivery engine via the tab that sends each kind. |
| Approved | Carson DeYoung, 2026-12-14 (owner-only direction), through the coordinator (owner reach lane 3). |
| Branch | `claude/owner-reach-retire-send`, from main at `7758b3b2`. |
| Goal and files | See the [brief](../briefs/owner-reach-retire-send.md) and the [change note](../changes/2026-12-14-owner-reach-retire-send.md). |
| Effort, provider wait, user wait | Not measured |
| Wall clock | Builder about 15 minutes (measured by the agent run); the rest not measured |
| Cost | $0: no paid service, no package added. |

## Checks and defects

| Check | Result |
|---|---|
| `npm run typecheck` | exit 0 |
| `npm run port:check` | 109 generated files match |
| `npm test` (worktree without `node_modules`) | 6092 passed; environment failures only (see the change note) |
| End-to-end, database, pixel gate | Not run locally: CI |

## Exit lines
None of the rev 17 exit lines is touched.
