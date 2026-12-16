# Sample 2c: SAMPLE prices for sample jobs only

- **Task:** sample 2 lane, delegated by the coordinator for Carson DeYoung, 2026-12-16 (Carson, 2026-12-16: "SAMPLE prices (Recommended)").
- **Goal:** a sample job prices with made-up, labelled SAMPLE prices (a known total), a real job never reads or pins one, and unset stays unknown on real jobs.
- **Files:** `server/sample-prices.ts`, `db/migrations/312_sample_prices.sql`, `server/{export,settings,draft-quote,pricebook,pricebook-import,quotes,inspection,measurements,reports}.ts`, `packages/domain/src/quote-document.ts`, `app/pages/project/quote/bag.ts`, `tests/integration/{sample-prices,a49-settings,helpers}.ts`, `tests/unit/sample-prices.test.ts`, `docs/spec/data-model.md`, the change note and this record.
- **Effort:** one builder session.
- **Wall clock / provider wait / user wait / cost:** not measured.

## Checks and defects
- `npm run typecheck`: passed. `npm test`: 373 files passed, 1 skipped; 6492 tests passed. `npm run constants:check`: passed. `npm run secrets:check`: no credentials found.
- `npx vitest run --config vitest.integration.config.ts` (local PostgreSQL + PostGIS) on 45 files (t11, t12, a18, a30, a31, a43, a48, sample, studio, t15-change-order): 564 passed. Plus a35-order-settings, t13-fx15, t15-readiness-api, t15-closeout-sql, t9-export-restore, a49: passed. A full-suite run started first was stopped (two runs at once reset each other's database roles, and several unrelated files failed on load); those files pass alone. The full suite is left to CI.
- Not run here: Playwright and the pixel gate (the only screen change is text added on a sample job).
- Changed expectation: `tests/integration/sample-job.test.ts` asserted the sample job's quote held at `total_unknown`; with SAMPLE settings its direct-rate total is known and the quote is approved. Defects found while building:
- `product_one_active_per_line` and `product_sku_active` (008) had no sample scope: a sample book would have collided with a real one. Fixed in 312 and in `assertNoCollision`.
- The price-book routes read the idempotency key as `key`, not `idempotencyKey`; `ensureSamplePriceBook` sends `key`.

## Exit lines
Rev 17 exit lines touched: none changed. The golden quote PDFs and the FX fixtures are unchanged (no expected value moved).
