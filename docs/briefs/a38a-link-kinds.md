# Brief: A38a, the link kinds (engine only)

Project: Rooftec. Tier: L (public API, money papers, roles).

## Goal
A customer link (`/l#t=…`) can carry a change order, a certificate, a warranty, an invoice, a receipt and a credit memo, with the same token, expiry, withdrawal and "not current" rules the quote and agreement links have; only the Owner or an Admin creates a money-paper link.

## Why
Plan A38 (grep "**A38 · " in docs/plan/rooftec-app-plan.md) and 1.4d. Binding dated lines: docs/changes/2026-12-10-A38a.md (read first).

## Scope
- In:
  1. Read first: `db/migrations/014_deliveries_links_quote_guard.sql` (signed_link :31-59, link_purpose :28, signed_link_guard :436, signed_link_commit_check :505, resolve_signed_link :523), `015_payment_purposes.sql`, `019_payment_deliveries.sql:8-9` (money papers in person only), `018_payment_documents.sql` (payment_document columns), `032_closeout_callback.sql` (closeout_document), change-order storage in `009`/`026`; `server/public-links.ts`, `server/deliveries.ts:420-710`, `packages/domain/src/delivery.ts`.
  2. Migration `db/migrations/111_link_kinds.sql` (A38a's number in this lane's block): whatever the database needs so a link's `files` may name a change-order document, a closeout document (certificate, warranty) and a payment document (invoice, receipt, credit memo), and so money papers may be delivered by link as well as in person (relax 019's in-person-only check for a link delivery; keep in person valid). Enum additions that must be committed before use go in their own migration file (as 015 did). If a guard function must change, copy its LATEST definition and change only what is needed; list the diff in your report. House pattern; export and restore lists if a table or column is added.
  3. `server/public-links.ts`: resolve and serve the new file kinds, each with its "not current" rule (superseded or voided → 410 `not_current`), the stored paper's own file only, nothing live; a change-order link never reaches the sign route. Titles in `FILE_TITLES`.
  4. `server/deliveries.ts` / `packages/domain/src/delivery.ts`: a `credit_memo` purpose; money purposes may create a `documents` link; only the Owner or an Admin (`delivery.send`) may; a Spanish sale's money-paper link refused with `spanish_papers_not_built` (A33a's reason). Do NOT add send controls to the payments read (A34a holds them; a follow-up un-holds).
  5. Tests: extend `tests/integration/t13-public-link.test.ts` patterns in a new `tests/integration/a38a-link-kinds.test.ts`: each new kind resolves and serves its file; not current after supersede or void; token in no table, audit row or log for the new kinds; Sales, Project manager and General contractor refused creating a money-paper link (route and database); Spanish sale refused; a change-order link cannot reach the sign route.
- Out: the screen (`app/routes/link.tsx`), send controls on the payments read, A38b's pay link, wording changes.

## Constraints
No new dependencies. Local DB: `TEST_DATABASE_URL=postgres://rooftec:rooftec-dev@127.0.0.1:5432/rooftec` (`pg_ctlcluster 16 main start` if down), `--config vitest.integration.config.ts`. Report cap 15 lines.

## Acceptance checks
`npm run typecheck`; `npm test`; `npm run words:check`; `npm run secrets:check`; integration: a38a, t13-public-link, t13*, t14-delivery*, t9-export-restore, migrations, a15-sweeps.
