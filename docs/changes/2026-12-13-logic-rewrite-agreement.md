## 2026-12-13: Logic rewrite, Project-Agreement

Task record: [docs/tasks/logic-rewrite-agreement.md](../tasks/logic-rewrite-agreement.md). Branch `claude/logic-rewrite-agreement`.

### What changed
- `app/ui/legacy/Project-Agreement.logic.ts` is deleted. Its design logic moved to `app/sample/agreement-design.ts`, behind a `sampleAgreement(shell)` factory, as A36b did for Production (`app/sample/production-design.ts`). The sample frame (`app/sample/screen.tsx`) mounts it.
- `"Project-Agreement": "logic-rewrite-agreement"` added to `REWRITTEN` (`tools/port/port.mjs`): the port writes no legacy file for the board, and `port:check` fails if one comes back.
- Port report regenerated (`docs/tasks/A1b-port-report.md`): 29 to 28 `@ts-nocheck` files, legacy 28 to 27.
- Tests re-pointed at the sample module: `rewritten-logic`, `kit-design`, `shell-bag`, `sample-addresses`, `signin-logic`. No test dropped.

### Legacy logic bytes
1,447,145 B before, 1,386,070 B after (`wc -c app/ui/legacy/*.logic.ts`).

### Unchanged
- The live Agreement page (`app/pages/project/agreement/`): it never imported the legacy file. One comment in `bag.ts` now names the sample file.
- The cancellation clocks: `pgT`, `pgClk` and `pgNow` are byte-identical in the moved file. In `PAGE:LOGIC` only two lines changed, the owner's name read from the registry instead of typed.

### Checks
`npm run typecheck` clean; `npm test` 319 files, 6,091 passed; `port:check` 129 match; `secrets:check`, `licenses:check`, `constants:check`, `words:check` pass; `sample:build` and `sample:smoke` 798/798.

### Open items for Carson
- The sample board is the design logic moved verbatim, not rewritten on the live builder (A36b's open item).
