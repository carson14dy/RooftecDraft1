## 2026-12-10: A31a engine, the quote version's changed-price list on the server

- **Scope:** the server side of A31a only. `packages/domain/src/quote-changes.ts` (new), `sectionScope()` exported from `draft.ts`, `defaultsAsOf` in `server/settings.ts`, `changedPrices` on `GET /quote-versions/:id` (`server/quotes.ts`), its amounts withheld in `server/job-scope.ts`, and the `estimate.approve` and `estimate.accept` comments in `server/authorize.ts`. No migration, no screen, no golden value. Task record: [A31a-engine](../tasks/A31a-engine.md).
- **Coordinator, 2026-12-10 (approved):** "default" is the constants.md value or the company list value, never the previous version; the list holds only prices used on the version's lines.
- **Ours (A31a lane, 2026-12-10, recommended option), for Carson to overrule:**
  - A supplier price on a version is the pricebook's price, and the pricebook is the company list, so it is its own default and is not listed. No per-version supplier override exists; one added later joins the list.
  - Defaults are read as of the version's preparation for the company list and custom prices (`setting_value` and `custom_rate` are append-only), so a later list or custom-price change does not move an old version's list; a later constants.md version still does.
  - The plan's test line "preview equals stored PDF lines" is read as: the approved preview equals the stored PDF text, and a draft preview differs from it only in the approval-dated lines (the date and the valid-until line), which approval fills in.
  - A custom price's who and when come from the latest custom-price row at or before preparation, only when its value matches the version's; a restored line or a mismatch shows no origin. The version's own choices (labor by hand, steep add-on, overhead, typed final price, extras) name the preparer and the preparation time.
  - The list follows the route's amount rules: a role without `cost.read` sees a changed cost's line, who and when, with no amount; a role whose customer amounts are withheld (the General contractor, Sales on another rep's job) sees every line with no amount.
- **Approval rules proved by tests:** a Project manager approves a version they prepared and is named as preparer and approver; Sales and Crew are refused (role refusal); only the Owner or an Admin types a final price; the approved customer preview equals the stored PDF text, and a draft differs only in the approval-dated lines; an accepted version never changes.
- **Held back:** the screen (after A28); Sales hand-over of an approved version and the crew's read of quote versions (Owner-first).
- **Open items:** under "A31a" in `docs/plan/open-items.md`.
- **Checks:** see the task record.
