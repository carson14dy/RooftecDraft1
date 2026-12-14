## 2026-12-14: Logic move, Survey2-Project, Project-Lead and Project-Measure

Task record: [docs/tasks/logic-move-overview-lead-measure.md](../tasks/logic-move-overview-lead-measure.md). Branch `claude/logic-move-overview-lead-measure`.

### What changed
- `app/ui/legacy/Survey2-Project.logic.ts`, `Project-Lead.logic.ts` and `Project-Measure.logic.ts` are deleted. Their design logic moved to `app/sample/overview-design.ts`, `lead-design.ts` and `measure-design.ts`, behind `sampleOverview(shell)`, `sampleLead(shell)` and `sampleMeasure(shell)`, as A36b did for Production. The sample frame (`app/sample/screen.tsx`) mounts them.
- The three boards are added to `REWRITTEN` (`tools/port/port.mjs`): the port writes no legacy file for them, and `port:check` fails if one comes back.
- Port report regenerated: 27 to 24 `@ts-nocheck` files, legacy 26 to 23.
- Tests: a `boardLogic` helper (`tests/unit/rewritten-logic.ts`) replaces the board-name lists in `kit-design`, `shell-bag`, `popups` and `repin-text-nodes`; the A29 and A30 parity tests read the sample modules. No test dropped.

### Legacy logic bytes
1,377,983 B before, 1,217,664 B after (`du -cb app/ui/legacy/*`).

### Unchanged
- The live Overview, Lead and Measure pages: they never imported the legacy files. Five comments now name the sample files.
- The design logic itself, apart from typed names now read from the registry (same text): the owner's name on each board and the company name in Lead's three text drafts.

### Checks
`npm run typecheck` clean; `npm test` 319 files, 6,091 passed; `port:check` 125 match; `secrets:check`, `licenses:check`, `constants:check`, `words:check` pass. CI: see the PR.

### Open items for Carson
- The sample boards are the design logic moved verbatim, not rewritten on the live builder (A36b's open item).
