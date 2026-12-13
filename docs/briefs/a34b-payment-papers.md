# Brief: A34b, the payment papers from the templates

Project: Rooftec
Tier: L (money papers, a migration). Plan gate passed 2026-12-13 under Carson's standing approval of 2026-11-06 (work the plan's tasks in order without stopping between them).
Skill stack: Feature build

## Goal
The invoice, the receipt and the credit memo print from the document templates (A32b English, A32c Spanish), in the sale's language, the way A33b1 and A33b2 print the agreement papers. Each stored paper records which wording printed and the exact printed text, so its fingerprint can be checked later.

## Why
The split of 2026-12-10 (`docs/changes/2026-12-10-A34a.md:7`): A34b is "the papers (invoice, receipt, credit memo, reminder) printed from the templates, after A33b sets that pattern". A33b1 (PR on main) and A33b2 (PR 196, merged 2026-12-13) set it. Today the money papers are plain line lists (`server/payment-pdf.ts:16`, `packages/domain/src/payment-document.ts:314`).

## Scope
- In:
  - **T1, domain (pure):** new `packages/domain/src/payment-paper.ts`, one export line in `packages/domain/src/index.ts`.
    - Input: the typed payment document (as stored today), the language (`paperLanguage`, `packages/domain/src/document-kinds.ts:62`) and the extra facts the templates name. Output: the PDF lines, the printed text, the fingerprint (`documentFingerprint`, `document-template.ts:163`) and one wording entry shaped like 113's (`{kind, docId, language, version, fingerprint}`, via `wordingFor`, `document-kinds.ts:78`).
    - Templates from `DOCUMENT_TEMPLATES` (`document-templates.generated.ts:17-19, 40-42`); render with `renderTemplate` (`document-template.ts:118`).
    - The credit memo renders Part A only (cut at its "END PRINTED DOCUMENT, PART A" marker); Part B, the refund record, is out.
    - Reuse `paperLines` (`agreement-contract.ts:218`, now on main) for headings, bold and gaps; add table rows and `- ` bullets in `payment-paper.ts` (a pre-pass or a wrapper), never by editing `agreement-contract.ts`.
    - Spanish long dates and Spanish fill words ("no establecido" style, mirror the A32c wording for "not set"); English uses `formatLongDay`.
    - The two pay-link sentences ("Pay now (bank or card) through the pay link" and its mortgage-company twin, and their Spanish twins) never print until A38b (`docs/plan/open-items.md:354`; `tests/unit/client-bundle.test.ts:108`).
    - A value with no source prints "not set" / "not assigned" (or the block drops where the template makes it optional): mailing address, every document number (NUM-1 unset, `docs/spec/constants.md:174`), lien waiver number, the excise line (MNY-4 unset). Unknown is never zero.
    - Money reconciles or reads unknown: original price plus accepted change orders must equal the verified contract cents, else the breakdown prints unknown; the credit memo's balances come from the ledger figures passed in, else unknown. Never a computed guess.
  - **T2, migration 171** `db/migrations/171_payment_paper_wording.sql`: `payment_document.wording_record jsonb` (null or a one-item JSON array of 113's shape) and `printed_text text`; both null or both set; copy 018's simulated / constant-ID backstop onto `printed_text`; rebuild the audit trigger to leave out `printed_text` as it leaves out `pdf` and `document_json`. Old rows stay null (no backfill). No "required on new rows" trigger (direct-SQL seeds and restore must keep working); the server always writes both and a test proves it. Also `server/export.ts` (the payment_document export, ~:250) carries the two columns, `docs/spec/data-model.md` names them, `tests/integration/table-guard.test.ts` covers the checks.
  - **T3, server wiring** (after T1, T2): `server/payment-documents.ts` (`insertDocument` :263, `createInvoice` :294, `createCreditMemo` :336, `createReceipt` :383, `receiptAfterApply` :449) and `server/payment-pdf.ts`. Language from `project.sales_language` at print time. Extra facts: company name, phone, email (`company_legal_value`), job number, contract version, original price and accepted change orders, payer name, cancellation clock. PDF footer page counter from `textPdf`'s `footer` option (`server/pdf.ts:159-164`, import only).
- Out:
  - Lifting the Spanish money-paper link refusal (`refuseSpanishPapers`, `server/agreements.ts:~562`, and its call sites in `server/deliveries.ts`, `server/paper-send.ts`): it turns on Carson's answer to "Spanish papers of record or practice copies"; open item.
  - The payment reminder (its template is a message, its fields have no source, its cadence is unsigned).
  - Credit memo Part B (the refund record). Screens. Constants. `canonical.ts`, `agreement-contract.ts`, `server/pdf.ts`, `server/agreements.ts`, `server/deliveries.ts`.
  - Golden values: FX09 (`docs/spec/acceptance-pack.md:57, :110, :162`; `fixtures/golden/t14-named-cases.json`) stay exactly as they are.

## Constraints
- Test-first. No new dependencies.
- **The receipt gains no new way to fail.** It is built inside the payment-recording transaction: a missing phone, email, payer, clock, change order or excise rate prints "not set"; nothing throws.
- Keep the old line functions (`invoiceLines` etc.) and `NUMBER_NOT_ASSIGNED` (other code imports them). The invoice marker R1 (a `payment_document` of kind `invoice`) stays true (`docs/plan/open-items.md:414`).
- A replayed request (same idempotency key) returns the stored bytes and stored language, never a re-render.

## Acceptance checks
- [ ] `npx vitest run tests/unit/a34b-payment-paper.test.ts packages/domain/test/fx09.test.ts`: template references pinned (Spanish equal to English); no pay-link sentence in either language; "not set" for the unset excise; FX09's T14-PROG-1 amounts ($9,250.00, $925.00, $2,775.00) on the new paper; mismatched change orders print unknown.
- [ ] `TEST_DATABASE_URL=… npx vitest run --config vitest.integration.config.ts tests/integration/a34b-payment-papers.test.ts tests/integration/table-guard.test.ts tests/integration/t9-export-restore.test.ts tests/integration/t14-*.test.ts tests/integration/a34a-payments-rules.test.ts tests/integration/a38a-link-kinds.test.ts tests/integration/a33b-agreement-papers.test.ts`:
  - English and Spanish invoice, receipt and credit memo stored with a wording record and printed text whose fingerprint matches;
  - a payment recorded with no company phone or email, no payer contact, no clock, no change orders and MNY-4 unset still stores a receipt, in both languages;
  - replay after a `sales_language` change returns the stored bytes;
  - wording record and printed text cannot be changed (append-only); old rows stay null;
  - the Spanish link refusal is unchanged.
- [ ] `npm run typecheck`, `npm test`, `npm run templates:check` (if present), `npm run secrets:check`, `npm run build` exit 0.

## Open questions (Carson)
1. Company phone missing at receipt time: prints "not set" (built that way) or refuse?
2. Spanish money papers: papers of record with the "(pendiente de abogado)" mark, or practice copies until counsel approves? The link refusal stays until this is answered.
3. The text or email carrying the link stays English plain text, even for a Spanish paper: acceptable?
4. An unknown cancellation clock: the invoice still prints "does not end your right to cancel" (built that way)?
5. Who signs off the Spanish fill words and date format?
