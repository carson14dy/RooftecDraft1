## 2026-12-14: Logic move, Survey2-Project, Project-Lead and Project-Measure

Task record: [docs/tasks/logic-move-overview-lead-measure.md](../tasks/logic-move-overview-lead-measure.md). Branch `claude/logic-move-overview-lead-measure`.

### What changed
- `app/ui/legacy/Survey2-Project.logic.ts`, `Project-Lead.logic.ts` and `Project-Measure.logic.ts` are deleted. Their design logic moved to `app/sample/overview-design.ts`, `lead-design.ts` and `measure-design.ts`, behind `sampleOverview(shell)`, `sampleLead(shell)` and `sampleMeasure(shell)`, as A36b did for Production. The sample frame (`app/sample/screen.tsx`) mounts them.
- The three boards are added to `REWRITTEN` (`tools/port/port.mjs`): the port writes no legacy file for them, and `port:check` fails if one comes back.
- Port report regenerated: 27 to 24 `@ts-nocheck` files, legacy 26 to 23.
- Tests: a `boardLogic` helper (`tests/unit/rewritten-logic.ts`) replaces the board-name lists in `kit-design`, `shell-bag`, `popups` and `repin-text-nodes`; the A29 and A30 parity tests read the sample modules. No test dropped. `shell-links` reads each moved board's `PAGE.nav` from `app/sample/*-design.ts` too, so moved boards stay in the tab check (the same hunk as PR 231).

### Legacy logic bytes
1,377,983 B before, 1,217,664 B after (`du -cb app/ui/legacy/*`). After PR 231 (Team Hub) merged, measured on the merge with main `e9d99a72`: 1,210,468 B to 1,050,149 B.

### Unchanged
- The live Overview, Lead and Measure pages: they never imported the legacy files. Five comments now name the sample files.
- The design logic itself, apart from typed names now read from the registry (same text): the owner's name on each board and the company name in Lead's three text drafts.

### Checks
`npm run typecheck` clean; `npm test` 319 files, 6,091 passed; `port:check` 125 match; `secrets:check`, `licenses:check`, `constants:check`, `words:check` pass; `sample:smoke` 798/798. CI on `d1b2a7bd`: 12 passed, 4 skipped; pixel gate 376 cases at 0 different pixels (bar the self-test); canvas checks 3 to 10 (check 8 included) passed on all three boards. CI on `5219882c`: 12 passed.

### Open items for Carson
- The sample boards are the design logic moved verbatim, not rewritten on the live builder (A36b's open item).
