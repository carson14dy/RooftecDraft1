# Task record: Logic move, Project quote, Payments and Pricebook

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | The plan's "Logic rewrite" rule (`docs/plan/rooftec-app-plan.md:1091`) for three boards that carry money and whose live page is already on real data (in `REPLACED`, `app/shell/links.ts`): Survey2-Quote (the Quote tab, A31a), Project-Payments (A34d2) and Pricebook (A43b). Pattern: A36b ([record](A36b-hidden.md)), PRs 228 and 229, and this lane's first two PRs ([record](logic-move-overview-lead-measure.md), [record](logic-move-materials-closeout.md)). |
| Approved | Carson DeYoung approved the plan (2026-11-06); the coordinator started this lane (2026-12-14). |
| Tier | L (quotes, payments and the price book carry money; the lane brief set them tier L). Run through the mission skill with the advisor's plan and done gates. Third of three stacked PRs in this lane. |
| Goal | Delete the three boards' files under `app/ui/legacy/` with no change in behaviour: the live pages keep their own bags and their money code, and the sample boards keep the design's logic under `app/sample/`. |
| Branch | `claude/logic-move-quote-payments-pricebook`, stacked on `claude/logic-move-materials-closeout` (`d9cff3a9`, PR 232), which is stacked on PR 230. |
| Files | Moved (`git mv`, then the wrap): `app/ui/legacy/Survey2-Quote.logic.ts` to `app/sample/quote-design.ts` (62,921 B to 63,759 B), `Project-Payments.logic.ts` to `payments-design.ts` (74,897 B to 75,768 B), `Pricebook.logic.ts` to `pricebook-design.ts` (39,934 B to 40,656 B). Edited: `app/sample/screen.tsx` (`SHELL_BOARDS`), `tools/port/port.mjs` (`REWRITTEN`), comments in `app/pages/project/{quote,payments}/bag.ts` and `app/pages/pricebook/bag.ts`; tests `rewritten-logic`, `a43-pricebook-parity`, `sample-addresses`, `signin-logic`. Regenerated: `docs/tasks/A1b-port-report.md`. |
| Migration | None. |
| Effort | Not measured |
| Wall clock | Not measured |
| Provider wait, user wait | Not measured |
| Cost | Not measured. CI billed minutes: not measured. |

## Legacy logic bytes
- `app/ui/legacy/*` total (`du -cb`): 1,123,973 B before (after PR 232), 946,221 B after. From main `c9f528b0` across the lane's three PRs: 1,377,983 B to 946,221 B. After PR 231 (Team Hub) merged into main and main into the stack: 956,458 B (after PR 232) to 778,706 B.

## What the live pages read
- Nothing from these files. `app/pages/project/quote/`, `payments/` and `app/pages/pricebook/` cite the design's logic in comments only ("read and not imported"), and no file under `app/pages`, `app/routes`, `app/shell` or `server` imports `app/ui/legacy/`. The live money code (`packages/domain`, the server's pricing, ledger and invoice routes, the live bags) is untouched; the live side changes by three comments.
- The design logic was moved, not rewritten (`git diff -M`: three renames). Besides the header and the factory, the only lines changed are typed owner names read from the registry (same text, `person('owner').name`): Quote's "This quote belongs to" fallback (one line, two places) and Payments' stale-edit line. Pricebook had no typed name: only the header and the factory changed. No amount, rate, schedule or clock line changed.

## Checks (local)
- `npm run typecheck`: clean.
- `npm test`: 319 files passed, 1 skipped; 6,091 tests passed.
- `npm run port:check`: 120 generated files match. Port report: 22 to 19 `@ts-nocheck` files (legacy 21 to 18), and the Quote and Payments design-leftover lines gone.
- CI on `7506d28a` (the move) and on `9449caae` (with PR 230's `shell-links` change merged in): 12 passed, 4 skipped by the changed-files rule (integration, stack, OpenTofu). On `9449caae`: pixel gate 376 cases, every one 0 different pixels but the gate's own self-test (which must differ); canvas checks (owner, depth top) 3 to 10 passed on Survey2-Quote (102 presses, 49 popups), Project-Payments (122 presses, 60 popups) and Pricebook (95 presses, 68 popups), check 8 (every popup closes on Esc, Close and an outside press) among them, and on the lane's other five boards; checks 1 and 2 (design detectors) skipped, as on main; end-to-end 297 passed; the sample build smoke 798/798. After the records commit: see the PR.

## Merge with main (PR 231, 2026-12-14)
- Main (PR 231, Team Hub) came in through the stack (PR 230's branch, then PR 232's). The shared helpers take main's names: this PR's three boards are rows in the `SHELL_DESIGN` tables of `tests/unit/rewritten-logic.ts` and `app/sample/screen.tsx`; `REWRITTEN` and the `signin-logic` list keep every lane's entries; the port report was regenerated (16 `@ts-nocheck` files, legacy 15). After the merge: typecheck clean; `npm test` 319 files, 6,091 passed; `port:check` 117 match.

## Exit lines
- None touched: no route, rule, money calculation, clock or document changed. F.8 $0 new spend: passed.

## Gates and agents
- Advisor plan gate (2026-12-14, for the lane's three PRs): go, with this PR at tier L and the done gate before it is marked ready.
- Reviewer (2026-12-14) on this PR's own commit (`d9cff3a9..7506d28a`): pass, no blocker, should-fix or NIT. It compared every changed line with the old files (only the owner-name swaps; no amount, rate, schedule, `usd()` or clock line), the imports, the live imports (none) and the byte counts.
- Advisor done gate (2026-12-14): go on the code, with two conditions before ready: a review of PR 232's own commit (done: pass) and these records filled in by head commit. The stack is updated by merging, not rebasing, as PR 229 did.

## Open items
- The sample boards are the design logic moved verbatim, not rewritten on the live builder (A36b's open item). Needs Carson's yes, or a rebuild on the live builder.
- `draft/main.ts` has no logic for these boards now either (CI does not load draft boards).
