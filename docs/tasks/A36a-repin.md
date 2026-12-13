# Task record: A36a re-pin, Project-Production

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | A36a of the app plan, step P0 of the brief (`docs/briefs/a36a-production.md` on `claude/a36a-production`, "Re-pin"): the Production board's dates, times, sample names and the sample job number become holes before the screens (A36a-1, A36a-2) are built. A36b's cards are covered too, so the pin changes once. |
| Approved | Carson DeYoung: working through the plan's tasks in order without stopping (2026-11-06); the coordinator assigned A36a to the project-frame lane (2026-12-12). |
| Goal | The live Production page can show the real time, the real people and the real job, and the sample build draws the same pixels. |
| Branch | `claude/a36a-production-repin`, from main `e1cd2a8` |
| Files | `design/canvas/v1/Project-Production.dc.html`, `design/canvas/v1/SHA256SUMS`, `tests/visual/goldens/manifest.json` (the design field of its two entries), regenerated `app/ui/generated/**`, `tests/unit/repin-text-nodes.test.ts`, `docs/tasks/A1b-port-report.md`, the change note |
| Migration | None |
| Effort, wall clock, provider wait, user wait | Not measured |
| Cost | $0 |

## Checks
- **Listed in the change note,** [2026-12-12-a36a-production-repin.md](../changes/2026-12-12-a36a-production-repin.md):
  - `port:check` and `port:verify-canvas`;
  - `repin-text-nodes` and a1a-pin, 83 tests;
  - `words:check`;
  - build plus `client-bundle`, 52 tests;
  - typecheck and `npm test`, 5,434 tests.
- **Pixels:** the two Production cases, shot in the same Chromium before and after, are byte-identical (0 different pixels).
- **CI:** recorded in the pull request.

## Exit lines
None of the rev 17 exit lines is touched.
