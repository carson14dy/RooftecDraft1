# Brief: A43 Pricebook screen (A43b)

Project: Rooftec
Tier guess: L (prices and roles)
Skill stack (DYT Brain, Skill stacks): Feature build

## Goal
Price book in the office frame opens the design's `Pricebook` board on real data at `/pricebook`: Products and prices, Rates, Recipe, Hidden conditions and standing price, Suppliers and History tabs, with custom prices, "Restore the default" and the price import with a preview, for every role. The old Cream page is retired.

## Why
Plan row "A43 · Pricebook, custom prices and the price import" (`docs/plan/rooftec-app-plan.md:1782-1792`, Carson-approved). The engine merged (A43, commit 8ae9fb4); the screen was split off as A43b (`docs/plan/open-items.md:307-310`) and never built, so Price book still opens the old page (Carson, 2026-12-12, through the coordinator).

## Scope
- In: `/pricebook` in the `_office` layout; `Pricebook` in REPLACED (`app/shell/links.ts:86`); `app/pages/pricebook/`; retire `app/routes/pricebook.tsx` and its old-page test references; per-line write flags from the server; the import sheet; the history sheet; the tabs the engine serves.
- Out: new engine features (a suppliers read/write route, a hidden-conditions read, a price-event history route); deploys.

## Decisions (coordinator, 2026-12-12; dated lines in the change note and the decision register)
1. **Flags come from the write routes' own checks, per line and per person.** The client never branches on role for a write. GET `/pricebook` (and the rates read the page uses) gain a `may` per product and per rate line computed with `mayWritePrices` (`server/pricebook.ts:122`) and `checkRateRole` (`server/settings.ts:203-210`): LAB-2 and LAB-4 Owner/Admin only; coverage rows refused; Sales or a Project manager write prices only with "Sees internal costs"; the General contractor changes supplier prices and labor rates, never a customer rate, standing price, overhead or margin. No `may` key may be named like a money field the sweeps forbid (margin, overhead, cost …): use verbs (`setPrice`, `restore`, `flag`, `edit`, `setRate`, `restoreRate`, `import`, `standing`).
2. **Reads per tab.** Products: GET `/pricebook` (+ `/pricebook/costs` for roles holding `purchase.read`, which includes the General contractor). Rates: the read the Settings rates pane uses (`app/pages/settings/values.ts`, GET `/company/rates`) with the same writes (PUT `/rates/:id`, POST `/rates/:id/restore`, as `app/pages/settings/SettingsPage.tsx:351,383` call them). Recipe: `recipe` from GET `/pricebook`. Hidden conditions and standing price: GET `/pricebook/standing-prices` (Owner/Admin; others see the tab's empty or refused state, as the design draws for them). History sheet: each product's `history` (last 10 events) and GET `/settings/:id/history` for a rate line. A refused or failed read leaves the other tabs standing.
3. **Not served by the engine → held controls, open item "A43b engine gap":** the Suppliers tab's list and edits (no suppliers route), adding a product for the General contractor and the full Suppliers tab for him (`server/authorize.ts:201` withholds `pricebook.manage`; the plan row grants him suppliers), and a hidden-conditions read. Drawn by the design, not live; a press shows the "not built yet" toast as A29 held its controls.
4. **Restore the default on a supplier price** clears it to unknown (no default is recorded for a supplier price; open item, Carson to name defaults). The control keeps the design's label; its confirmation says the price will read "unknown"; the row then reads "unknown", never $0.00. On a rate line it restores the recorded value from `constants.md`.
5. **Money input** is parsed with the `packages/domain` exact parser (`parseScaled`, `packages/domain/src/fixed.ts:6`) to the dollars text the routes take ("42.50"); an empty field never posts 0; unknown stays unknown in every display (invariant 6).
6. **Writes:** each POST carries a fresh body `key` per press (idempotent retry: a double press makes one event); 409s (`key_reused`, `duplicate`, `no_price`, `no_custom`, `signed_wins`, `fingerprint_mismatch`) show the design's alert or stale banner, never a silent success.
7. **Import:** the PG-IMP sheet: pick a file → POST `/pricebook/import/preview` (saves nothing) → the preview rows and counts as the design draws them, "already imported" for the same file twice, refused rows named → Confirm posts `/pricebook/import/confirm` with `x-rooftec-file-name` and `x-rooftec-fingerprint`. Closing the sheet before Confirm saves nothing. Import fixtures are synthetic.
8. **The old page's calls** map to the new page: load (GET `/pricebook`), add product (POST `/pricebook/products`, roles with `pricebook.manage`), re-enter a price (POST `.../prices`), flags (POST `.../flags`), edit product (PATCH `/pricebook/products/:id`).
9. **Fragments** (`#rates`, a SKU arrival) are read after mount.
10. **Screen done** is measured as A29 did: the pixel gate's board-against-page cases for Pricebook (`tests/visual/cases-a7c.ts`, both sizes and the role cases there) at 0 different pixels in CI, plus a parity test of the production bag against the board's legacy logic for the role views (Owner, Gabe, Eli, Jaran) and the empty company. Any case not covered is named in the task record as not measured.

## Context pointers
- Engine: `server/pricebook.ts` (reads :274, :312, :495; writes :332, :433, :456, :469, :504), `server/pricebook-import.ts:261,273`, `server/settings.ts:203-210,226,274,328-329`, `server/authorize.ts:66-68,122,157,191,201`.
- Design: `design/canvas/v1/Pricebook.dc.html` (layout office; PAGE:LOGIC ~8584-8845; sheets PG-IMP, PG-RATE, PG-HIST).
- Pattern: A29 `app/pages/project/lead/`, A31a `app/pages/project/quote/`, A34 `app/pages/project/payments/`, A49 `app/pages/settings/`.
- Old page: `app/routes/pricebook.tsx`; references in `tests/e2e/design-cream-3.spec.ts:245-273`, `tests/e2e/canvas-gate/pages.ts:42`.

## Acceptance checks
- [ ] Integration (new `tests/integration/a43-pricebook-screen.test.ts`): for Owner, PM with and without "Sees internal costs", Sales with and without it, General contractor and Crew, every product and rate line's `may` flag equals what the matching write route answers (2xx vs 403/404); no `may` or read leaks a cost to a role without it.
- [ ] Unit: bag per tab and role, unknown prints "unknown", parity with the legacy logic, key coverage, hydration; `shell-links` with Pricebook in REPLACED; `client-bundle` forbids server modules.
- [ ] e2e: Owner sets a custom rate and restores the default; a supplier price restore reads "unknown"; an import preview saves nothing and Confirm saves; Sales sees no cost.
- [ ] `npm run typecheck`, `npm test`, `port:check`, `words:check`, `build` + `draft:check:prod`, `a15-sweeps`, `a43-*`, `t11-pricebook`, Settings tests.
- [ ] Pixel gate and canvas checks green in CI.

## Open questions
None blocking. Open items: decision 3 (engine gap), decision 4 (supplier defaults), the parked Sales proposal flow for PRC-1/PRC-2, LAB-5 refused by the import.
