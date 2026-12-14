## 2026-12-14: Logic move, Project-Materials and Project-Closeout

Task record: [docs/tasks/logic-move-materials-closeout.md](../tasks/logic-move-materials-closeout.md). Branch `claude/logic-move-materials-closeout`, stacked on `claude/logic-move-overview-lead-measure`.

### What changed
- `app/ui/legacy/Project-Materials.logic.ts` and `Project-Closeout.logic.ts` are deleted. Their design logic moved to `app/sample/materials-design.ts` and `closeout-design.ts`, behind `sampleMaterials(shell)` and `sampleCloseout(shell)`, on A36b's pattern. The sample frame mounts them through `SHELL_BOARDS` (`app/sample/screen.tsx`).
- Both boards are added to `REWRITTEN` (`tools/port/port.mjs`). Port report regenerated: 24 to 22 `@ts-nocheck` files, legacy 23 to 21.
- Tests: the A35a parity test reads the sample module; `rewritten-logic`, `sample-addresses` and `signin-logic` list the boards. No test dropped.

### Legacy logic bytes
1,217,664 B before (after the Overview, Lead and Measure move), 1,123,973 B after (`du -cb app/ui/legacy/*`). After PR 231 (Team Hub) merged into main and main into the stack: 1,050,149 B (after PR 230) to 956,458 B.

### Unchanged
- The live Materials and Closeout pages: they never imported the legacy files. Two comments now name the sample files.
- The design logic, apart from typed names now read from the registry (same text).

### Checks
`npm run typecheck` clean; `npm test` 319 files, 6,091 passed; `port:check` 123 match. CI on `f9031622`: 12 passed, 4 skipped; pixel gate 376 cases at 0 different pixels (bar the self-test); canvas checks 3 to 10 (check 8 included) passed on both boards; sample smoke 798/798. Reviewer: pass.

### Open items for Carson
- The sample boards are the design logic moved verbatim, not rewritten on the live builder (A36b's open item).
