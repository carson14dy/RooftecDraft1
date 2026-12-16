# Sample 2c: SAMPLE prices for sample jobs only

- **Task:** sample 2 lane, delegated by the coordinator for Carson DeYoung, 2026-12-16 (Carson, 2026-12-16: "SAMPLE prices (Recommended)").
- **Goal:** a sample job prices with made-up, labelled SAMPLE prices (a known total), a real job never reads or pins one, and unset stays unknown on real jobs.
- **Files:** `server/sample-prices.ts`, `db/migrations/312_sample_prices.sql`, `server/{export,settings,draft-quote,pricebook,pricebook-import,quotes,inspection,measurements,reports}.ts`, `packages/domain/src/quote-document.ts`, `app/pages/project/quote/bag.ts`, `tests/integration/{sample-prices,a49-settings,helpers}.ts`, `tests/unit/sample-prices.test.ts`, `docs/spec/data-model.md`, the change note and this record.
- **Effort:** one builder session.
- **Wall clock / provider wait / user wait / cost:** not measured.

## Checks and defects
- `npm run typecheck`: passed. `npm test`: 373 files passed, 1 skipped; 6492 tests passed. `npm run constants:check`: passed. `npm run secrets:check`: no credentials found.
- `npx vitest run --config vitest.integration.config.ts` (local PostgreSQL + PostGIS), one process at a time, on 121 files (t9, t11 to t15, a18, a30, a31, a34, a35, a36a, a43, a48, a49, sample, studio): 1445 passed, 1 failed. The failure is `t14-work-day.test.ts` test 1 (the privilege list also holds the table owner `postgres`: an environment difference in the local database, a table this change does not touch).
- A full-suite run (about 330 files) was started twice and stopped: the first overlapped another vitest process (two runs reset each other's database roles), the second showed 15 failures in 5 files under load. Those files pass alone. The one that touches code changed here, `t11-pricebook` F30 ("six concurrent creates"), passed 8 of 8 alone; in a 5-file parallel run it failed 3 of 14 times on the structures route (500s), and the same test failed 3 of 5 times in the same run on a clean `origin/main` checkout, so it is not caused by this change. The full suite is left to CI.
- Not run here: Playwright and the pixel gate (the only screen change is text added on a sample job).
- Changed expectation: `tests/integration/sample-job.test.ts` asserted the sample job's quote held at `total_unknown`; with SAMPLE settings its direct-rate total is known and the quote is approved. Defects found while building:
- `product_one_active_per_line` and `product_sku_active` (008) had no sample scope: a sample book would have collided with a real one. Fixed in 312 and in `assertNoCollision`.
- The price-book routes read the idempotency key as `key`, not `idempotencyKey`; `ensureSamplePriceBook` sends `key`.

## Exit lines
Rev 17 exit lines touched: none changed. The golden quote PDFs and the FX fixtures are unchanged (no expected value moved).
