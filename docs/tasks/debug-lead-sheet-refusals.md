# Task record: Debug: Lead sheets show the server's refusals

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | A refused save on the Lead page's visit, consent, Lead from and sales language sheets shows the server's sentence instead of nothing. |
| Approved | Carson DeYoung, 2026-12-12, through the coordinator (debug lanes). |
| Branch | `claude/debug-lead-sheet-refusals`, from main at `67aa2e2e`. |
| Goal and files | See the [brief](../briefs/debug-lead-sheet-refusals.md). Files: `app/pages/project/lead/sheets.ts`, `app/pages/project/lead/Lead.tsx`, `app/routes/project-lead.tsx`, `tests/unit/a29-lead-writes.test.ts`, `tests/e2e/a29-lead.spec.ts`, this record, the [change note](../changes/2026-12-12-debug-lead-sheet-refusals.md) and CURRENT_STATE.md. |
| Effort, provider wait, user wait | Not measured |
| Wall clock | Not measured |
| Cost | $0: no paid service, no package added. |

## Checks and defects

| Check | Result |
|---|---|
| `npx vitest run tests/unit/a29-lead-writes.test.ts`, before the fix | 14 failed |
| Same, after the fix | 43 passed |
| `npm run typecheck`; `npm test`; `npm run port:check` (coordinator, branch with main merged, 2026-12-13) | exit 0; 295 files passed, 1 skipped, 5,548 tests passed, 1 expected fail; 131 generated files match the pinned design |
| `tests/e2e/a29-lead.spec.ts` | not run locally by the coordinator; CI's end-to-end job is the evidence |

## Exit lines
None touched.
