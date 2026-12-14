# Task record: Logic move, Project materials and Closeout

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | The plan's "Logic rewrite" rule (`docs/plan/rooftec-app-plan.md:1091`) for two job-tab boards whose live page is already on real data (in `REPLACED`, `app/shell/links.ts`): Project-Materials (A35a) and Project-Closeout (A37). Pattern: A36b ([record](A36b-hidden.md)), PRs 228 and 229, and this lane's first PR ([record](logic-move-overview-lead-measure.md)). |
| Approved | Carson DeYoung approved the plan (2026-11-06); the coordinator started this lane (2026-12-14). |
| Tier | M (no quote, payment or clock logic is moved into anything live; the lane brief set the money boards, Quote, Payments and Pricebook, tier L and the rest tier M). Second of three stacked PRs in this lane. |
| Goal | Delete the two boards' files under `app/ui/legacy/` with no change in behaviour: the live pages keep their own bags, and the sample boards keep the design's logic under `app/sample/`. |
| Branch | `claude/logic-move-materials-closeout`, stacked on `claude/logic-move-overview-lead-measure` (`d1b2a7bd`, PR 230). |
| Files | Moved (`git mv`, then the wrap): `app/ui/legacy/Project-Materials.logic.ts` to `app/sample/materials-design.ts` (55,365 B to 56,203 B), `Project-Closeout.logic.ts` to `closeout-design.ts` (38,326 B to 39,188 B). Edited: `app/sample/screen.tsx` (`SHELL_BOARDS`), `tools/port/port.mjs` (`REWRITTEN`), comments in `app/pages/project/{materials,closeout}/bag.ts`; tests `rewritten-logic`, `a35a-materials-parity`, `sample-addresses`, `signin-logic`. Regenerated: `docs/tasks/A1b-port-report.md`. |
| Migration | None. |
| Effort | Not measured |
| Wall clock | Not measured |
| Provider wait, user wait | Not measured |
| Cost | Not measured. CI billed minutes: not measured. |

## Legacy logic bytes
- `app/ui/legacy/*` total (`du -cb`): 1,217,664 B before (after PR 230), 1,123,973 B after. From main `c9f528b0`: 1,377,983 B to 1,123,973 B. After PR 231 (Team Hub) merged into main and main into the stack: 1,050,149 B (after PR 230) to 956,458 B.

## What the live pages read
- Nothing from these files: `app/pages/project/materials/` and `closeout/` cite the design's logic in comments only, and no live file imports `app/ui/legacy/`. The live side changes by two comments.
- The design logic was moved, not rewritten (`git diff -M`: two renames). Besides the header and the factory, only typed names changed, read from the registry (same text): "Carson DeYoung" is `person('owner').name` (Materials: five stale-edit lines and three entries in two order-timeline rows; Closeout: the review-request recipient list) and "DeYoung Contracting" is `COMPANY.name` (Closeout's review-request draft).

## Checks (local)
- `npm run typecheck`: clean.
- `npm test`: 319 files passed, 1 skipped; 6,091 tests passed.
- `npm run port:check`: 123 generated files match. Port report: 24 to 22 `@ts-nocheck` files (legacy 23 to 21), and the two boards' design-leftover lines gone.
- CI on `d9cff3a9` (the move) and on `f9031622` (with PR 230's `shell-links` change merged in): 12 passed, 4 skipped by the changed-files rule (integration, stack, OpenTofu). On `f9031622`: pixel gate 376 cases, every one 0 different pixels but the gate's own self-test (which must differ), among them `page-materials`, `page-closeout` and `project-closeout` at 1440x900 and 390x844; canvas checks (owner, depth top) 3 to 10 passed on Project-Materials (99 presses, 49 popups) and Project-Closeout (107 presses, 50 popups), check 8 (every popup closes on Esc, Close and an outside press) among them; checks 1 and 2 (design detectors) skipped, as on main; end-to-end and the sample build smoke (798/798) passed. After the records commit: see the PR.

## Exit lines
- None touched: no route, rule, money, clock or document changed. F.8 $0 new spend: passed.

## Gates and agents
- Advisor plan gate (2026-12-14, for the lane's three PRs): go. The tests needed no new helper: `boardLogic` (PR 230) already loads these boards for `popups`, `kit-design`, `shell-bag` and `repin-text-nodes`.

## Merge with main (PR 231, 2026-12-14)
- Main (PR 231, Team Hub) came in through PR 230's branch. The shared helpers take main's names: this PR's two boards are rows in the `SHELL_DESIGN` tables of `tests/unit/rewritten-logic.ts` and `app/sample/screen.tsx`; `REWRITTEN` and the `signin-logic` list keep every lane's entries; the port report was regenerated (19 `@ts-nocheck` files, legacy 18). After the merge: typecheck clean; `npm test` 319 files, 6,091 passed; `port:check` 120 match.

## Review
- Reviewer (2026-12-14) on this PR's own commit (`d1b2a7bd..d9cff3a9`): pass, no blocker or should-fix. It checked every changed line in full (the eight owner-name swaps in Materials, Closeout's recipient list and review draft) for identical text, the imports, the literal-path loads and the byte counts. NITs: a count in this record (fixed) and `docs/tasks/A35b.md:34`, a historical record that still calls the legacy Materials logic needed (left as history).

## Open items
- The sample boards are the design logic moved verbatim, not rewritten on the live builder (A36b's open item). Needs Carson's yes, or a rebuild on the live builder.
- `draft/main.ts` has no logic for these boards now either (CI does not load draft boards).
