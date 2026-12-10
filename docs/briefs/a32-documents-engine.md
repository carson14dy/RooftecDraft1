# Brief: A32, the customer document engine (list, inspection print, search group)

Project: Rooftec
Tier guess: L (roles, customer documents)
Skill stack: Feature build

## Goal
On a job, one list of its stored documents, each row shown only to roles that may open it, with the inspection report printable and the documents search group working; the General contractor's open/refuse list holds on the list and on the direct routes.

## Why
Plan A32 (docs/plan/rooftec-app-plan.md:1665). Dated lines: docs/changes/2026-12-10-A32.md (read first). A31a (PR 104, open) edits server/api.ts, quotes.ts, settings.ts, job-scope.ts, authorize.ts: keep api.ts to one registration line, append to authorize.ts, and touch quotes.ts only for the General-contractor refusal guard.

## Scope
- In:
  1. `server/documents.ts`, registered in `server/api.ts` with one line: `GET` a job's documents. Sources: estimate_document (`db/migrations/009_quote_versions.sql:481`, change_order kind `026:440`), agreement_document (`013:622`), closeout_document (`032:104`), payment_document (`018:6`), job_document (`028:79`), work_order_version (`029:290`), plus virtual rows for the pick list (`server/materials.ts:1070-1082`) and the inspection report (new). Each row: kind, title, created time, short fingerprint (null for the General contractor, as `server/index-lists.ts:205`), href to its existing download route. No amount, no owner name, no mailing address, no contractor name in any row. A row shows only when the actor passes the same check as that row's route: pick list `material.read`; work order `job.read` (see 3); closeout `closeout.read`; job files `company.read` + `photo.read` by kind; quote `estimate.read` + amounts rule; agreement `agreement.read`; payment docs `payment.read`; change order its own route's check. Reuse the routes' own helpers where they exist; do not write a second role table.
  2. General contractor refusal on customer paper: a small shared guard (in documents.ts or authorize.ts, appended) that refuses the general contractor role on quote, agreement (contract, notice, execution record), change order, invoice, receipt, credit memo documents. Apply it in the list and on the quote PDF and agreement document download routes (one-line guard each). Read the role names in `packages/domain/src/access.ts` / `server/authorize.ts:192-206`.
  3. Work order read for the General contractor on a job he is assigned to (`server/work-orders.ts:212`): allow it with the smallest change consistent with how assignment is checked elsewhere for him (look at job-scope.ts). The work order carries no customer amount (verify; if it does, strip it for him).
  4. Inspection report print: `GET .../inspection-report.pdf` from the permit's inspection entries (`server/production.ts:76` InspectionEntry: name, on, result, note) via `textPdf` (`server/pdf.ts:162`): fixed English labels and entered values only, no sentences, no amount, no owner name. Gate it like the permit's inspections are read today. "Not set"/"none recorded" wording for empty.
  5. Search group `documents` (`server/search.ts:147`, model on `customers` at `:105-124`): matches stored documents by kind title or job number within the company (RLS), cap 8, same per-row checks as the list, href to the job's document list. Replace `tests/integration/a20b-search.test.ts:143` (documents empty) with role assertions.
  6. `packages/domain/src/document-kinds.ts` `mayOpen`: either make it agree with the server checks (a test walks role x kind) or remove it and its tests; say which.
  7. `docs/plan/open-items.md`: one line for kinds/roles permissions.md does not name (certificate, warranty, notices for Sales, Project manager, Crew): refused meanwhile.
  8. Tests: `tests/integration/a32-documents.test.ts`: the General contractor opens pick list, work order, inspection report, certificate, warranty and is refused (list and direct route) on quote, agreement, change order, invoice, receipt, credit memo; Sales sees no payment document; list fingerprints equal the stored sha256 of each row; no row carries an amount/owner name/mailing address/contractor name for the General contractor or Crew (FX14, `docs/spec/acceptance-pack.md:142`); no stored document text in the seed contains "whichever is later" (the design's cancellation sentence). Unit tests for any pure helper. The a15 sweep (`tests/integration/a15-sweeps.test.ts`) must pass with the new routes (it fills `:id` from the seed).
- Out: the screen, the email sender, changed-price display (A31a), any template printing, any migration, golden fixtures, constants, words files.

## Constraints
- No new dependencies, no migration. Database tests cannot run locally (no PostGIS); write them carefully, CI runs them. Run everything else locally.
- Report cap 15 lines; references as path:line.

## Acceptance checks
- [ ] `npm run typecheck`
- [ ] `npm test`
- [ ] `npx vitest run tests/unit/<new unit tests>`
- [ ] `npm run secrets:check`, `npm run licenses:check`, `npm run access:check` if the access table changed
- [ ] CI: `npm run test:integration` (a32-documents, a20b-search, a15-sweeps, t9-export-restore unchanged)
