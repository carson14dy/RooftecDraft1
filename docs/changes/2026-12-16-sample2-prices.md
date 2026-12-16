## 2026-12-16: Sample 2c, SAMPLE prices for sample jobs only (migration 312)

Branch `claude/sample2-prices`. Task record: [sample2-prices](../tasks/sample2-prices.md). Tier L (money code).

Carson, 2026-12-16: "SAMPLE prices (Recommended)": made-up prices used only on sample jobs (`project.sample = true`), labelled SAMPLE wherever they show, never on a real job or a real customer document, never written into `docs/spec/constants.md` as Carson's rates. Real jobs keep constants.md; an unset line stays unknown.

### Scope
- `server/sample-prices.ts` (new): the sample set, a complete literal `EngineSettings` with version `sample-2026-12-16` (it ignores LAB-1, PRC-1, PRC-2 and every company typed value or custom rate), one made-up whole-dollar price per recipe line, the resolver (`projectIsSample`, `settingsOfProject`, `settingsOfVersion`) and `ensureSamplePriceBook(requester)`, which makes the sample products and prices through the real price-book API (fixed idempotency keys, so a second call writes nothing). `server/sample-job.ts` is not touched; wiring `ensureSamplePriceBook` into Add is the next change.
- `db/migrations/312_sample_prices.sql`: `sample` on `product` and `price_event`, tagged like 310; the two one-per-line and one-per-SKU indexes now hold within each kind; a sample settings version or a sample price row is refused on a project that is not a sample.
- The seam: the project id is now a required parameter of `SettingsFor` (`effectiveEngineSettings`, `seamSettingsFor`), `loadPricingInputs`, `loadDraftInput` and `loadProducts` (which takes `sample: boolean | "any"`). A sample project reads the sample settings and only sample price rows; any other project is unchanged and never loads a sample row. `defaultsAsOf` and `seamDefaultsAsOf` take the same branch by the version's project.
- Callers changed: `server/quotes.ts` (out-of-date flags per project, the quote page, prepare), `server/inspection.ts` (the takeoff and the measure view), `server/measurements.ts`, `server/draft-quote.ts` (the draft route), `server/reports.ts` (margin by job reads each job's settings), and `tests/integration/a49-settings.test.ts`.
- Price book: the Pricebook page, `/pricebook/costs` and the price import list and plan the real book only (the smaller change: no pixel reference moves); a price on a sample product is stamped with a SAMPLE store, never Carson's MAT-3 / MAT-4; a SKU or line collision is checked within the product's own kind.
- Label: the customer quote document's title reads "Roof replacement quote (SAMPLE prices: not a real quote)" for a sample project (`samplePrices` in the document context, absent for a real job, so a real document and its hash are unchanged). The shared PDF writer (`server/pdf.ts`) takes an opt-in `sampleNote`, printed first; the change-order PDF and the payment papers pass it for a sample project and nothing for a real one (their bytes are unchanged). The quote screen adds "(SAMPLE prices)" beside the page total, the big total, the version list's total and the approve sheet's total for a sample job.
- Export: `server/export.ts` carries `sample` for `product` and `price_event` (t9 checks every column is exported; 310 did the same for the roots).
- Sample set: MNY-4 (excise) and MTR-4 (Montana tax) stay unset, exactly as on a real Missoula job (Carson's lane rule: no legal or tax value is invented, even as a sample); the draft carries the `excise-unset` warning and the quote reads "Taxes and the contractor's excise: pending CPA review". The cost-derived mode on a sample job prices every material line, labor, overhead, margin and the floor.

### "synthetic-" checks and "sample-" in production
- `resolveEngineSettings`, `resolvePaymentSettings`, `resolveRulesPack`: test seams that require "synthetic-" and are refused in production. Unchanged: a "sample-" version is never a seam value, and a seam may not carry one.
- `sample-` is produced only by `sampleEngineSettings()`, only for a project whose DB tag is a sample, and 312 refuses it on any other project, in production as everywhere.

### Decisions
- Carson, 2026-12-16: build with the recommended option; he may change it later (SAMPLE prices as above).
- PRC-10 hidden-condition unit prices and CLK-11: `EngineSettings` types both as `null` (no engine shape). The sample set leaves them null, as a real job does; the draft keeps naming them as pending warnings, not as an unknown total. Widening the type would change real-job paths, so it is not done here.
- Dependency: migration 311 (a parallel pull request) makes `sample_purge()` seed every table with a `sample` boolean column; until it lands, Remove leaves these rows. 312 does not redefine `sample_purge()`.

### Not covered
- The agreement and closeout papers carry no SAMPLE line of their own (a Montana sample job's agreement is held for the unset rules, and nothing leaves the app, 310). They price from the frozen quote version, which is labelled.
- `server/sample-job.ts` (another builder's) is not edited. `tests/integration/sample-job.test.ts` changes three expectations: Add now approves the quote (the sample settings give a known direct-rate total) instead of holding it at `total_unknown`; the material lines stay unknown until Add calls `ensureSamplePriceBook`, which the coordinator wires in.
- Migration order: the runner applies every unapplied file in name order, so 311 may land after 312. Merge 311 first if it builds its table list when it runs; if it reads `sample` columns when `sample_purge()` runs, either order works.

### Checks
See the task record.

### Review fix (PR 312, SHOULD-FIX)
- The agreement (contract and notice of cancellation), the execution record, the completion certificate and the warranty now print the SAMPLE-prices line for a sample job, like the quote, change order and payment papers (Carson, 2026-12-16: SAMPLE prices are "labelled SAMPLE wherever shown"). `server/agreements.ts` and `server/closeout-documents.ts` read `projectIsSample` and pass `sampleNote` to `server/agreement-pdf.ts` and `server/closeout-pdf.ts`. A real job passes none, so its bytes are unchanged (the golden PDF tests pass untouched). Tests: `tests/unit/agreement-pdf.test.ts`, `tests/unit/t15-closeout-pdf.test.ts`, `tests/integration/sample-prices.test.ts`.
- The "Not covered" line above that says the agreement and closeout papers carry no SAMPLE line is superseded by this fix.
- e2e `tests/e2e/sample-walk-front.spec.ts` step 10 now expects the approved SAMPLE-priced quote (Total $11,492.00 (SAMPLE prices), customer copy titled "(SAMPLE prices: not a real quote)") instead of the PRC-3 block; the Montana agreement hold and the held deposit checks are unchanged.

### Excise and Montana tax (coordinator correction, 2026-12-16)
- The sample set no longer carries an excise rate: MNY-4 and MTR-4 stay unset, as on a real Missoula job. Outcome: the sample quote total stays KNOWN (Total $11,492.00 (SAMPLE prices) is unchanged, because the excise line is not part of the roof total while its include-in-base setting is off); the excise line stays unknown and the draft carries the `excise-unset` warning. Open for Carson: the real quote total will need a tax answer (MTR-4) before it is final.
