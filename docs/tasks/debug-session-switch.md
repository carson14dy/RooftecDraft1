# Task record: Debug: a tab keeps showing the person who signed in before

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | A tab left open as one person reloads when another tab of the same browser signs in as someone else. |
| Approved | Carson DeYoung, 2026-12-12, through the coordinator: "I need you to send debugging lanes" / "And find fixes". |
| Branch | `claude/debug-session-switch`, from main at `67aa2e2e`. |
| Goal and files | See the [brief](../briefs/debug-session-switch.md). Files: `app/shell/session-watch.ts` (userId and companyId), `app/routes/_office.tsx`, `app/components/Shell.tsx`, `tests/unit/session-watch.test.ts`, `tests/e2e/debug-session-switch.spec.ts`, this record, the [change note](../changes/2026-12-12-debug-session-switch.md), CURRENT_STATE.md. |
| Effort, provider wait, user wait | Not measured |
| Wall clock | Not measured |
| Cost | $0: no paid service, no package added. |

## Checks and defects

| Check | Result |
|---|---|
| `debug-session-switch.spec.ts`, mounts removed | 2 failed (no reload on focus, `/pipeline` and `/map`) |
| `debug-session-switch.spec.ts`, with the mounts | 2 passed |
| `a50b-language-switch`, `a4-office-links`, `design-cream-shell`, with the new spec | 11 passed |
| Review fix: `/pipeline` spec with the `_office.tsx` mount removed | failed: no reload on focus; with the reload wait skipped, the profile-button (DOM) assertion failed while the cookie read passed |
| Review fix: `debug-session-switch.spec.ts`, mounts restored | 2 passed |
| `npx vitest run tests/unit/session-watch.test.ts` | 6 passed (company-mismatch cases added) |
| `npm run typecheck` | exit 0 |
| `npm test` (fixer's run, review round) | 2 failed, 5,514 passed: `font-host.test.ts` (the fixer's worktree lacked the `@fontsource` files) and `engine-seam.test.ts` (fails only under `NODE_ENV=production` from the e2e environment). Rerun in the main checkout without that environment: `font-host` 1 file passed, `engine-seam` 1 file passed. CI is the evidence of record |
| Company switch and View as, production build (coordinator) | same-tab switch: 0 extra reloads; other-tab switch: 1 reload, then 0; View as in the same tab: 0 extra reloads |
| `npm run secrets:check` | no credentials found |

Local runs used a local PostgreSQL with PostGIS, not the pinned images, so CI is the evidence of record.

## Exit lines
None touched.

## Review findings (2026-12-13)
1. The session check compared `userId` only; another tab switching company left this tab on the old company. Fixed: `companyId` is compared too, both mounts pass it.
2. The `/pipeline` e2e read the cookie, not the page. Fixed: a DOM assertion on the header's profile button.
