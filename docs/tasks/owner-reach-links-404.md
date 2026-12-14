# Task record: Owner reach, links and the 404 page

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | No live link leads the Owner to a Planned page or an old Cream screen (Field-Sales excepted, listed); the 404 page on the new base styles. |
| Approved | Carson DeYoung, 2026-12-14 (owner-only direction), through the coordinator (owner reach lane 3). |
| Branch | `claude/owner-reach-links-404`, from main at `7758b3b2`. |
| Goal and files | See the [brief](../briefs/owner-reach-links-404.md) and the [change note](../changes/2026-12-14-owner-reach-links-404.md). |
| Effort, provider wait, user wait | Not measured |
| Wall clock | Builder about 10 minutes (measured by the agent run); the rest not measured |
| Cost | $0: no paid service, no package added. |

## Checks and defects

| Check | Result |
|---|---|
| `npm run typecheck` | exit 0 |
| `npm run port:check` | 109 generated files match |
| `npm run words:check` | 7795 keys in each language |
| `npm test` (worktree without `node_modules`) | 6095 passed, 1 failed (`font-host`, environment); `font-host` passes with `node_modules` |
| End-to-end, database, pixel gate | Not run locally: CI |

## Exit lines
None of the rev 17 exit lines is touched.
