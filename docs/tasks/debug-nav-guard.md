# Task record: Debug: navigation guard and the Cream sidebar's stale links

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | The navigation and routing debug lane: walk every nav entry, link, redirect, deep link and refresh for each role, and fix what leads to an old screen while a new page exists. Add a guard test for that class of bug. |
| Approved | Carson DeYoung, 2026-12-12, through the coordinator: "I need you to send debugging lanes" / "And find fixes". |
| Branch | `claude/debug-nav-guard`, from main at `edcdc36`. |
| Goal and files | See the [brief](../briefs/debug-nav-guard.md). Files: `tests/unit/nav-guard.test.ts` and `app/routes/planned.tsx` (`MOVED` exported). The sidebar fix landed first through the parallel `claude/debug-old-shell-links` lane; this branch takes main's version. Also plus this record, the [change note](../changes/2026-12-12-debug-nav-guard.md) and CURRENT_STATE.md. |
| Effort, provider wait, user wait | Not measured |
| Wall clock | Not measured |
| Cost | $0: no paid service, no package added. PostGIS was installed from the distribution's free packages in the session container only. |

## Checks and defects

| Check | Result |
|---|---|
| Branch's own sidebar regression test, before its fix | 3 of 3 failed. Dropped at the merge for main's `tests/unit/old-shell-links.test.ts`, which covers the same fix |
| After merging main: `npx vitest run` nav-guard, old-shell-links, shell-links | 29 passed |
| After merging main: `npm run typecheck`; `npm test` | exit 0; 286 files passed, 1 skipped; 5,382 tests passed, 5 skipped, 1 todo |
| `npx vitest run tests/unit/nav-guard.test.ts` | 6 passed, including the cases that take `Pricebook` and `Canvass` out of `REPLACED` and expect the guard to fail |
| `npm run typecheck` | exit 0 |
| `npm test` (after review) | 286 files passed, 1 skipped; 5,374 tests passed, 5 skipped, 1 todo |
| Review | 1 blocker (two e2e specs still pinned the Planned Dashboard), 2 should-fix (the guard did not read the Cream sidebar; the `KNOWN` entry had no staleness check), 3 nits (1 fixed); all blockers and should-fix items fixed |
| e2e (local, production build) | `design-cream-shell` and `design-cream-review-R3`: 14 passed; `a4-office-links` and `mx2-map`: 6 passed |
| `npm run words:check` | 6,332 keys in each language (no visible text changed) |
| Production build walk (Playwright, synthetic data, 5 roles at 1280 and 390 px) | Bugs 1 and 2 of the change note found; after the fixes, the Cream sidebar on `/map` links Dashboard to `/` and Productivity to `/reports` for every office role, and `/planned/dashboard` and `/planned/productivity` redirect (Sales: `/` then `/maps`) |

Local runs used Node 22 and PostgreSQL 16 with PostGIS 3.4, not the pinned Node 26 and PostgreSQL 18, so CI is the evidence of record.

## Exit lines
None touched: no rev 17 exit line covers office navigation.
