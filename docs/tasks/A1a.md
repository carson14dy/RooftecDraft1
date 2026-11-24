# Task record: A1a, the app plan's first task (part 1 of 2: canvas pin follows I1)

This is the G7 record. Only measured values appear; anything not measured says so. Canvas pin: next step, after I1.

| Field | Value |
|---|---|
| Task | A1a of the app plan: record the plan, fix the state files, make the guardrail and spec edits 1 to 87, and record Carson's answers. The canvas pin (`design/canvas/v1/`, `sample-figures.json` and the tests over the pinned files) is part 2, after the canvas sweep I1 |
| Approved | Carson DeYoung: the plan's rule of working through the tasks (question 25, 2026-11-16) and, for commits on this task's branch, "Go ahead and commit" (2026-11-22) |
| Goal | Every later session reads the rules Carson set in rounds 1 to 35; the app behaves exactly as before |
| Files, part 1 | `CLAUDE.md`; `CURRENT_STATE.md`; `CHANGELOG.md`; `docs/plan/rooftec-app-plan.md`; `docs/plan/open-items.md`; `docs/plan/rooftec-plan-rev19.md` (dated notes and edits); `docs/decisions/decision-register.md`; `docs/spec/` (permits-lead-source, data-model, permissions, constants tables, acceptance-pack, photo-contract, c-asphalt, b1-slice, backup-restore); `docs/research/source-rights-ledger.md`; `docs/reference/live-dependency-checklist.md`; `infra/oracle/README.md`; `deploy/docker-compose.yml`; `deploy/.env.example`; `server/buildings/import.ts`, `server/storm/import.ts` and `tests/unit/map-layers.test.ts` (edits 58 to 60, the only code changes); the reference copies `docs/reference/fixture-signoff-2026-11-17.md`, `docs/reference/legal/` (research, outline, review, 24 draft files) and `docs/research/labor-warranty.md`; the tests in `tests/unit/a1a-records.test.ts`; this record |
| Effort | Not measured |
| Commits | Nine on the task branch: rule-file edits 1 to 34; edits 35 to 57; edits 58 to 83; edits 84 to 87; these records; the tests; fix round 1 (register lines for edits 1 to 87, test words, quotes, copies); fix round 2 (a folder path in one copy, the test that finds it, this record); fix round 3 (two counts and two places in this record). None pushed |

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
| Store and brand names | A search of the recorded plan for a store name or a brand name found none. In the reference copies the three shingle makers in the warranty research were named Maker A, Maker B and Maker C. Part 2 (2026-11-24) restored the one maker the signed plan and `constants.md` name, Owens Corning, with its program names and its warranty-page link, in `docs/research/labor-warranty.md` and `docs/reference/legal/research-law.md`. The two makers those files do not name stay Maker A and Maker C |
| `npm run licenses:check` | Not run: no dependency changed |
| `npm run test:integration`, `npm run test:e2e` | Not run: no database or screen code changed |
| Exit lines | A.4: not run. Edits 43 and 44 change `docs/research/source-rights-ledger.md`, which the planning file ties to A.4 |

## Tests (part 1, run 2026-11-22)

`tests/unit/a1a-records.test.ts` holds the A1a tests that do not need the pinned canvas; the tests over the pinned files come with the canvas pin, after I1. Each passed:

- each of the ten golden files signed on 2026-11-17 is byte-identical apart from its status line: with the status it had when signed, its SHA-256 equals the one in `docs/reference/fixture-signoff-2026-11-17.md`;
- the machine-readable block and the rules pack block of `docs/spec/constants.md` have the SHA-256 they had on main (4fd481d), at constants version 0.5 and rules pack 0.1;
- a search of `CLAUDE.md`, `docs/spec/`, the signed plan and the source-rights ledger for the replaced phrases ("never requested", "never owner names", "owner enrichment", "allowlist", "no contractor or owner field", "an owner field fails", "crew-only", "$0 rule") finds only the lines the planning file keeps under a dated note, and five signed plan lines that still name the $0 rule (listed under open items);
- the old domain is found only in the history files the planning file names and in the two new lines of edits 65 and 66 that say the old address is gone (listed under open items); "app.rooftecstudio.com" is found in `deploy/.env.example`, `docs/spec/photo-contract.md` and both import files;
- a search of the recorded plan and the reference copies finds no model name, no advisor command name and no working-folder path. The test holds the names by their SHA-256 only, so it names none of them;
- none of the three price files is tracked (`git ls-files`).

