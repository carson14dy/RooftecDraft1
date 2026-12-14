## 2026-12-14: owner-open, a quote version reads "out of date" after a measure or price change

Scope: Carson's direction of 2026-12-14 (the app is his alone for now; features blocked only on his answers are built with the recommended option). Open item D1 "Measure correction or rate change after v2 is approved: flag v2 out of date and ask for v3? Drawn: no flag" (`docs/plan/open-items.md`). Brief: [docs/briefs/owner-open-quote-out-of-date.md](../briefs/owner-open-quote-out-of-date.md).

- `packages/domain/src/quote-staleness.ts` (new, pure): `quoteOutOfDate(snapshot, live)` compares a version's frozen snapshot with the live pricing inputs and gives the reasons: `sections` (a section or structure added or removed), `measurements` (a revision or the pinned measurement ids differ: a new measurement does not move a section's revision), `rates` (the frozen settings differ), `products` (a pin's revision differs, or a pin was added or removed).
- `server/quotes.ts`: `GET /projects/:id/quote` (each version) and `GET /quote-versions/:id` add `outOfDate`: `{ known: true, value, reasons }` for a draft, approved or issued version that is not superseded, else `null`. Computed at read time; the live inputs load once per read and only when a version qualifies. A change-order version compares against its own frozen settings (rule A18). No migration.
- `app/pages/project/quote/bag.ts`: the version card's empty `noteLine` slot carries "Measurements or prices changed after version {1} was prepared. Prepare version {2} to price the change." (not for the General contractor). The generated page and the pixel references are unchanged.
- `public/words/en.json`, `es.json`: the sentence's row.

Decisions:

- Carson, 2026-12-14: build with the recommended option; he may change it later. Flag the version; advisory only. Approval and acceptance are not blocked, and no stored version, snapshot, document or clock changes (invariant 2).

Checks:

- `npm run typecheck`: exit 0.
- `npx vitest run packages/domain/test/quote-staleness.test.ts`: 7 passed; `tests/unit/a31a-quote-bag.test.ts`: 48 passed (the new case failed first).
- `npm test`: 320 files, 6100 tests passed. `npm run words:check`: ok. `npm run secrets:check`: no credentials found.
- `tests/integration/t12-quote-api.test.ts`: a new case (a re-measure flags an approved version; an accepted version reads `null`). No local database; CI's PostgreSQL shards are the record.
- No golden fixture value and no constants.md value changed.
