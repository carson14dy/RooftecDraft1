# Brief: A31a screen, the quote's version life on the new screen (with A31b's controls)

Project: Rooftec
Tier: L (money on screen, a role change for Sales hand-over, a design re-pin)
Skill stack (DYT Brain, Skill stacks): Feature build, screen port

## Goal
`/projects/:id/quote` in the office layout renders the project frame and the generated `Survey2-Quote` page on real data: the version list, the detail, prepare, approve (with the changed-price list and the valid-until date), return, void, accept, decline, the customer preview, history, compare, withdraw, signed copy and hand-over. The old `app/routes/project-quote.tsx` screen and its components retire. Done when the existing quote flow runs on the new screen (plan A31a).

## Why
Plan A31a (`docs/plan/rooftec-app-plan.md:1649-1654`) and A31b (`:1656-1660`). The engine halves are merged (A31a `4b3c511`, A31b `0a20b1c`). A28's frame is on main.

## Scope
- In (engine, small):
  - **E1 GC read:** `GET /quote-versions/:id` drops the cost and margin warning codes (`packages/domain/src/warnings.ts`: `overhead-unset`, `margin-unset`, `floor-not-checked`, `cost-scope`, `overhead-overridden`, `labor-overridden`, `steep-add-on`, `excise-unset`, `price-missing`, `price-unavailable`) for a role without `cost.read`, and keeps every other code (valid-until, escalation, hidden conditions, tax, final price entered, add-on, measurement and quantity codes) that Sales and the Project manager need to prepare and approve; a General contractor's bodies keep section quantities and states and hold no dollar figure, total, customer preview or margin warning (test on the raw body, incl. `stateReason` free text).
  - **E2 Sales hand-over: blocked, not in this PR.** `/handoff` and `/outcome` (`server/deliveries.ts:681-793`) use `delivery.send`, and migration 059's guard lets only the Owner or an Admin move a version to `issued` (`059:133-145, :190-196`). Opening them to Sales and the Project manager needs a database change, and the lane's migration block (050–059) is used up: the coordinator assigns a number, then E2 is its own follow-up. The page keys its hand-over control off for Sales and the Project manager meanwhile (they see the approved version and the Sent history).
- In (page), the A28 pattern (`app/pages/project/overview/`, `docs/briefs/a28-project-frame.md`):
  - **P1** `app/pages/project/quote/{bag,data,words,repin-keys}.ts`: a pure `quoteBag` for every key `Survey2-Quote.tsx` reads (`PageBody`/`PageAfter`, P-40 through `Sheets(v)`), from `GET /projects/:id`, `GET /projects/:id/quote`, `GET /quote-versions/:id`, `GET /projects/:id/deliveries`, `GET /me/access` and A28's model file. `pgFull` live; `pgOther` false (its buttons are fixed disabled); every design sample branch false live.
  - **P2** `Quote.tsx`, the route (rewrite `app/routes/project-quote.tsx` in place so the module id stays) under the office layout (`app/routes.ts`), `app/shell/links.ts` (REPLACED gains `Survey2-Quote`), words in `public/words/en.json` and `es.json`, retire and re-point (below), e2e.
  - **P3** A31b's controls on the same page: compare (`GET /quote-versions/:a/compare/:b`) and the valid-until field on P-40 and the typed-price sheet (both drawn for every role but the GC, so they must work), withdraw and signed copy (keyed).
  - **R** re-pin of `design/canvas/v1/Survey2-Quote.dc.html` (last, on the same head as P2/P3): the bundle sentinels (`#job=P-1041` hrefs :37, :99, :124, :334, :342, :425, :591; texts :592, :194, :610, :2244), the sample texts live branches render (:844 preparer's name, :675 and :2143 the setter's name, :1055 and :1509 "As of", :931, :167, placeholders :919 and :1753), and one show key per drawn-sample card (roof plan :161-256, pitch scale :465-547, inspection :549-595, "What the customer asked" :596-621, Materials :1006-1047), true in the design logic and false live. A28's re-pin rules: whole text nodes, no page-CSS rule reaching a hole's wrapper, the design logic returns the old strings, only this file's pin hash changes, pixel gate and canvas checks at 0 different pixels.
- Retire: delete `app/components/quote/{PrepareForm,VersionActions,VersionDetail,VersionList}.tsx` and `tests/unit/quote-screens.test.ts`; keep `app/components/quote/view.ts` (agreement components import it until A33) and `tests/unit/quote-view.test.ts`, `agreement-view.test.ts`, `t13-review-clock-screens.test.ts`; re-point `tests/unit/client-bundle.test.ts:93` (new page text) and `tests/unit/t14-payments-entry.test.ts:84`; re-point `tests/e2e/t12-quote.spec.ts`, `t12-review.spec.ts` and `design-cream-4.spec.ts:281-316` to the new page's dialogs.
- Out: the legacy logic file's deletion (the sample build needs it); P-31, P-32 and P-34 popups beyond what the flow needs; Sales "submit with a note" (D54, not in the engine; `subNot` false live, the preparer's own draft shows as waiting); prepare-sheet controls with no engine behind them.