| Check | Result |
|---|---|
| `npm test` | Passed: 83 files passed, 1 skipped; 1,208 tests passed, 1 todo (49 of them new) |
| `npm run typecheck` | Passed |
| `npm run constants:check` | Passed: the generated files are unchanged, version 0.5, rules pack 0.1 |
| `npm run secrets:check` | Passed |
| `npm run licenses:check` | Passed: 147 production packages, no copyleft |
| `npm run build` | Passed |
| `npm run test:integration` | Not run: this container has no Docker daemon and no PostgreSQL 18 with PostGIS. CI runs it |
| `npm run test:e2e` | Not run: no Playwright browsers and no database here. CI runs it |

## Defects and open items

- **The ten fixture status lines are not changed.** The sign-off file asks for each file's `status` line to say it is signed. Seven unit test lines assert the old status (`packages/domain/test/golden.test.ts` 211, `draft.test.ts` 148 and 199, `measurement.test.ts` 55, `pricebook.test.ts` 70, `quote.test.ts` 460 and 584), and A1a changes no test apart from edit 60. The ten sign-off lines are in `CHANGELOG.md`; the status lines and the seven assertions change together in a later step.
- **Left out of the reference copies**, because each sentence pointed only at a working copy that is not recorded: in the sign-off, the sentence giving the place of its separate check script; in the review, the two sentences giving the place of the copies of the drafts from before the review and from before its fixes. In the decisions record (register, part B), two sentences giving the line numbers of the planning session's task file. In the review (`docs/reference/legal/REVIEW.md`, line 363, under "Checks run after the fixes"), the pointer to the place of the review's own check script. Register part B also drops six sentences giving the place of the copies from before a round or a set of edits, one clause naming the copy of the plan from before the answers, and one clause giving the place of the scripts; the recorded plan drops seven "with the ending ..." clauses.
- **Source links that became descriptions with the maker swap:** where a source link named a maker, the copy names the source in words instead (for example "Maker C's own guidance page"): `docs/research/labor-warranty.md` lines 17, 36 and 37 (line 35 has its Owens Corning link again since part 2); `docs/reference/legal/research-law.md` lines 146 and 289; `docs/reference/legal/OUTLINE.md` line 480; `docs/reference/legal/drafts/workmanship-warranty.md` line 16. The links themselves stay with the planning session.
- **Not done here, from the sign-off file's section 7:** closing T11 items 8 and 14, T12 item 18, T13 item 2 and T14's fixture item in those task records.
- **Signed plan lines that still name the $0 rule** (`docs/plan/rooftec-plan-rev19.md`: the `CLAUDE.md` row of the documents table, "None of these changes the $0 rule.", the kickoff text, the spending-ladder opening and the comparison note). Edit 86 corrects `CLAUDE.md` only, and no edit covers these. The test lists them; whether they get a dated note is Carson's call.
- **Two new lines name the old domain** to say it is gone: `CURRENT_STATE.md` (the Domain line) and rule 9 of `docs/spec/photo-contract.md` (the Stable hostname rule). They are the new text of edits 66 and 65 as written. The test allows these two lines by their text.
- **"DeYoung Roofing" is still found outside the history files** (the planning file's section 12, test 3): the signed plan rows (the question 17 pilot row, "What five jobs cannot prove", the tunnel row, "Not in the table", C11 and S39); `server/cli.js` line 5; `infra/oracle/README.md` line 222; the old mock (`docs/design/mock/ui.js` and `history.html`); the City letter draft; `docs/tasks/design-cream.md`; `CURRENT_STATE.md` (the City GIS letter line, which says the draft has DeYoung Roofing as sender); and `tests/unit/design-leftovers.test.ts` line 58 (a sample the leftover test bans; it must stay). No edit covers them. Reported, not edited.
- **One "Oracle" hit outside the allowed list** (the planning file's section 11): edit 83's own dated note in `docs/plan/rooftec-plan-rev19.md`, which quotes Carson ("Hosting: AWS, not Oracle.").
- **Canvas pin:** next step, after I1.

## Time and cost

| Field | Value |
|---|---|
| Wall clock | Not measured |
| Provider wait | Not measured |
| User wait | Not measured |
| Cost | $0 spent by the task. Model usage: not measured |
| CI minutes | None: nothing was pushed |
