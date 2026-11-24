# Task record: A1a, the app plan's first task (canvas pin follows I1)

This is the G7 record. Only measured values appear; anything not measured says so. Canvas pin: next step, after I1.

| Field | Value |
|---|---|
| Task | A1a of the app plan: record the plan, fix the state files, make the guardrail and spec edits 1 to 87, record Carson's answers and land the fixture sign-off of 2026-11-17. Part 1 (2026-11-22) made the edits, the records and the tests; part 2 (2026-11-24) landed the fixture status lines, the plan's round 35 and 36 lines, the signed plan's dated notes, rounds 36 and 37 and the fixed lists of allowed hits. The canvas pin (`design/canvas/v1/`, `sample-figures.json` and the tests over the pinned files) is the last step, after the canvas sweep I1 |
| Approved | Carson DeYoung: the plan's rule of working through the tasks (question 25, 2026-11-16); for commits on this task's branch, "Go ahead and commit" (2026-11-22); for its push, "Go ahead and push" (2026-11-24); and "Okay, keep going with everything." (2026-11-24) |
| Goal | Every later session reads the rules Carson set in rounds 1 to 37; the app behaves exactly as before |
| Files, part 1 | `CLAUDE.md`; `CURRENT_STATE.md`; `CHANGELOG.md`; `docs/plan/rooftec-app-plan.md`; `docs/plan/open-items.md`; `docs/plan/rooftec-plan-rev19.md` (dated notes and edits); `docs/decisions/decision-register.md`; `docs/spec/` (permits-lead-source, data-model, permissions, constants tables, acceptance-pack, photo-contract, c-asphalt, b1-slice, backup-restore); `docs/research/source-rights-ledger.md`; `docs/reference/live-dependency-checklist.md`; `infra/oracle/README.md`; `deploy/docker-compose.yml`; `deploy/.env.example`; `server/buildings/import.ts`, `server/storm/import.ts` and `tests/unit/map-layers.test.ts` (edits 58 to 60, the only code changes); the reference copies `docs/reference/fixture-signoff-2026-11-17.md`, `docs/reference/legal/` (research, outline, review, 24 draft files) and `docs/research/labor-warranty.md`; the tests in `tests/unit/a1a-records.test.ts`; this record |
| Files, part 2 | The status line of the ten golden files signed on 2026-11-17 (`fixtures/golden/`: fx06-warning-only, hip-dormer, two-mode, stale-price, fx06-finalized, fx07-version-chain, s31-holiday-clocks, fx15-communications, fx09-installments, t14-named-cases); the eight assertions on the old status and the test titles that said "proposed" (`packages/domain/test/`: draft, fx09, golden, measurement, pricebook, quote, slope); `tests/unit/a1a-records.test.ts`; `docs/tasks/T11.md`, `T12.md`, `T13.md` and `T14.md` (the closed fixture items); `CHANGELOG.md`; `CURRENT_STATE.md`; `docs/decisions/decision-register.md` (rounds 36 and 37); `docs/plan/rooftec-app-plan.md` (re-recorded: rounds 35 and 36); `docs/plan/open-items.md` (now 0 bytes); `docs/plan/rooftec-plan-rev19.md` (ten dated notes of 2026-11-22); `docs/research/labor-warranty.md` and `docs/reference/legal/research-law.md` (Owens Corning restored); `server/cli.js` (one comment: the bootstrap example names DeYoung Contracting); this record |
| Effort | Not measured |
| Commits | Part 1, nine on the task branch: rule-file edits 1 to 34; edits 35 to 57; edits 58 to 83; edits 84 to 87; these records; the tests; fix round 1 (register lines for edits 1 to 87, test words, quotes, copies); fix round 2 (a folder path in one copy, the test that finds it, this record); fix round 3 (two counts and two places in this record). They were pushed on 2026-11-24, and draft pull request 33 runs CI on them. Part 2, six more: the fixture sign-off (status lines, assertions, task records); the plan (rounds 35 and 36, the signed plan's notes, the makers, the open-items file); these records and the lists of allowed hits; the tests (first made as 8d99761 and amended before any push, which also bound the added-lines tests to this task's branch); fix round 1 (the five company notes, the inputs table of `CURRENT_STATE.md`, the A1a entry of `CHANGELOG.md`, the register's part E intro, this record); fix round 2 (one count, the push and CI lines and the wall clock of this record, the wide search's sentence, the makers' hashes written again without the price files). Part 2's first five commits were pushed on 2026-11-24, and draft pull request 33 runs CI on them |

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

## Checks and tests (part 2, run 2026-11-24)

Part 2 changes the lists of allowed hits in `tests/unit/a1a-records.test.ts` to the planning file's lists as fixed on 2026-11-24 (its sections 9, 11 and 12). Each allowed hit is named by its file, a piece of its text and the dated note or section that keeps it; any other hit fails, and so does a listed line that is no longer found once. Where a dated note keeps a line, the test also finds that note in the same file, and for the signed plan's $0 rule and company lines it finds the note close below the line. Each passed:

- the replaced phrases and "$0 rule" in `CLAUDE.md`, `docs/spec/`, the signed plan and the source-rights ledger: the lines kept under the dated notes of edits 42 and 48, the two notes, the two photo-contract lines, the two ledger rows, and the five signed $0 rule lines, each under its dated note of 2026-11-22 (five notes);
- the old domain in the whole repository: the five history files and the two lines of edits 65 and 66;
- "oracle" in the thirteen files that edits 58 to 83 change: the Oracle runbook as a whole (A52 deletes it), the history line of `CURRENT_STATE.md`, the part C lines C1, C4, C5 and C8, and edit 83's own dated note;
- the old company name in the whole repository: the history line of `CHANGELOG.md` and `docs/tasks/design-cream.md`; the signed plan's Identity line under edit 87's note, its six rows under five notes of 2026-11-22, and the six notes; the City letter draft (three lines) and the `CURRENT_STATE.md` line about it; the old mock; the Oracle runbook; the leftover test's sample; and one line of this record;
- each of the ten golden files signed on 2026-11-17 now says it is signed on its status line, and with the status it had when signed its SHA-256 still equals the one in the sign-off file.

The tests stage added 16 tests to the same file: `docs/plan/open-items.md` has 0 bytes; five on the register (rounds 35, 36 and 37 in order before part B, "rounds 1 to 37", round 36 and round 37 quoted word for word, round 37 read as a push with pull request 33 and no merge yet); three on the makers (the copies name no maker but Owens Corning; Owens Corning, its warranty link and Maker A and Maker C stay where the research names them; the signed plan and `constants.md` name Owens Corning); five on every line added since part 1 (found and not empty; no model; no advisor command; no working-folder path; no maker outside the allowed set); one that shows the maker check is live; and one on the makers' hashes. The five added-lines tests run only on this task's branch in a clone that holds part 1's last commit. They skip in CI's shallow clone and on any other branch, so a later task's lines are never held to them; the maker check over the copies still runs everywhere.

Store names, store numbers, price figures and product numbers of the three price files were searched for with a script kept outside the repository, over every line `git diff 819b075..HEAD` adds: none found, in the 601 added lines as of fix round 1 (run 2026-11-24, before and after the fix round's commit). A wider search, over every two-decimal number in the three files' text, matched on two lines of `CURRENT_STATE.md`: one is a slope already on main, the other the tail of a larger fixture amount; neither is a store price. The script and the price files stay outside git.

A temporary unlisted hit was added once to a tracked file for each of the four searches (the old company name, the old domain and the old host in `docs/spec/b1-slice.md`, "$0 rule" in `docs/spec/README.md`): the test failed on each and named the line, and passed again once the lines were removed.

| Check | Result |
|---|---|
| `npm test` | Passed, run after fix round 1: 83 files passed, 1 skipped; 1,283 tests passed, 1 todo (75 more than before part 2, all of them in `tests/unit/a1a-records.test.ts`, which now holds 124) |
| `npm run typecheck` | Passed |
| `npm run constants:check` | Passed: the three generated files match, version 0.5, rules pack 0.1; the generated files are unchanged |
| `npm run secrets:check` | Passed |
| Golden fixtures | Each of the ten signed files differs from main (4fd481d) on its status line only. No expected value changes |
| `npm run licenses:check` | Passed: 147 production packages, no copyleft. No dependency changed |
| `npm run build` | Passed |
| `npm run test:integration`, `npm run test:e2e` | Not run here: no Docker and no browsers in this container. Draft pull request 33 runs them in CI on the pushed commits |
| Exit lines | None touched by part 2 |

## Defects and open items

- **The ten fixture status lines: done in part 2 (2026-11-24).** Part 1 left them as they were. Part 2 changed each file's `status` line to say it is signed, with the eight assertions on the old status (`packages/domain/test/golden.test.ts` 211, `draft.test.ts` 148 and 199, `measurement.test.ts` 55, `pricebook.test.ts` 70, `quote.test.ts` 460 and 584, and `fx09.test.ts` 129, which part 1 missed); no expected value changes. The ten sign-off lines are in `CHANGELOG.md` under their own entry of 2026-11-17.
- **Left out of the reference copies**, because each sentence pointed only at a working copy that is not recorded: in the sign-off, the sentence giving the place of its separate check script; in the review, the two sentences giving the place of the copies of the drafts from before the review and from before its fixes. In the decisions record (register, part B), two sentences giving the line numbers of the planning session's task file. In the review (`docs/reference/legal/REVIEW.md`, line 363, under "Checks run after the fixes"), the pointer to the place of the review's own check script. Register part B also drops six sentences giving the place of the copies from before a round or a set of edits, one clause naming the copy of the plan from before the answers, and one clause giving the place of the scripts; the recorded plan drops seven "with the ending ..." clauses.
- **Source links that became descriptions with the maker swap:** where a source link named a maker, the copy names the source in words instead (for example "Maker C's own guidance page"): `docs/research/labor-warranty.md` lines 17, 36 and 37 (line 35 has its Owens Corning link again since part 2); `docs/reference/legal/research-law.md` lines 146 and 289; `docs/reference/legal/OUTLINE.md` line 480; `docs/reference/legal/drafts/workmanship-warranty.md` line 16. The links themselves stay with the planning session.
- **The sign-off file's section 7: done in part 2.** T11 items 8 and 14, T12 item 18, T13 item 2 and T14's fixture item each have a closing line of 2026-11-17.
- **Signed plan lines that still name the $0 rule** (`docs/plan/rooftec-plan-rev19.md`: the `CLAUDE.md` row of the documents table, "None of these changes the $0 rule.", the kickoff text, the spending-ladder opening and the comparison note). Edit 86 corrects `CLAUDE.md` only. Since part 2 each keeps its signed text under a dated note of 2026-11-22 that says the $0 rule became the $1,000 cap, and the planning file's section 9 lists them.
- **Two new lines name the old domain** to say it is gone: `CURRENT_STATE.md` (the Domain line) and rule 9 of `docs/spec/photo-contract.md` (the Stable hostname rule). They are the new text of edits 66 and 65 as written. Since part 2 the planning file's section 11 lists them, and the test allows them by their text.
- **"DeYoung Roofing" is found only where the planning file's list allows it** (its section 12, list of 2026-11-24): the signed plan rows under their dated notes; `infra/oracle/README.md` (the bootstrap example, deleted with the folder in A52); the old mock (`docs/design/mock/ui.js` and `history.html`); the City letter draft, which waits for Carson, and the `CURRENT_STATE.md` line about it; `docs/tasks/design-cream.md` and one `CHANGELOG.md` line (history); and `tests/unit/design-leftovers.test.ts` line 58 (a sample its test bans). `server/cli.js` line 5 names DeYoung Contracting since part 2. None of the others is edited.
- **Edit 83's own dated note names Oracle** in `docs/plan/rooftec-plan-rev19.md`, because it quotes Carson ("Hosting: AWS, not Oracle."). Since part 2 the planning file's section 11 lists it, and the test allows it with the part C lines.
- **The five company notes in the signed plan (fix round 1):** each says "DeYoung Contracting, the contracting subsidiary", as edit 87's note under Identity does and as Carson said in round 35. The legal name "DeYoung Contracting LLC" stays a generated value, never a fact (question 54).
- **Canvas pin:** next step, after I1.

## Time and cost

| Field | Value |
|---|---|
| Wall clock | From the commits' times only: part 1, 1 h 9 min 20 s from its first commit (16:24:22 UTC, 2026-11-22) to its last (17:33:42 UTC); part 2, 1 h 3 min 18 s from its first commit (02:45:42 UTC, 2026-11-24) to its last, fix round 2 (03:49:00 UTC, the commit's author time). Time before a part's first commit: not measured |
| Provider wait | Not measured |
| User wait | Not measured |
| Cost | $0 spent by the task. Model usage: not measured |
| CI minutes | Not measured. Part 1's nine commits and part 2's first five were pushed on 2026-11-24, and draft pull request 33 runs CI on them |
