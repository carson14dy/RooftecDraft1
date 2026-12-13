# Task record: A37 re-pin, Project-Closeout

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | A37 of the app plan, "Pull requests" item 1 of the brief (`docs/briefs/a37-closeout-screen.md` on `claude/a37-closeout-screen`): the Closeout board's times, dates, sample names, the sample job number and the sample contact become holes before the screen is built. |
| Approved | Carson DeYoung: working through the plan's tasks in order without stopping (2026-11-06); the coordinator assigned the re-pin (2026-12-12). |
| Goal | The live Closeout page can show the real time, people, job and contact (or "unknown" by role), and the sample build draws the same pixels. |
| Branch | `claude/a37-closeout-repin`, from main `ddb3b390` |
| Files | `design/canvas/v1/Project-Closeout.dc.html`, `design/canvas/v1/SHA256SUMS`, `tests/visual/goldens/manifest.json` (the design field of its five entries), regenerated `app/ui/generated/**`, `app/ui/legacy/Project-Closeout.logic.ts`, `app/styles/pages/Project-Closeout.css` (header hash), `tests/unit/repin-text-nodes.test.ts`, `docs/tasks/A1b-port-report.md`, the change note |
| Migration | None |
| Effort, wall clock, provider wait, user wait | Not measured |
| Cost | $0 |

## Checks
- **Listed in the change note,** [2026-12-13-a37-closeout-repin.md](../changes/2026-12-13-a37-closeout-repin.md): port checks, `repin-text-nodes` and a1a-pin (87), `words:check`, typecheck, `npm test` (5,534), build plus `client-bundle` (52).
- **Pixels:** the five Closeout cases, shot in the same Chromium before and after, are byte-identical (0 different pixels).
- **CI:** recorded in the pull request.

## Exit lines
None of the rev 17 exit lines is touched.
