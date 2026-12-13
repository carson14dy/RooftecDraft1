# Task record: A51 step 1 (the old-route pieces nothing blocks)

This is the G7 record. It gives measured values only; anything not measured says so.

| Field | Value |
|---|---|
| Task | A51 step 1: send every old (Cream) address piece that already has a live page to that page (screens lane 4, started by the coordinator for Carson DeYoung) |
| Approved | Carson DeYoung, 2026-11-06 (work through the plan's tasks in order); the coordinator gave this task on 2026-12-13 |
| Goal | `Project-Payments` in `REPLACED` with its dead `OLD_JOB_TAB` entry removed; the live pieces of `/planned/:item` and `/map` moved to their live pages; the parked and undecided pieces kept; the inventory, its test and the navigation guard updated |
| Branch | `claude/a51-step1` |
| Files | `app/shell/links.ts`, `app/routes/planned.tsx`, `app/components/Shell.tsx`; `tests/unit/nav-guard.test.ts`, `shell-links.test.ts`, `old-shell-links.test.ts`, `a51-inventory.test.ts`; `tests/e2e/design-cream-review-lead.spec.ts`, `design-cream-shell.spec.ts`; `docs/plan/a51-inventory.md`, `docs/changes/2026-12-13-a51-step1.md`, this record, `CURRENT_STATE.md` |
| Effort | Not measured |
| Kind of work | Tier M: links, redirects and the old sidebar across three app files, with their tests; no schema, auth, money or infrastructure |
| Checks | `npm run typecheck`: passed. `npm test`: 315 files passed, 1 skipped; 5952 tests passed, 1 expected fail, 5 skipped, 1 todo. `npx vitest run tests/unit/nav-guard.test.ts tests/unit/shell-links.test.ts tests/unit/old-shell-links.test.ts tests/unit/a51-inventory.test.ts`: all passed. `npm run secrets:check`: 2618 files, no credentials found. `npm run licenses:check`: current, no copyleft. `npm run constants:check`: matches. The two edited e2e specs were not run locally: `docker info` found no Docker daemon in this container, and a local PostgreSQL with PostGIS was not attempted. CI runs them: see the pull request |
| Defects | One, found by the first run of the new `shell-links` check and fixed before commit: it flagged `OLD.TeamHub` (`/planned/team`), which the Team Hub chat links still reach until A44b; the check now exempts `TeamHub` and asserts its entry. Review (one round, verdict pass): four stale inventory citations fixed (`nav-guard.test.ts:91`, `Shell.tsx:60`, `links.ts:97` and `:120`) and a comment added on the sidebar's Documents entry |
| Exit lines | None touched |
| Wall clock | Not measured |
| Provider wait, user wait | Not measured |
| Cost | $0: no paid service, purchase or package. Model usage is Carson's own |

## Result

- **Moved:** `Project-Payments` into `REPLACED`; 7 dead `OLD` entries re-pointed to live pages; 5 `/planned` items redirected (4 job tabs to `/pipeline`, Documents to `/index#tab=documents`); the Cream sidebar's Documents entry made live.
- **Left (parked tasks):** `/planned/team`, `OLD["TeamHub-People"]`, the Team Hub chat fallback (A46, A44b); bare `/map` for `Field-Sales` (A40).
- **Left (Carson's open questions):** `/map?tab=canvass` (territory rename and reassign), `/map?property=` and `/properties/:id` (property page), studio import, `/crew`, `/*`.
- **Left (no live page):** `/planned/aerial`.
- **Left (re-pointing comes with the delete):** `/map`'s Storms tab, building panel, new-lead form and property list. Each has a live home, but a redirect inside the page would break `mx2`, `mx4` and `t6` before they are re-pointed.