## Dated readings (A31a lane, 2026-12-10, recommended option)
- The five drawn-sample cards get one show key each (true in the design logic, false live), the first re-pin to add a condition rather than a text hole: holes alone would still draw P-1041's geometry on every live job. The pixel gate must stay at 0 different pixels with the keys true.
- Acceptance methods: the design's four (signed paper, email reply, text reply, in person) map onto the engine's three: signed paper to `signed_paper`; `signed_pdf_returned` only when a signed PDF file is attached; a plain email or text reply, or in person, to `other` with the channel word kept in the note. For Carson.
- `pgFull` (the drawn P-1041 branch) runs live because only it holds history, compare and accept; `pgOther` lacks them (`Survey2-Quote.logic.ts:144-200`). So its five drawn-sample cards need show keys.
- No money arithmetic on the page: every total, "known so far" figure and history change shows the engine's value or is left out; the design logic's sums never run live.
- The typed final price is two calls (prepare a final-entered version with an idempotency key, then approve it with its date). If prepare succeeds and approve fails, the page shows the new draft version with the approve error on it, and a retry approves that version; it never prepares a second one.
- Prepare-sheet controls with no engine behind them (warranty choice, discount lines, the excise line, back-solve, a per-version "leave a section off") are off live through keys, so no button does nothing; open items for Carson. "Leave a section off" uses the existing job-wide section exclusion only if the page already offers it elsewhere; otherwise off.
- Format placeholders ("8,950.00", "Nov 21, 2026", "Nov 30, 2026") stay: they show a format, not a record.
- P-40's stale line keeps `kitStale` false; who and when show on the page (open item 82).

## Constraints
- Golden fixtures FX05, FX06, FX07, `25-square`, `two-mode`, `stale-price` unchanged. Unknown is never zero. Only measured or entered values on a customer document; the preview equals the stored PDF lines.
- No new dependency, no migration.
- Words in both languages; no design sample text on the live page; the production bundle holds no sentinel.
- Local checks first; one push when the PR is ready (coordinator, 2026-12-10).

## Acceptance checks
- [ ] `npm run typecheck`, `npm test`, `words:check`, `port:check`, `port:verify-canvas`, `secrets:check`, `constants:check`, `licenses:check`, `npm run build && npm run draft:check:prod` exit 0.
- [ ] Integration `tests/integration/a31a-screen-roles.test.ts` (E1, E2), `a15-sweeps`, `a15-job-scope`, `t13-*`, the full suite.
- [ ] Unit `tests/unit/a31a-quote-bag.test.ts`: key coverage; the GC's bag has no price, total, preview, fold or margin warning; Sales on another rep's job see no amount; no design sample name in the bag's output.
- [ ] End-to-end `tests/e2e/a31a-quote.spec.ts` and the re-pointed t12 specs: prepare, approve with a typed date and the changed-price list, return, void, accept, decline, preview, compare, withdraw, signed copy, hand-over by Sales.
- [ ] Pixel gate cases for Survey2-Quote (`tests/visual/cases-a7b.ts:18, :68`, `cases-a8b.ts:58`) and the canvas checks at 0 different pixels.

## Tickets
| Ticket | Goal | Owned files | Check | Depends on |
|---|---|---|---|---|
| E1 | GC read: warnings only with cost.read; raw-body proof | `server/quotes.ts`, `tests/integration/a31a-screen-roles.test.ts` | that test, `a15-sweeps` | none |
| E2 | Sales hand-over of an approved quote version on own job | `server/deliveries.ts`, same test file | that test, `a15-job-scope`, `t13-*` | none |
| P1 | Bag and data hook | `app/pages/project/quote/{bag,data,words,repin-keys}.ts`, `tests/unit/a31a-quote-bag.test.ts` | `npm test` | E1 |
| P2 | Page, route, links, words, retire, e2e | `app/pages/project/quote/Quote.tsx`, `app/routes/project-quote.tsx`, `app/routes.ts`, `app/shell/links.ts`, `public/words/*.json`, the retired/re-pointed tests, `tests/e2e/a31a-quote.spec.ts` | typecheck, `npm test`, `words:check`, e2e | P1, E2 |
| P3 | A31b controls: compare, valid-until, withdraw, signed copy | `app/pages/project/quote/*` | unit, e2e | P2 |
| R | Re-pin (holes + five show keys) | `design/canvas/v1/Survey2-Quote.dc.html`, `SHA256SUMS`, `tests/visual/goldens/manifest.json` (design field), regenerated `app/ui/generated/**`, `tests/unit/repin-text-nodes.test.ts`, `tests/unit/client-bundle.test.ts` | `port:check`, `port:verify-canvas`, the two unit tests after `npm run build`, pixel gate locally if the pinned browser image can run | P2, P3 |

## Parity table (P2, reviewer checks none is dropped)
Every old-screen action and T12 assertion maps to the new page: prepare (form "Prepare a version" -> PG-PREP dialog); approve ("Approve version N" -> P-40 with the changed-price list and the date); approve blocked (`approve-blocked` -> P-40's blocked reasons); approved note (`approved-note` -> the version's approval line); document preview and hash (`doc-preview`, `document-hash`, `open-pdf` -> the customer preview card, its stored-document line and the PDF link); record acceptance (`accept-form`, `accept-blocked` -> PG-ACC and its reasons); versions table (`versions-table` -> the version list); finding (`finding` -> the warnings/blocks list); detail total (`detail-total` -> the total card, engine value); return, void, decline (-> K6 reason dialogs); Crew sent to the crew page (unchanged). The builder lists the new locator for each in the e2e spec.

## Spike before P1 (plan gate)
Add one show key to one drawn card (roof plan) in the design file, run `npm run port`, `port:check`, `port:verify-canvas`, `repin-text-nodes`, and the Survey2-Quote pixel cases in the pinned image: the generated DOM with the key true must equal today's, with no wrapper. Also run the quote pixel cases and `tests/e2e/t12-quote.spec.ts` on untouched main first. If either gate cannot run locally, report before building.
