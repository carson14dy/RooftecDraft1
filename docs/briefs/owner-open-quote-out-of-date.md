# Brief: a quote version reads "out of date" after a measure correction or a rate change

Project: Rooftec
Tier guess: M (advisory read only; no price, clock or state changes)
Skill stack: Feature build

## Goal
When a section is measured again, a section is added or removed, or a price setting the version froze changes after a quote version was prepared, the Quote tab tells the Owner that this version is out of date and that preparing the next version prices the change.

## Why
Carson, 2026-12-14: the app is his alone for now, and features blocked on his answers are built with the recommended option. Open item `docs/plan/open-items.md:166` ("Measure correction or rate change after v2 is approved: flag v2 out of date and ask for v3? Drawn: no flag"). Recommended and built: flag it. The flag is advisory: it never changes, blocks or re-prices a stored version (invariant 2: accepted versions and executed documents never change).

## Scope
- In:
  - A pure function in `packages/domain` (no I/O) that compares a version's frozen snapshot (`QuoteSnapshot`: its sections and structures with their `revision`, its settings, its product pins with their `revision`) with the live inputs the prepare route reads (`loadPricingInputs` in `server/quotes.ts` and the settings loader the prepare route uses), and returns `{ outOfDate: boolean; reasons: ("measurements" | "sections" | "rates" | "products")[] }`. "sections" = a section or structure id added or removed; "measurements" = same ids, any revision differs; "rates" = the frozen settings differ from the live settings; "products" = a pinned product's revision differs or a pin was added or removed.
  - The version read the Quote page uses (`server/quotes.ts`, the GET route(s) that return a version's detail/header to the page) adds `outOfDate: { known: true, value: boolean, reasons } ` for a version whose state is `draft`, `approved` or `issued` and that is not superseded; every other version gets no flag (`null`). Computed at read time; no migration and no new column (another lane owns schema changes; this lane's migration block 160-169 is not needed).
  - `app/pages/project/quote/bag.ts`: the version card's free slot `pgV.noteLine` (today always `""`, rendered by `app/ui/generated/_pages/Survey2-Quote.tsx:749` only when non-empty) carries `tp("Measurements or prices changed after version {1} was prepared. Prepare version {2} to price the change.", n, next)` when the flag is true and the viewer is not the General contractor. Do not touch the generated page or any pixel reference.
  - Word rows in `public/words/en.json` and `public/words/es.json` for the new sentence (key from `wordKey()` in `app/pages/project/quote/words.ts`), Spanish written plainly; follow how existing `app.*` quote rows are written.
  - Tests: a unit test for the domain function (each reason, and no reason when nothing changed); a bag test (find the existing `tests/unit/a31a-quote-bag.test.ts` pattern) showing the line appears for an out-of-date approved version and not otherwise; an integration test in the existing quote integration suite style (find it under `tests/integration/`) that prepares a version, measures a section again through the measurement route, and reads `outOfDate.value === true` with reason "measurements", and that an accepted version reads `null`.
- Out: blocking approve or accept; any change to stored versions, snapshots, documents, clocks or the agreement gate; the generated page, design files, pixel references; `/map`, `/properties`, studio import, sign-in, Settings writes, Document send.

## Constraints
- Pure domain code stays pure (no I/O). Unknown is not zero.
- Do not alter tables tagged `area_id` or add migrations.
- Commit messages name no AI model; no Co-Authored-By line naming a model.
- Keep the live-input read to the versions that need it (draft, approved, issued, not superseded), so list reads stay cheap.

## Acceptance checks
- [ ] `npm run typecheck` exits 0
- [ ] `npx vitest run <the new and touched unit test files>` passes
- [ ] `npm test` passes
- [ ] The integration test is written to run under `npm run test:integration` (CI runs it; no local database here)
- [ ] `npm run secrets:check` exits 0
