# Task record: The Closeout tab's send of the completion certificate and the warranty

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | The Owner or an Admin sends the stored completion certificate and warranty from the Closeout tab through the delivery engine; the Document page points to it; a change order stays held. |
| Approved | Carson DeYoung, 2026-12-14 (owner-only direction), through the coordinator. |
| Branch | `claude/owner-finish-closeout-send`, from main. |
| Goal and files | See the [change note](../changes/2026-12-14-owner-finish-closeout-send.md). |
| Effort, provider wait, user wait | Not measured |
| Wall clock | Not measured |
| Cost | $0: no paid service, no package added. |

## Checks and defects

| Check | Result |
|---|---|
| `npm run typecheck` | exit 0 |
| `npm run port:check` | 109 generated files match |
| `npm run words:check` | ok |
| `npm test` | 6125 passed, 1 expected fail, 5 skipped, 1 todo |
| Integration `t15-delivery-sql`, `a38a-link-kinds`, `t15-closeout-documents-api` | 55 passed |
| End-to-end, pixel gate | Not run locally: CI |

## Exit lines
None of the rev 17 exit lines is touched.
