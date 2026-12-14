# Task record: Logic rewrite, Project-Agreement

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | The plan's "Logic rewrite" rule (`docs/plan/rooftec-app-plan.md:1091`) for the Agreement page, which is already live on real data (A33c2, A33d, screen-done-agreement PR 224). Pattern: A36b ([record](A36b-hidden.md)). |
| Approved | Carson DeYoung approved the plan (2026-11-06); the coordinator started this lane (2026-12-13). |
| Tier | L (the board carries the South Dakota and FTC cancellation clocks; the lane brief set tier L). |
| Goal | Delete `app/ui/legacy/Project-Agreement.logic.ts` with no change in behaviour: the live page keeps its own bag, and the sample board keeps the design's logic under `app/sample/`. |
| Branch | `claude/logic-rewrite-agreement`, from main `2496914f`. |
| Files | Moved: `app/ui/legacy/Project-Agreement.logic.ts` to `app/sample/agreement-design.ts` (61,075 B to 61,929 B: the header, the `sampleAgreement(shell)` factory, and three owner-name literals read from the registry). Edited: `app/sample/screen.tsx`, `tools/port/port.mjs` (`REWRITTEN`), `app/pages/project/agreement/bag.ts` (a comment only), tests `rewritten-logic`, `kit-design`, `shell-bag`, `sample-addresses` (also: its design-link scan now reads `app/sample/*-design.ts`, so Production's, Settings' and this board's sample logic stay scanned; A36b had dropped Production from it), `signin-logic`. Regenerated: `docs/tasks/A1b-port-report.md` (`npm run port`). |
| Migration | None. |
| Effort | Not measured |
| Wall clock | Not measured |
| Provider wait, user wait | Not measured |
| Cost | Not measured. CI billed minutes: not measured. |

## Legacy logic bytes
- `app/ui/legacy/*.logic.ts` total: 1,447,145 B before, 1,386,070 B after (`wc -c`). `Project-Agreement.logic.ts`: 61,075 B to 0.

## What the live page read
- Nothing. `app/pages/project/agreement/` never imported the legacy file. Its bag cites the design's logic in a comment ("read and not imported"), and a grep of `app/pages`, `app/routes`, `app/shell` and `server` finds no import of `app/ui/legacy/`. So the live side changes by one comment, and the clocks, the bag and the routes are untouched.
- The design logic was moved, not rewritten. In `PAGE:LOGIC` only two lines changed (`git diff -M`): the "Countersigned and executed by", "edited it at" and "prepared and approved by" sentences read the registry's owner name (design-leftovers scans `app/sample/`). `pgT`, `pgClk`, `pgNow` and every clock line are byte-identical.

## Checks (local, final code)
- `npm run typecheck`: clean.
- `npm test`: 319 files passed, 1 skipped; 6,091 tests passed.
- `npm run port:check`: 129 generated files match. The port report goes from 29 to 28 `@ts-nocheck` files, and legacy from 28 to 27.
- `secrets:check`, `licenses:check`, `constants:check`, `words:check`: pass.
- `npm run sample:build` and `npm run sample:smoke`: 798/798 design links.
- CI on `92277375`: 12 passed, 4 skipped (integration, stack and OpenTofu, by the changed-files rule). Pixel gate: `page-agreement-1440x900` and `page-agreement-390x844` 0 different pixels; `customer-link-agreement-1041-390x844` 0. Canvas checks on Project-Agreement (owner, depth top): checks 3 to 10 passed, check 8 (every popup closes on Esc, Close and an outside press) among them, 95 presses and 50 popups; checks 1 and 2 (design detectors) skipped, as on main. End-to-end and the sample build smoke passed.
- After the records commit (the link-scan widening): `npx vitest run tests/unit/sample-addresses.test.ts` 7 passed; CI on the new head, see the PR.

## Exit lines
- None touched: no route, rule, money, clock or document changed. F.8 $0 new spend: passed (nothing paid added).

## Agents
- The lane built it directly (a move of one file and test re-points; no builder, checker or scribe). One reviewer round: pass, no blocker or should-fix; one NIT (the draft host), already an open item.

## Gates
- Advisor plan gate (2026-12-13): go. The live side is a comment-only change, the PRs are stacked (Document from Agreement's head), and the sample logic is moved, not rewritten (A36b's open item, carried).
- Advisor done gate (2026-12-14): go, with this records commit: the CI and canvas numbers above, the agents line, and the design-link scan widened to `app/sample/*-design.ts`. No "screen done" claim: the A33 open items stay.

## Decisions (2026-12-13, lane, "just do recommended")
- `REWRITTEN` value `logic-rewrite-agreement` (the task's name, as A36b used its own).
- The mission skill's "wait for a go" at tier L was not held: no one watches this lane, and Carson approved running the plan's tasks without stopping (2026-11-06).

## Open items
- The sample board is the design logic moved verbatim into `app/sample/agreement-design.ts`, not rewritten on the live builder (A36b's open item, same pattern). Needs Carson's yes, or a rebuild on the live builder.
- `draft/main.ts` loads every board's logic from `app/ui/legacy/` and already has none for SignIn, Settings and Project-Production; it now has none for Project-Agreement. CI does not load draft boards (only `draft:check:prod`).
- The A33 open items for Carson stay as listed in [the screen-done note](../changes/2026-12-13-screen-done-agreement.md).
