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
- `app/ui/legacy/*` total (`du -cb`): 1,123,973 B before (after PR 232), 946,221 B after. From main `c9f528b0` across the lane's three PRs: 1,377,983 B to 946,221 B.

## What the live pages read
- Nothing from these files. `app/pages/project/quote/`, `payments/` and `app/pages/pricebook/` cite the design's logic in comments only ("read and not imported"), and no file under `app/pages`, `app/routes`, `app/shell` or `server` imports `app/ui/legacy/`. The live money code (`packages/domain`, the server's pricing, ledger and invoice routes, the live bags) is untouched; the live side changes by three comments.
- The design logic was moved, not rewritten (`git diff -M`: three renames). Besides the header and the factory, the only lines changed are typed owner names read from the registry (same text, `person('owner').name`): Quote's "This quote belongs to" fallback (one line, two places) and Payments' stale-edit line. Pricebook had no typed name: only the header and the factory changed. No amount, rate, schedule or clock line changed.

## Checks (local)
- `npm run typecheck`: clean.
- `npm test`: see the PR (run on the final code).
- `npm run port:check`: 120 generated files match. Port report: 22 to 19 `@ts-nocheck` files (legacy 21 to 18), and the Quote and Payments design-leftover lines gone.
- Pixel gate, canvas checks (popup check 8 on Quote and Payments), end-to-end and the sample smoke: CI, see the PR.

## Exit lines
- None touched: no route, rule, money calculation, clock or document changed. F.8 $0 new spend: passed.

## Gates and agents
- Advisor plan gate (2026-12-14, for the lane's three PRs): go, with this PR at tier L and the done gate before it is marked ready.
- Advisor done gate: see the PR.

## Open items
- The sample boards are the design logic moved verbatim, not rewritten on the live builder (A36b's open item). Needs Carson's yes, or a rebuild on the live builder.
- `draft/main.ts` has no logic for these boards now either (CI does not load draft boards).
