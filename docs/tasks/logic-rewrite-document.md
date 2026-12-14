# Task record: Logic rewrite, Document

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | The plan's "Logic rewrite" rule (`docs/plan/rooftec-app-plan.md:1091`) for the customer document viewer, which is already live on real data (A32, screen-done-document PR 227). Pattern: A36b ([record](A36b-hidden.md)), and [logic-rewrite-agreement](logic-rewrite-agreement.md) just before it. |
| Approved | Carson DeYoung approved the plan (2026-11-06); the coordinator started this lane (2026-12-13). |
| Tier | M (no money, clock or role code changes; a move with test re-points). |
| Goal | Delete `app/ui/legacy/Document.logic.ts` with no change in behaviour. |
| Branch | `claude/logic-rewrite-document`, stacked on `claude/logic-rewrite-agreement` (PR 228): both edit `REWRITTEN`, `tests/unit/rewritten-logic.ts`, the port report and `CURRENT_STATE.md`. Merge after PR 228. |
| Files | Moved: `app/ui/legacy/Document.logic.ts` to `app/sample/document-design.ts` (8,087 B to 9,019 B: the header and the `sampleDocument(shell, docs)` factory; the board extends the design's document logic, so the sample frame passes in both `_shell.logic` and `_docs.logic`). Edited: `app/sample/screen.tsx`, `tools/port/port.mjs` (`REWRITTEN`), `app/pages/document/bag.ts` (a comment only), tests `a32-document-parity`, `rewritten-logic`, `kit-design`, `shell-bag`, `sample-addresses`, `signin-logic`. Regenerated: `docs/tasks/A1b-port-report.md`. |
| Migration | None. |
| Effort | Not measured |
| Wall clock | Not measured |
| Provider wait, user wait | Not measured |
| Cost | Not measured. CI billed minutes: not measured. |

## Legacy logic bytes
- `app/ui/legacy/*.logic.ts` total: 1,386,070 B before (after PR 228), 1,377,983 B after. Measured from main: 1,447,145 B to 1,377,983 B across both PRs. `Document.logic.ts`: 8,087 B to 0.

## What the live page read
- Nothing. `app/pages/document/` never imported the legacy file; its bag cites it in a comment. `PAGE:LOGIC` is unchanged byte for byte (`git diff -M` shows only the header, imports and factory lines).
- The A32 parity test (`tests/unit/a32-document-parity.test.ts`) still runs the design's logic against the live bag, now loaded from the sample module.

## Checks (local, final code)
- `npm run typecheck`: clean.
- `npm test`: 319 files passed, 1 skipped; 6,091 tests passed.
- `npm run port:check`: 128 generated files match. The port report goes from 28 to 27 `@ts-nocheck` files, and legacy from 27 to 26.
- `secrets:check`: pass.
- `npm run sample:build` and `npm run sample:smoke`: 798/798 design links.
- Pixel gate, canvas checks, end-to-end: CI (see the PR).

## Review
- Reviewer (one round, on `948a9d6f`): pass, no blocker or should-fix. It confirmed the `PAGE:LOGIC` block's sha256 is unchanged, that `_shell.logic` and `_docs.logic` load into one module registry in the sample frame and in the tests (so the docs logic reads the `PAGE` that `sampleDocument` sets), and that `screen.tsx` imports `DocsModule` as a type only. One NIT: the draft host, already an open item.
- The branch then merged the Agreement head (`6c611897`), which widens the design-link scan in `sample-addresses` to `app/sample/*-design.ts`, so `document-design.ts` is scanned too.

## Exit lines
- None touched. F.8 $0 new spend: passed.

## Agents
- The lane built it directly; one reviewer round. No builder, checker or scribe.

## Decisions (2026-12-13, lane, "just do recommended")
- `REWRITTEN` value `logic-rewrite-document`.
- Tier M: the brief set tier L for Agreement only.

## Open items
- The sample board is the design logic moved verbatim, not rewritten on the live builder (A36b's open item, same pattern).
- `draft/main.ts` has no logic for Document now, as for SignIn, Settings, Project-Production and Project-Agreement; CI does not load draft boards.
