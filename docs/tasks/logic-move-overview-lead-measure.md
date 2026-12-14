# Task record: Logic move, Project overview, Lead and Measure

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | The plan's "Logic rewrite" rule (`docs/plan/rooftec-app-plan.md:1091`) for three job-tab boards whose live page is already on real data (in `REPLACED`, `app/shell/links.ts`): Survey2-Project (the Overview, A28), Project-Lead (A29) and Project-Measure (A30). Pattern: A36b ([record](A36b-hidden.md)) and the Agreement and Document moves (PRs 228, 229). |
| Approved | Carson DeYoung approved the plan (2026-11-06); the coordinator started this lane (2026-12-14). |
| Tier | M (no money, quote, payment or clock logic on these boards; the lane brief set the rest tier M). First of three stacked PRs in this lane. |
| Goal | Delete the three boards' files under `app/ui/legacy/` with no change in behaviour: the live pages keep their own bags, and the sample boards keep the design's logic under `app/sample/`. |
| Branch | `claude/logic-move-overview-lead-measure`, from main `c9f528b0`. |
| Files | Moved (`git mv`, then the wrap): `app/ui/legacy/Survey2-Project.logic.ts` to `app/sample/overview-design.ts` (54,269 B to 55,129 B), `Project-Lead.logic.ts` to `lead-design.ts` (50,166 B to 51,025 B), `Project-Measure.logic.ts` to `measure-design.ts` (55,884 B to 56,751 B). Edited: `app/sample/screen.tsx` (a `SHELL_BOARDS` table for boards that stand on the shared shell logic alone), `tools/port/port.mjs` (`REWRITTEN`), comments in `app/pages/project/{overview,lead,measure}/bag.ts` and `{lead,measure}/sheets.ts`; tests `rewritten-logic` (new `boardLogic` and `isRewritten` helpers), `kit-design`, `shell-bag`, `popups`, `repin-text-nodes`, `a29-lead-parity`, `a30-measure-parity`, `sample-addresses`, `signin-logic`. Regenerated: `docs/tasks/A1b-port-report.md` (`node tools/port/port.mjs --report`). |
| Migration | None. |
| Effort | Not measured |
| Wall clock | Not measured |
| Provider wait, user wait | Not measured |
| Cost | Not measured. CI billed minutes: not measured. |

## Legacy logic bytes
- `app/ui/legacy/*` total (`du -cb`): 1,377,983 B before, 1,217,664 B after. After PR 231 (Team Hub) merged, measured on the merge with main `e9d99a72`: 1,210,468 B to 1,050,149 B.

## What the live pages read
- Nothing from these files. `app/pages/project/overview/`, `lead/` and `measure/` cite the design's logic in comments ("read and not imported"); no file under `app/pages`, `app/routes`, `app/shell` or `server` imports `app/ui/legacy/`. The live side changes by five comments.
- The design logic was moved, not rewritten (`git diff -M`: three renames). Besides the header and the `sample<Tab>(shell)` factory, the only lines changed are the typed names, now read from the registry because design-leftovers scans `app/sample/`: "Carson DeYoung" is `person('owner').name` (Overview 1 line, Lead 1, Measure 1) and "DeYoung Contracting" is `COMPANY.name` (Lead, three text-message drafts; `COMPANY` added to its registry import). Both registry values are the same text, so the rendered boards are unchanged.

## Tests
- `boardLogic(name, logics)` (`tests/unit/rewritten-logic.ts`) loads a board's logic as the sample build mounts it: the rewritten module for a board in `REWRITTEN`, else the design logic in `app/ui/legacy/`. `kit-design`, `shell-bag`, `popups` and `repin-text-nodes` use it instead of lists of board names, so a later move needs no edit there. No test dropped.
- `shell-links` (the tab each page marks) reads the design's `PAGE.nav` from `app/sample/*-design.ts` as well as `app/ui/legacy/`, so the moved boards stay checked (Production, Agreement and Document had dropped out of it). The hunk is the one the parallel lane's PR 231 carries, word for word.
- Reviewer (2026-12-14): pass, no blocker or should-fix; NITs: the draft host has no logic for moved boards (an open item below) and `SHELL_BOARDS` is a plain object (keys come from the route table).

## Checks (local)
- `npm run typecheck`: clean.
- `npm test`: 319 files passed, 1 skipped; 6,091 tests passed.
- `npm run port:check`: 125 generated files match. Port report: 27 to 24 `@ts-nocheck` files (legacy 26 to 23), and the three boards' design-leftover lines gone.
- `secrets:check`, `licenses:check`, `constants:check`, `words:check`: pass.
- `npm run sample:build` and `npm run sample:smoke`: 798/798 visible design links end on the board the design ends on (28 boards x 2 sizes).
- CI on `d1b2a7bd` (the move): 12 passed, 4 skipped by the changed-files rule (integration, stack, OpenTofu). Pixel gate: 376 cases, every one 0 different pixels but the gate's own self-test (which must differ), among them `page-overview`, `page-lead` and `page-measure` at 1440x900 and 390x844. Canvas checks (owner, depth top): checks 3 to 10 passed on Survey2-Project (130 presses, 51 popups), Project-Lead (99 presses, 48 popups) and Project-Measure (133 presses, 69 popups), check 8 (every popup closes on Esc, Close and an outside press) among them; checks 1 and 2 (design detectors) skipped, as on main. End-to-end and the sample build smoke passed.
- CI on `5219882c` (with the `shell-links` change): 12 passed, 4 skipped. After the records commit: see the PR.

## Exit lines
- None touched: no route, rule, money, clock or document changed. F.8 $0 new spend: passed (nothing paid added).

## Merge with main (PR 231, 2026-12-14)
- PR 231 (the parallel lane, Team Hub) merged first with the same kind of helpers. The merge takes main's names: `boardLogic` and `onSampleShell` with a `SHELL_DESIGN` table in `tests/unit/rewritten-logic.ts`, and a `SHELL_DESIGN` table in `app/sample/screen.tsx`; this PR's three boards are rows in both tables, and its own `isRewritten` and `SHELL_BOARDS` are gone. `REWRITTEN` and the `signin-logic` list keep both lanes' entries; the port report was regenerated (21 `@ts-nocheck` files, legacy 20). The `shell-links` hunk was the same on both sides.
- After the merge: `npm run typecheck` clean; `npm test` 319 files, 6,091 passed; `port:check` 122 match.

## Gates and agents
- Advisor plan gate (2026-12-14): go for three stacked PRs (this one; Materials and Closeout; Quote, Payments and Pricebook at tier L). The mission skill's "wait for a go" was not held: no one watches this lane, and Carson approved running the plan's tasks without stopping (2026-11-06).
- The lane built it directly (`git mv` and a scripted wrap of three files, as the advisor advised, instead of builders rewriting 50 KB files).

## Decisions (2026-12-14, lane, "just do recommended")
- File names follow the live tab (`overview-design.ts` for Survey2-Project, as `production-design.ts` for Project-Production). `REWRITTEN` value: this task's name.

## Open items
- The sample boards are the design logic moved verbatim, not rewritten on the live builder (A36b's open item, same pattern). Needs Carson's yes, or a rebuild on the live builder.
- `draft/main.ts` loads every board's logic from `app/ui/legacy/`; it now has none for these three boards either. CI does not load draft boards (only `draft:check:prod`).
