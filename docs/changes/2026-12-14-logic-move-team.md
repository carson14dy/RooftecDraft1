## 2026-12-14: Logic move, Team Hub, Team Hub Customers and the Customer panel

Task record: [docs/tasks/logic-move-team.md](../tasks/logic-move-team.md). Branch `claude/logic-move-team`.

### What changed
- `app/ui/legacy/TeamHub.logic.ts`, `TeamHub-Customers.logic.ts` and `CustomerDrawer.logic.ts` are deleted. Their design logic moved to `app/sample/teamhub-design.ts`, `teamhub-customers-design.ts` and `customer-drawer-design.ts`, each behind a `sample<Board>(shell)` factory, as A36b did for Production and the logic rewrites did for Agreement and Document. The sample frame (`app/sample/screen.tsx`) mounts them from one table (`SHELL_DESIGN`).
- The three boards are in `REWRITTEN` (`tools/port/port.mjs`, value `logic-move-team`): the port writes no legacy file for them, and `port:check` fails if one comes back.
- Port report regenerated (`docs/tasks/A1b-port-report.md`): 27 to 24 `@ts-nocheck` files, legacy 26 to 23.
- Tests: `tests/unit/rewritten-logic.ts` gains `boardLogic(name)` (the sample module for a `REWRITTEN` board, else the legacy one) and `onSampleShell(name)`, so `kit-design`, `shell-bag`, `popups` and `repin-text-nodes` follow `REWRITTEN` instead of a hand list. `customers-parity` and `sample-office-hooks` read the sample modules. The nav-tab check in `shell-links` now also reads `app/sample/*-design.ts`, so the moved boards (and Production, Agreement and Document) stay checked. No test dropped.

### Legacy logic bytes
1,377,983 B before, 1,210,468 B after (`cat app/ui/legacy/*.logic.ts | wc -c`).

### Unchanged
- The live Team Hub and Customers pages (`app/pages/team/`): they never imported the legacy files. Two comments now name the sample files.
- The design logic is moved, not rewritten. Its only edits: the owner's name and the company's name read from the registry (`person('owner').name`, `COMPANY.name`), because the design-leftovers test scans `app/sample/`. Both give the same text as the literals they replace.

### Checks
`npm run typecheck` clean; `npm test` 319 files, 6,091 passed; `port:check` 125 match; `secrets:check`, `licenses:check`, `constants:check`, `words:check` pass; `sample:build` and `sample:smoke` 798/798. CI on `70f0ac5f`: 12 passed, 4 skipped by the changed-files rule; pixel gate 375 cases at 0 different pixels; canvas checks 3 to 10 passed on the three boards (check 8 included), 2 design detectors skipped. Reviewer: pass.

### Open items for Carson
- The sample boards are the design logic moved verbatim, not rewritten on the live builder (A36b's open item).
- `draft/main.ts` has no logic for moved boards (as for SignIn, Settings, Production, Agreement and Document).
