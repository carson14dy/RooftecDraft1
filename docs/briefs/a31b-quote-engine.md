# Brief: A31b engine: withdraw, compare, signed copy, valid-until at approval

Project: Rooftec
Tier guess: L (money, quote states, migration)
Skill stack (DYT Brain, Skill stacks): Feature build

## Goal
The quote version engine gains the remaining A31b moves: the preparer withdraws a version waiting for approval; two stored versions are compared line by line; a signed copy of a sent version is attached by whoever handed it over; the approver types (or accepts the suggested) valid-until date at approval. Server and domain only; the screen waits for A28.

## Why
Plan A31b ("Project: quote, compare, withdraw, signed copy, valid-until"), plan row "Project: quote" (:738), question 4 (Carson, 2026-11-16: "It can be typed when a quote is approved"; 2026-11-17: CLK-10 is 30 days, the Approve sheet starts at approval day + 30 and the approver can change it), W11 (a new valid-until on an approved version is a new version).

## Scope
- In:
  - **Migration `db/migrations/059_quote_withdraw_signed_copy.sql`** (the lane's spare):
    - `withdrawn` added to `quote_version_state`; the SQL transition table (`estimate_version_transitions()`, 014:565) and the guard (`estimate_version_guard()`, live body 026:195) allow `draft -> withdrawn` only, terminal, with `closed_by`/`closed_at` (and the check at 009:229-230 widened to it).
    - Valid-until at approval: the guard's approve branch (026:324-347) no longer forces `valid_until = approval day + hold_days`; it requires a `valid_until` on or after the approval's local day, set only in the approval update and never changed after (the existing immutability stays). `valid_until_needs_hold` (009:231) relaxed so a typed date needs no hold days. Change-order versions share this path (question 6, D1).
    - `quote_signed_copy` (append-only, RLS by company like `change_order_return_file`, 026:482): version id, bytes, media type, how it came (`method`, same values as the change-order file), `document_sha256` of the version's stored document, `created_by`, `created_at`, idempotency key.
  - **Domain** `packages/domain/src/quote.ts`: `VersionState` and `VERSION_TRANSITIONS` gain `withdrawn` (draft only); a pure `compareVersions(a, b)` over two stored customer views: each section, pricing mode, extras, discounts, total, valid-until, warranty and state, marking changed rows; unknown stays unknown; no cost or internal value.
  - **Server** `server/quotes.ts`:
    - `POST /quote-versions/:id/withdraw`: the version's preparer only (`prepared_by = actor`), while `draft`; 403 for anyone else, 409 for another state; optional reason.
    - Approve takes optional `validUntil` (ISO date). Default is approval day + the version's hold days (CLK-10, 30); required when hold days is unset; refused before the approval day. The stored document prints the typed date (`validUntilTerm`). Same for a change-order version's approval.
    - `GET /quote-versions/:a/compare/:b`: both versions on the same project and readable by the actor (`estimate.read`, job scope); built from stored rows only (`versionView`, the stored document), never a re-price. Amounts withheld by the shared step (`server/job-scope.ts` `stripAmounts`; A31a lesson) for a role whose customer amounts are withheld.
    - `POST /quote-versions/:id/signed-copy` (raw upload, the change-order pattern, `server/change-orders.ts:452`): while the version is `approved` or `issued` (not accepted, declined, voided, withdrawn); by the Owner or an Admin, or a member who handed this version over (a `delivery` row with `handed_by = actor` and this `version_id`); never the General contractor or Crew. `GET .../signed-copy` download for the Owner, an Admin and the uploader. Detail shows whether a signed copy is attached, by whom and when.
  - **Tests**: unit for `compareVersions` and the transition table (TS and SQL tables agree); integration `tests/integration/a31b-quote-engine.test.ts`: withdraw by the preparer returns the version (others refused, non-draft refused, stays terminal); compare shows only stored lines and marks changes, with amounts withheld for a General contractor and for Sales on another rep's job; a typed valid-until is stored and printed in the stored document, a date before approval is refused, the default is approval day + 30; an approved version's date never changes; a signed copy is attached by the hand-over member and the Owner, refused for others and for an accepted version, and downloads byte-identical.
- Out: the screen; Sales "submit for approval with a note" (prepare is submit today; open item); the agreement's signed copy (A32b); a reminder on expiry.

## Constraints
- Golden fixtures FX05, FX06, FX07, `25-square`, `two-mode`, `stale-price` unchanged. Accepted versions never change.
- Amounts follow `server/job-scope.ts` `stripAmounts` (A31a's lesson: a new key carrying amounts must be withheld there).

## Dated readings (A31a lane, 2026-12-10, recommended option)
- Withdraw is a written terminal state, like `returned`: the preparer prepares a new version from the live draft afterwards. Only the preparer withdraws (plan :738, "withdraw by the preparer"); the Owner or an Admin voids instead.
- A signed copy may be attached by whoever handed the version over or by the Owner or an Admin, while it is approved or issued; acceptance is still recorded by the Owner or an Admin (P-44).
- Compare reads the stored customer view only, so it never shows costs, and a role whose customer amounts are withheld sees no amount.

## Acceptance checks
- [ ] `npm run typecheck` exits 0
- [ ] `npm test` passes; golden fixtures unchanged
- [ ] `npm run test:integration` passes, including `tests/integration/a31b-quote-engine.test.ts`
- [ ] `npm run secrets:check`, `licenses:check`, `constants:check` pass
