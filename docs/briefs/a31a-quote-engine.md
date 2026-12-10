# Brief: A31a engine: the quote version's changed-price list and approval rules

Project: Rooftec
Tier guess: L (money: quote approval and prices)
Skill stack (DYT Brain, Skill stacks): Feature build

## Goal
The quote version detail (`GET /quote-versions/:id`) carries the Approve sheet's changed-price list: every price used on the version that differs from its default, with who changed it and when. A changed cost is listed for an approver who may not read costs, without its amounts. The approval rules of plan A31a are proved by tests.

## Why
Plan A31a ("Project: quote, the version life on the new screen") and plan 1.4c part 7: the Owner, an Admin or a Project manager approves every quote version, and the approver must see what was changed from the company's prices before approving. The screen (`app/pages/project/quote/`) waits for A28; this is the engine half only.

## Scope
- In:
  - `packages/domain/src/quote-changes.ts`: fix the typecheck error at :74: `SnapshotSection` has no `scope`; derive in-scope the same way `packages/domain/src/draft.ts:327` does (extract and export a small helper from draft.ts if needed, behaviour unchanged). Remove the SUPPLIER block and the `eventOrigins` input (see dated readings). Keep `changedPrices()` and `withoutCostAmounts()` pure.
  - `tests/unit/quote-changes.test.ts` (new): each listed kind (PRC-1 cash only, PRC-2 insurance only, LAB-1..4 only with a section in scope, LAB-6, LAB-7, PRC-8, PRC-11, PRC-4), unset default reads unknown never zero, empty list when nothing differs, `withoutCostAmounts` keeps who and when and drops default, value and reason on costs only.
  - `server/settings.ts`: an exported `SettingsFor`-shaped reader of the company default settings as of a time: constants.md plus the company list (`setting_value` rows with `created_at` at or before the version's preparation; append-only), with no custom price (`custom_rate`) applied. A seam twin (when `engineSettings` is passed, `server/api.ts:80-82`) returns the synthetic base unchanged; select it beside `settingsFor`.
  - `server/quotes.ts` `detail()` (:818-868): add `changedPrices` built from the snapshot, those defaults (as of the version's preparation), `custom_rate_visible` origins (latest row per constant ID at or before the version was prepared, user resolved to a name; no origin when that row's `value_after` does not match the snapshot value), and the version's preparer and preparation time. Strip with `withoutCostAmounts` when `!can(actor, "cost.read")`.
  - `server/authorize.ts:63-64`: bring the comments for `estimate.approve` and `estimate.accept` up to date with `packages/domain/src/access.ts` (the access table decides; approve is Owner/Admin and Project manager).
  - `tests/integration/a31a-quote-engine.test.ts` (new), using `tests/integration/quote-helpers.ts` and `helpers.ts`:
    1. A Project manager prepares and approves their own version; the record names them as preparer and approver.
    2. Sales and Crew are refused approval (403).
    3. A typed final price (PRC-11) is accepted from Owner/Admin only; a Project manager is refused.
    4. The draft customer preview lines equal the stored customer PDF lines.
    5. An accepted version never changes (approve, return, void, re-accept refused; snapshot hash unchanged).
    6. The changed list names who and when for a custom rate (e.g. a custom LAB-1 or PRC-1 set through the existing custom-price route before preparing).
    7. For a role without `cost.read`, a changed cost is listed without its amount.
    8. The list is empty when nothing differs from the defaults.
  - Task record `docs/tasks/a31a-quote-engine.md`, change note `docs/changes/2026-12-10-a31a-quote-engine.md`, CURRENT_STATE.md, licence list if it changes.
- Out: the screen (A28 first); Sales hand-over of an approved version and the crew's read of quote versions (skipped under Owner-first; listed as open items); any migration (059 stays spare; block 050–059); any golden fixture value.

## Context pointers
- `packages/domain/src/quote.ts:93` (QuoteSnapshot), `packages/domain/src/draft.ts:44` (DraftSectionInput)
- `packages/domain/test/quote-input.ts` (`freeze`, `choices`, `FULL_PRICES`, `MAIN`, `typed`); pattern: `tests/unit/quote-shape.test.ts`
- `server/settings.ts:54-77` (custom then typed then constants)
- `db/migrations/044_custom_rates.sql`, `008_pricebook.sql:81` (`entered_by`, `entered_at`), `055_price_role_hiding.sql` (role-limited views)
- `packages/domain/src/access.ts:172-174`
- Pattern for integration tests: `tests/integration/t12-quote-api.test.ts`

## Constraints
- No new dependencies, no migration, no change to an existing response field (add `changedPrices` only).
- Golden fixtures FX05, FX06, FX07, `25-square`, `two-mode`, `stale-price` stay unchanged.
- Unknown is not zero. Nothing from the list reaches a customer document.

## Dated readings (coordinator, 2026-12-10)
- "Default" is the constants.md value or the company list value, never the previous version; the list holds only prices used on the version's lines (approved by the coordinator 2026-12-10).
- (A31a lane, 2026-12-10, recommended option) A supplier price on a version is the pricebook's price, and the pricebook is the company list: it is its own default and is not listed. A per-version supplier override does not exist; if one is added later it joins the list.
- (A31a lane, 2026-12-10, recommended option) Defaults are read as of the version's preparation time (`setting_value` and `custom_rate` are append-only), so a company-list or custom-price change after preparation does not move an old version's list. A constants.md version change still does (the constants are read as they are now).
- (A31a lane, 2026-12-10, corrected after the integration run) Customer-price lines (PRC-1, PRC-2, PRC-11, PRC-4) carry customer amounts: the route's `stripAmounts` (`server/job-scope.ts`) withholds them by key, so every amount on the list is withheld where customer amounts are (the General contractor, Sales on another rep's job). The first reading, "no extra exposure", was wrong and leaked; fixed in cf8fbcd.

## Acceptance checks
- [ ] `npm run typecheck` exits 0 (apart from the known `virtual:react-router/server-build` line when no build exists)
- [ ] `npx vitest run tests/unit/quote-changes.test.ts` passes
- [ ] `npm test` passes, golden fixtures unchanged
- [ ] `npm run test:integration` passes, including `tests/integration/a31a-quote-engine.test.ts`
- [ ] `npm run secrets:check`, `npm run licenses:check`, `npm run constants:check` pass

## Open questions
- None blocking. Open items for Carson: Sales hand-over of an approved version; the crew's read of quote versions; the screen after A28.
