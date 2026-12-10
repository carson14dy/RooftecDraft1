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
  - **Migration `db/migrations/059_quote_withdraw_signed_copy.sql`** (the lane's spare; nothing numbered above 059 redefines what it touches: guard last patched in 037:155-164, transitions 014:565, closed_fields 014:555, `valid_until_needs_hold` 009:231; the runner applies an unrecorded 059 on a database at 080, `server/migrate.ts:62-78`):
    - **No new enum value** (an enum value added in a file cannot be used in that file's transaction). A withdraw is written as the `returned` state plus a new column `estimate_version.withdrawn boolean not null default false`. The guard allows `withdrawn = true` only together with the `draft -> returned` move, only when `closed_by = prepared_by` (the database enforces "preparer only"), and only on a quote version (`amends_id is null`; a change-order version is not withdrawn, it is returned or voided by the Owner or an Admin).
    - **Valid-until at approval:** the guard's approve branch accepts a `valid_until` on or after the approval's local day instead of forcing `approval day + hold_days`; a null stays allowed only when hold days is unset (today's T12 path, `t12-quote-api.test.ts:44-105`, kept). `valid_until_needs_hold` relaxed so a typed date needs no hold days. Only the approve transition sets it; it never changes after (existing immutability). Start the new guard body from `pg_get_functiondef` on a fully migrated database (it is patched by 037's substitution), so the reviewer can diff old against new.
    - **`quote_signed_copy`** (append-only, RLS by company, grants and triggers like `change_order_return_file`, 026:482-545): `version_id` (key onto `estimate_version`), bytes, media type, `method` (same values as the change-order file), `document_sha256` of the version's stored document, `created_by`, `created_at`, idempotency key. Add it to every inventory that lists `change_order_return_file`: `server/export.ts` (268, 405, 665), `tests/integration/t9-export-restore.test.ts` (209, 217), `t15-schema`/`t15-tenancy-roles` style table lists where they enumerate tables, and `docs/spec/data-model.md`.
  - **Domain** `packages/domain/src/quote.ts`: `VersionState` and `VERSION_TRANSITIONS` do **not** change (a withdrawal is `draft -> returned` with the flag); the version view gains `withdrawn`. A pure `compareVersions(a, b)` over two stored customer views: each section, pricing mode, extras, discounts, total, valid-until, warranty and state, marking changed rows; unknown stays unknown; no cost or internal value.
  - **Server** `server/quotes.ts`:
    - `POST /quote-versions/:id/withdraw` (action `estimate.prepare`): the version's preparer only (`prepared_by = actor`), while `draft`, quote versions only; 403 for anyone else, 409 for another state or a change-order version; optional reason. It writes `returned` with `withdrawn = true`, `closed_by` the preparer; the detail and the version list show "withdrawn". Approver notices for a returned version (`server/notifications.ts:72, :251`) are not sent for a withdrawal.
    - Approve takes optional `validUntil` (ISO date). With no typed date the default is computed in SQL exactly as `holdDays()` does today (`server/change-orders.ts:166-172`), so an approval with no typed date stores the same document as today; with hold days unset and no typed date it stays null (unchanged). A typed date before the approval's local day is 400. The stored document prints the typed date (`validUntilTerm`). The same for a change-order version's approval (tested).
    - `GET /quote-versions/:a/compare/:b` (action `estimate.read`, job scope through the version-to-job lookup, deleted jobs included): both versions on the same project; built from stored rows only (`versionView`, the stored document), never a re-price. Amounts are structured fields (cents or unknown), never inside text; the response's `compare` key is handled explicitly in `stripAmounts` (`server/job-scope.ts`, like `changedPrices`), and the test asserts the raw body for a General contractor and for Sales on another rep's job.
    - `POST /quote-versions/:id/signed-copy` (raw upload, the change-order pattern, `server/change-orders.ts:452`; action `delivery.handover`, job scope): while the version is `approved` or `issued`; by the Owner or an Admin, or a member who handed this version over (a `delivery` row with `handed_by = actor` and this `version_id`); never the General contractor or Crew. `GET .../signed-copy` download (action `estimate.read`, job scope) for the Owner, an Admin and the uploader only. Detail shows whether a signed copy is attached, by whom and when. No new action is added.
  - **Tests**: unit for `compareVersions` and the transition table (TS and SQL tables agree); integration `tests/integration/a31b-quote-engine.test.ts`: withdraw by the preparer returns the version (others refused, non-draft refused, stays terminal); compare shows only stored lines and marks changes, with amounts withheld for a General contractor and for Sales on another rep's job; a typed valid-until is stored and printed in the stored document, a date before approval is refused, the default is approval day + 30; an approved version's date never changes; a signed copy is attached by the hand-over member and the Owner, refused for others and for an accepted version, and downloads byte-identical.
- Out: the screen; Sales "submit for approval with a note" (prepare is submit today; open item); the agreement's signed copy (A32b); a reminder on expiry.

## Constraints
- Golden fixtures FX05, FX06, FX07, `25-square`, `two-mode`, `stale-price` unchanged. Accepted versions never change.
- Amounts follow `server/job-scope.ts` `stripAmounts` (A31a's lesson: a new key carrying amounts must be withheld there).

## Dated readings (A31a lane, 2026-12-10, recommended option)
- Withdraw is a `returned` version marked withdrawn (plan: "withdraw returns the version to its preparer"), terminal: the preparer prepares a new version from the live draft afterwards, so a withdrawal uses up its version number, where the design says "version N is a draft again" (for Carson). A change-order version is not withdrawn.
- Approving with hold days unset and no typed date keeps a null valid-until (today's path); question 4's "the Approve step asks for it" is the screen's job (A31b screen). Only the preparer withdraws (plan :738, "withdraw by the preparer"); the Owner or an Admin voids instead.
- A signed copy may be attached by whoever handed the version over or by the Owner or an Admin, while it is approved or issued; acceptance is still recorded by the Owner or an Admin (P-44).
- Compare reads the stored customer view only, so it never shows costs, and a role whose customer amounts are withheld sees no amount.

## Acceptance checks
- [ ] `npm run typecheck` exits 0
- [ ] `npm test` passes; golden fixtures unchanged
- [ ] `npm run test:integration` passes, including `tests/integration/a31b-quote-engine.test.ts`
- [ ] `npm run secrets:check`, `licenses:check`, `constants:check` pass

## Build order
1. Migration 059 (flag, guard, valid-until rule, signed-copy table); the TS and SQL transition tables stay equal. Stop and report if any of these fails:
   - **Who writes `returned`:** the guard's role check (037:164) and the return route (`estimate.approve`) refuse Sales. Widen only for `withdrawn = true`, checking the actor with `app_user_id() = prepared_by` (not the `closed_by` column unless a trigger already forces it). Raw-SQL tests: a non-preparer cannot write a withdrawal; Sales still cannot write a plain return.
   - **Reason:** if `returned` requires a non-blank `state_reason`, a withdrawal writes the typed reason or the fixed text "Withdrawn by the preparer".
   - **Deployed order:** apply every migration except 059, then 059, and diff a schema-only dump against the fresh-order dump; any difference stops the build.
   - **Readers of `hold_days` after approval** (the derived expired state 014:164, `validity` in `server/quotes.ts`, `acceptCheck`, reminders, any printed hold period) read `valid_until`, so a typed date is honoured.
   - **Backups:** `withdrawn` is in the `estimate_version` export and restore lists and in `VERSION_SELECT`.
2. Valid-until at approval (quotes and change orders).
3. Withdraw.
4. Compare.
5. Signed copy and its inventories.
Then the full `npm run test:integration` before the PR.

## More tests (plan gate)
- A change-order version's withdraw is refused; the null valid-until path is unchanged; no "returned" notice goes out for a withdrawal, and the pending approval notice closes as on a return.
- Check how the A15 sweep fills route parameters (`tests/integration/a15-sweeps.test.ts`), so `:a/compare/:b` and the signed-copy routes are called with real ids; if not, assert the raw body in the A31b test.
- Task record: W11 (a new valid-until on an approved version is a new version) recorded as passed, failed or not run.
- Workers: if every integration suite skips with ECONNREFUSED, the local PostgreSQL stopped (`service postgresql start`), not a test failure.
