## 2026-12-12: debug, text shown to people was raw (money, role codes, pricing-mode codes, ISO days)

Found driving the office UI. Display edge only: no JSON value field, export, CSV or `formatDollars` changed.

### What changed
- **Money.** New `formatDollarsGrouped` (`packages/domain/src/units.ts`, "$9,250.00") for display words only. `contractFigure` (`server/dashboard-cards.ts`) uses it, so Pipeline rows, the Dashboard and the map drawer read "$9,250.00 contract". The Overview job file (`app/pages/project/overview/bag.ts`, `fileValueText`: Contract, Collected, a change order's amount) and the Index Jobs Contract column (`app/pages/index/values.ts`) are formatted in the client from the server's plain dollars. The JSON fields (`contract`, `contractCents`, the job file's `v`) are as they were.
- **Role names.** The Overview rail's "for estimator" / "for owner_admin" (screen-reader text), its who label and initials use the role's name (`roleWord`, same words as the shell's role names).
- **Pricing mode.** The Quote's "Compare v1 and v2" rows write "Direct rate, cash", "Typed final price" and the like (`modeCellText`, the Quote page's own words) instead of `direct-rate (cash)` and `final-entered`.
- **Days.** The Overview's cancellation-window line writes "Dec 16, 2026" (`daysInText`, the page's `dayText`) instead of "2026-12-16".
- No word file row was added: every English word used already had its `app.*` row in both languages. The "{money} contract" word has no pattern row in `public/words/en.json`, so the translation is unchanged.
- Tests that pinned the ungrouped display strings were updated (dashboard, pipeline, Index, e2e a30 text); none of those values is a golden value in `docs/spec/acceptance-pack.md` (no match for 9250 or 10000.00 there). Regression tests: `packages/domain/test/units-grouped.test.ts`, `tests/unit/a28-overview-bag.test.ts`, `tests/unit/a31a-quote-bag.test.ts`, `tests/unit/a47-index-values.test.ts`, `tests/unit/dashboard-cards.test.ts`.

### Open item for Carson
- The Index Jobs tab reads its contract from the schedule only (`server/index-lists.ts:146`), while the payment ledger falls back to the agreement (`server/payment-ledger.ts:288`). A job with an agreement and no schedule can show a contract on Payments and "none yet" on the Index. Left as is; which source the Index should read is Carson's call.

### Checks
`npm run typecheck`, `npm run words:check`, `npm run port:check`, `npm test` pass; integration tests a25a and a47 pass. End-to-end not run (shared local server).
- **Measure, locked after acceptance:** the lock card's section prices and total read the server's plain "9250.00"; they now read "$9,250.00" (`app/pages/project/measure/bag.ts`, through the Overview's `fileValueText`). The unit fixtures were pre-formatted and hid it; `tests/unit/a30-measure-bag.test.ts` now feeds the server's plain shape (failed before, passes after). Found by CI's `a30-measure.spec.ts`.
