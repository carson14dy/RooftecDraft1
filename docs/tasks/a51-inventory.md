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
| Kind of work | Documents and one new unit test, five files; no schema, auth, money or infrastructure, and no app code |
| Checks | `npx vitest run tests/unit/a51-inventory.test.ts`: 3 passed. `npm test`: 312 files passed, 1 skipped; 5878 tests passed, 1 expected fail, 5 skipped, 1 todo. `npm run typecheck`: passed. `npm run secrets:check`: no credentials found. CI: see the pull request |
| Defects | Found by the advisor and fixed before the PR was marked ready. Before the write, four search gaps: a `/map` filter that dropped lines, `/crew` references by file only, no search for redirects, and a Cream-import check limited to route modules. After the first push: `OLD_JOB_TAB["Project-Payments"]` was wrongly called dead; three citations used a loose count; three Planned items were mapped to pages without checking; and an origin claim about the studio route rested on a shallow clone (reverted) |
| Exit lines | None touched |
| Wall clock | Not measured |
| Provider wait, user wait | Not measured |
| Cost | $0: no paid service, purchase or package. Model usage is Carson's own |

## Result

- **Old routes:** 7 (office instance 5, `old-screens-phone` 1, `old-screens-public` 1).
- **Fully replaced:** 0. **Partly replaced:** 2 (`/planned/:item`, `/map`). **No replacement:** 5 (`/properties/:id`, `/projects/:id/studio-import`, `/projects/:id/agreement`, `/crew`, `/*`).
- **Open questions for Carson:**
  - where studio import lives after A51;
  - what A51 does with the four old addresses that stand in for the parked tasks (A39, A40, A44b, A46);
  - whether a plain 404 status line is enough.
