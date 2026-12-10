# Task record: A31a screen, the quote's version life on the new screen (with A31b's controls)

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | A31a of the app plan (`docs/plan/rooftec-app-plan.md`, "A31a · Project: quote, the version life on the new screen"), the screen half, with A31b's screen controls (compare, valid-until, withdraw, signed copy). Tier L (money on screen, a role read change, a design re-pin) |
| Approved | The coordinator's queue, 2026-12-10, under Carson DeYoung's standing approval of working through the plan's tasks in order (2026-11-06). Brief `docs/briefs/a31a-quote-screen.md` (plan gate passed 2026-12-10 after a spike) |
| Goal | "The existing quote flow runs on the new screen": `/projects/:id/quote` in the office layout draws the generated `Survey2-Quote` page on real data; the old screen retires |
| Branch | `claude/a31a-quote-screen` (from main `0a20b1c`, main `00df1246` merged in) |
| Effort | Not measured |
| Wall clock | Not measured |
| Provider wait, user wait | Not measured |
| Cost | $0: no paid service, purchase or package. Model usage is Carson's own |
| Exit lines | F.8 ($0 new spend): passed. Invariant 2 (accepted versions stay): passed (engine tests unchanged; the page offers no edit of an accepted version). Invariant 3 and R8 (only measured values reach the customer): passed (the customer preview is the engine's; the bag computes no money). Invariant 6 (unknown is not zero): passed (`a31a-quote-bag` unit tests). B1.5 (unauthorized access denied server-side): passed for E1 (`a31a-screen-roles`). W11 (a new valid-until is a new version): unchanged from A31b, the page sends `validUntil` only at approval. The plan's test "Sales hand over an approved version from their own phone and are refused on any other": not run (E2, waits for a migration number). No other rev 17 exit line is touched |
| Golden fixtures | FX05, FX06, FX07, `25-square`, `two-mode`, `stale-price` unchanged: no file under `fixtures/` or `docs/spec/acceptance-pack.md` changed. `t12-fx06-finalized` and `draft-shape` are back to their main versions after E1 was narrowed |

## What was built

- **E1 (server):** the ten cost and margin warning codes (`COST_WARNING_CODES`, `server/draft-quote.ts`) are withheld from the General contractor on `GET /quote-versions/:id`, `GET /projects/:id/draft-quote` and the inspection takeoff; every office role keeps them (c-asphalt.md:51). First built for every role without `cost.read`, narrowed at the done gate.
- **P1** `app/pages/project/quote/{bag,data,words,repin-keys}.ts`: a pure `quoteBag` for the 185 keys the generated page reads, from engine reads only (no money arithmetic); the client data hook and every action (prepare with an idempotency key, approve with revision, snapshot hash and `validUntil`, return, void, accept, decline, withdraw, compare, signed copy). The typed final price is prepare then approve, and a failed approve is retried on the same version.
- **P2** `Quote.tsx`, the office route (`app/routes/project-quote.tsx` rewritten in place), `app/shell/links.ts`, 183+ words in English and Spanish; retired `app/components/quote/{PrepareForm,VersionActions,VersionDetail,VersionList}.tsx` and `tests/unit/quote-screens.test.ts` (`view.ts` kept for the agreement components); re-pointed e2e specs `t12-quote`, `t12-review`, `design-cream-4`, `design-cream-7`, `design-cream-review-R1`, `design-cream-shell`, `t13-agreement`, `t14-payments` (old to new locators in comments).
- **P3** compare, the valid-until field on P-40 and the typed-price sheet, withdraw (the preparer's own draft, with a reason), signed copy, "sent earlier".
- **R** re-pin of `design/canvas/v1/Survey2-Quote.dc.html`: show keys for the five drawn-sample cards, the warranty legend, the Owner's engine-less "Adjustments" fieldset and the margin-floor row (true in the design logic, false live); holes for the bundle sentinels and the sample texts the live page renders. Only Survey2-Quote's pin hash changed.
- **Role views:** the General contractor reads versions, states and section quantities, never a price, total, preview, fold, margin warning or action; Sales on another rep's job see no amount; the hand-over control is the Owner's and an Admin's only until E2.

## Checks (2026-12-10, local)

| Check | Result |
|---|---|
| `npm run typecheck`, `words:check`, `port:check`, `port:verify-canvas`, `secrets:check`, `licenses:check`, `constants:check` | Passed |
| `npm test` | 227 files; 4,090 tests passed |
| `npm run build && npm run draft:check:prod` | Passed (204 files, 11 sentinels); no "Larkspur", "Morgan Tate" or "P-1041" in `build/` |
| Pixel gate, pinned image | `page-quote-1440x900`, `page-quote-390x844`, `quote-history`: 0 different pixels |
| Canvas checks, Survey2-Quote, full depth | 8 passed, 2 skipped (the design detector is not installed here) |
| Integration, full (head 638f7805) | 162 of 163 files, 2,222 of 2,224 tests; the 2 failures were `t12-fx06-finalized` (E1's per-role warnings), fixed in c830ec10: `t12-fx06-finalized`, `a31a-screen-roles`, `t12-quote-api` 37 passed |
| End-to-end, full (head 161f00c3) | 179 passed, 5 failed: two were ours and fixed in 554f3449 (the version row's unknown total; R2's refusal heading on the new page), plus `t12-quote` FX07's fingerprint wait; three (`a27b-pipeline` :150 and :222, `a28-project` :72) forbid the design's sample time "10:12" and failed because the run crossed 10:12 am on the live clock; they pass on rerun (not this branch's) |
| After merging main `b9d86187` (merge 39b49d54) | `npm run typecheck`; `npm test` 4,596 passed; `words:check`, `port:check`, `port:verify-canvas`, `build`, `draft:check:prod` passed; integration 8 files, 108 tests (`a31a-screen-roles`, `a30-inspection-api`, `a30-inspection-sql`, `t12-fx06-finalized`, `t12-quote-api`, `a30-recommended`, `a30-engine-contract`, `a31a-quote-engine`); e2e 32 of 32 (`a31a-quote`, `t12-quote`, `design-cream-4`, `design-cream-review-R2`, `a30-measure`, `a35a-materials`) |
| Done-gate round (cd458176) and main `f3673263` merged (fe81059e) | E1 narrowed to the General contractor (c-asphalt.md:51: the margin-floor warning reaches the approver); `draft-shape` and `t12-fx06-finalized` back to main; a Project manager approves on the new page and sees the margin-floor warning (e2e); `app.total-unknown` in both word files; `design-cream-7` follows A28's frame. Local: `npm run typecheck`; `npm test` 4,602 passed; `port:check`, `port:verify-canvas`, `draft:check:prod` passed; integration 7 files, 110 tests (`a31a-screen-roles`, `t12-fx06-finalized`, `t12-quote-api`, `a31a-quote-engine`, `a31b-quote-engine`, `a15-sweeps`, `t11-draft-quote`); e2e 31 passed (`a31a-quote`, `t12-quote`, `t12-review`, `design-cream-4`, `design-cream-7`, `design-cream-review-R2`) |
| CI on 9a4f667a | `design-cream-7` :173 and :231 failed (ours, fixed above); `t9-backups` failed once on a connection reset to its own stand-in server (not touched by this branch) |
| Review | Second review (the fix round, the second re-pin, the merge): pass, one should-fix (`Total unknown` word key, fixed). First review: one should-fix (the engine-less prepare adjustments and leftover design copy) and five nits, all fixed |

## Ours, for Carson to overrule

See the change note.
