# Task record: A1a, the app plan's first task (part 1 of 2: canvas pin follows I1)

This is the G7 record. Only measured values appear; anything not measured says so. Canvas pin: next step, after I1.

| Field | Value |
|---|---|
| Task | A1a of the app plan: record the plan, fix the state files, make the guardrail and spec edits 1 to 87, and record Carson's answers. The canvas pin (`design/canvas/v1/`, `sample-figures.json` and the tests over the pinned files) is part 2, after the canvas sweep I1 |
| Approved | Carson DeYoung: the plan's rule of working through the tasks (question 25, 2026-11-16) and, for commits on this task's branch, "Go ahead and commit" (2026-11-22) |
| Goal | Every later session reads the rules Carson set in rounds 1 to 35; the app behaves exactly as before |
| Files, part 1 | `CLAUDE.md`; `CURRENT_STATE.md`; `CHANGELOG.md`; `docs/plan/rooftec-app-plan.md`; `docs/plan/open-items.md`; `docs/plan/rooftec-plan-rev19.md` (dated notes and edits); `docs/decisions/decision-register.md`; `docs/spec/` (permits-lead-source, data-model, permissions, constants tables, acceptance-pack, photo-contract, c-asphalt, b1-slice, backup-restore); `docs/research/source-rights-ledger.md`; `docs/reference/live-dependency-checklist.md`; `infra/oracle/README.md`; `deploy/docker-compose.yml`; `deploy/.env.example`; `server/buildings/import.ts`, `server/storm/import.ts` and `tests/unit/map-layers.test.ts` (edits 58 to 60, the only code changes); the reference copies `docs/reference/fixture-signoff-2026-11-17.md`, `docs/reference/legal/` (research, outline, review, 24 draft files) and `docs/research/labor-warranty.md`; this record |
| Effort | Not measured |
| Commits | Five on the task branch: rule-file edits 1 to 34; edits 35 to 57; edits 58 to 83; edits 84 to 87; these records. None pushed |

## Checks (part 1, run 2026-11-22 before the records commit)

| Check | Result |
|---|---|
| `npm test` | Passed: 82 files passed, 1 skipped; 1,159 tests passed, 1 todo (the same as before the task) |
| `npm run typecheck` | Passed |
| `npm run constants:check` | Passed: the three generated files match `docs/spec/constants.md`, version 0.5, rules pack 0.1; the generated files are unchanged |
| `npm run secrets:check` | Passed |
| Golden fixtures | `fixtures/` is byte-identical to main (4fd481d). The SHA-256 of each of the ten files signed on 2026-11-17 equals the one in the sign-off file |
| Price files | None of the three price files is tracked. A search of the recorded plan, the decision register and the reference copies for every real figure in the price map found none |
| Model names and working paths | A search of the recorded plan and the reference copies for a model name, the advisor's command name and a working-folder path found none. In the decision register they appear only inside Carson's own quoted words (question 24) |
| Store and brand names | A search of the recorded plan for a store name or a brand name found none. In the reference copies the three shingle makers in the warranty research are named Maker A, Maker B and Maker C |
| `npm run licenses:check` | Not run: no dependency changed |
| `npm run test:integration`, `npm run test:e2e` | Not run: no database or screen code changed |
| Exit lines | None touched: not run |

## Defects and open items

- **The ten fixture status lines are not changed.** The sign-off file asks for each file's `status` line to say it is signed. Seven unit test lines assert the old status (`packages/domain/test/golden.test.ts` 211, `draft.test.ts` 148 and 199, `measurement.test.ts` 55, `pricebook.test.ts` 70, `quote.test.ts` 460 and 584), and A1a changes no test apart from edit 60. The ten sign-off lines are in `CHANGELOG.md`; the status lines and the seven assertions change together in a later step.
- **Left out of the reference copies**, because each sentence pointed only at a working copy that is not recorded: in the sign-off, the sentence giving the place of its separate check script; in the review, the two sentences giving the place of the copies of the drafts from before the review and from before its fixes. In the decisions record (register, part B), two sentences giving the line numbers of the planning session's task file.
- **Not done here, from the sign-off file's section 7:** closing T11 items 8 and 14, T12 item 18, T13 item 2 and T14's fixture item in those task records.
- **Canvas pin:** next step, after I1.

## Time and cost

| Field | Value |
|---|---|
| Wall clock | Not measured |
| Provider wait | Not measured |
| User wait | Not measured |
| Cost | $0 spent by the task. Model usage: not measured |
| CI minutes | None: nothing was pushed |
