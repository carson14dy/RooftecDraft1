## 2026-12-14: owner-open, a quote version reads "out of date" after a measure or price change

Scope: Carson's direction of 2026-12-14 (the app is his alone for now; features blocked only on his answers are built with the recommended option). Open item D1 "Measure correction or rate change after v2 is approved: flag v2 out of date and ask for v3? Drawn: no flag" (`docs/plan/open-items.md`). Brief: [docs/briefs/owner-open-quote-out-of-date.md](../briefs/owner-open-quote-out-of-date.md).

- `packages/domain/src/quote-staleness.ts` (new, pure): `quoteOutOfDate(snapshot, live)` compares a version's frozen snapshot with the live pricing inputs and gives the reasons: `sections` (a section or structure added or removed), `measurements` (a revision or the pinned measurement ids differ: a new measurement does not move a section's revision), `rates` (the frozen settings differ), `products` (a pin's revision or its pinned price-event ids differ, or a pin was added or removed; read only for a cost-derived version, because a product or supplier price never moves a direct-rate or typed price, so a price import does not flag those).
- `server/quotes.ts`: `GET /projects/:id/quote` (each version) and `GET /quote-versions/:id` add `outOfDate`: `{ known: true, value, reasons }` for a draft, approved or issued version that is not superseded, else `null`; the General contractor always reads `null`. Computed at read time inside a savepoint with a 500 ms lock timeout: a failed or blocked live load leaves the flags `null` and never fails or holds up the read. The live inputs load once per read and only when a version qualifies. A change-order version compares against its own frozen settings (rule A18). No migration.
- Known behaviour: a change to any frozen setting (`rates`) flags the version, even a setting its pricing mode does not read (an overhead change on a direct-rate version).
- `app/pages/project/quote/bag.ts`: the version card's empty `noteLine` slot carries "Measurements or prices changed after version {1} was prepared. Prepare version {2} to price the change." (not for the General contractor). The generated page and the pixel references are unchanged.
- `public/words/en.json`, `es.json`: the sentence's row.

Decisions:

- Carson, 2026-12-14: build with the recommended option; he may change it later. Flag the version; advisory only. Approval and acceptance are not blocked, and no stored version, snapshot, document or clock changes (invariant 2).

Defects found and fixed before ready:

- Review: the integration case's second roof area needed `supersedes` and a reason (409 `already_measured`); a new price observation leaves a product's revision alone, so the pinned price-event ids are compared too.
- CI (Integration 3 of 3): `tests/integration/t12-races.test.ts` timed out; its accept helper reads the version while the test holds `price_event` in access exclusive mode, and the flag's live load waited on it. Fixed by the 500 ms lock timeout in the flag's savepoint; the shard then passed.
- Done gate: a supplier price import would have flagged every open direct-rate quote; the `products` reason is now read for cost-derived versions only.

Checks:

- `npm run typecheck`: exit 0.
- `npx vitest run packages/domain/test/quote-staleness.test.ts tests/unit/a31a-quote-bag.test.ts`: 57 passed (the new bag case failed first).
- `npm test`: passed (320 files before the last merges of main; CI's Node 26 checks are the record on the head). `npm run words:check`: ok. `npm run secrets:check`: no credentials found.
- `tests/integration/t12-quote-api.test.ts`: a new case (a fresh draft reads false; a re-measure flags the draft and the approved version; an accepted version reads `null`; the stored snapshot hash is unchanged). No local database; CI's PostgreSQL shards are the record.
- No golden fixture value and no constants.md value changed.
