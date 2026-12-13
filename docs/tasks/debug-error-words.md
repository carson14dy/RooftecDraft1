# Task record: Debug: the 404 page and "Sign in first." in Español

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | Read the 404 page and the server's "Sign in first." in Español for a member whose language is Español. |
| Approved | Carson DeYoung, 2026-12-12, through the coordinator (debug lanes). |
| Branch | `claude/debug-error-words`, from main at `67aa2e2e`. |
| Goal and files | See the [brief](../briefs/debug-error-words.md) and the [change note](../changes/2026-12-12-debug-error-words.md). |
| Effort, provider wait, user wait | Not measured |
| Wall clock | Not measured |
| Cost | $0: no paid service, no package added. |

## Checks and defects

| Check | Result |
|---|---|
| `npx vitest run tests/unit/debug-error-words.test.ts` before the fix | 4 failed of 4 |
| Same, after | 4 passed |
| `npx playwright test tests/e2e/debug-error-words.spec.ts` | 1 passed |
| `a4-office-links`, `a21-tools` e2e | 2 passed |
| `npm run words:check` | 6802 keys in each language |
| `npm run typecheck`; `npm test` (coordinator, branch with main merged, 2026-12-13) | exit 0; 296 files passed, 1 skipped; 5,534 tests passed, 1 expected fail, 5 skipped, 1 todo |
| On screen, production build (coordinator) | Español General contractor and Owner: "Inicie sesión primero." on a refused Tools task; "404 No encontrado" on /nope |

Local runs used a local PostgreSQL with PostGIS, not the pinned versions, so CI is the evidence of record.
