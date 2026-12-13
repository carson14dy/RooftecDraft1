# Task record: A51 prep inventory

This is the G7 record. It gives measured values only; anything not measured says so.

| Field | Value |
|---|---|
| Task | A51 prep: list every old (Cream) route for A51 (screens lane 3, started by the coordinator for Carson DeYoung) |
| Approved | Carson DeYoung, 2026-11-06 (work through the plan's tasks in order); the coordinator gave this task on 2026-12-13 |
| Goal | `docs/plan/a51-inventory.md`: one row per old-screens route, with its replacement, the references still pointing at it and A51's action; plus a unit test that fails when a route has no row |
| Branch | `claude/a51-inventory` |
| Files | `docs/plan/a51-inventory.md`, `tests/unit/a51-inventory.test.ts`, `docs/changes/2026-12-13-a51-inventory.md`, this record, `CURRENT_STATE.md` |
| Effort | Not measured |
| Tier | S (documents and one unit test; no schema, auth, money or infrastructure) |
| Checks | `npx vitest run tests/unit/a51-inventory.test.ts`: 3 passed. `npm run typecheck`: passed. `npm run secrets:check`: no credentials found. CI: see the pull request |
| Defects | None found in the build. The advisor's review before writing found four gaps (a `/map` filter that dropped lines, `/crew` references by file only, no search for redirects, the Cream-import check limited to route modules); all four were closed before the write |
| Exit lines | None touched |
| Wall clock | Not measured |
| Provider wait, user wait | Not measured |
| Cost | $0: no paid service, purchase or package. Model usage is Carson's own |

## Result

- **Old routes:** 7 (office instance 5, `old-screens-phone` 1, `old-screens-public` 1).
- **Fully replaced:** 0. **Partly replaced:** 2 (`/planned/:item`, `/map`). **No replacement:** 5 (`/properties/:id`, `/projects/:id/studio-import`, `/projects/:id/agreement`, `/crew`, `/*`).
- **Open questions for Carson:** where studio import lives after A51; whether A51 keeps the old layout for `/crew` while A39 is parked, or waits for A39.
