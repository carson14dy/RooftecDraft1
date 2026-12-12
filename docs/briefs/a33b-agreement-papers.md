# Brief: A33b, the agreement papers printed from the templates

Project: Rooftec. Tier: L (legal papers, cancellation notices, the FTC and South Dakota clocks, a migration).

## Goal
The agreement's stored papers (contract, notice, execution record) print from the drafted wording templates (A32b English, A32c Spanish) through the template renderer. Each stored paper records which wording version it was printed with. The cancellation notice prints both notice forms the job needs as a copy pair per signer. The pinned notice strings in `tests/unit/agreement-pdf.test.ts` move to the template wording, with a dated line. No screen.

## Why
- Plan A33 (grep "**A33 · " in docs/plan/rooftec-app-plan.md, ~1677-1690): clock notices; a sale presented in Spanish prints its agreement, both copies of its cancellation notice and its receipt in Spanish; a paper with no approved Spanish version cannot be prepared; the LLC is the contracting party and the signature block reads from A18b.
- Binding dated lines: docs/changes/2026-12-10-A33a.md (the four-way split; A33b's scope at line 7; the Spanish hold at line 12), docs/changes/2026-12-10-A32b.md and docs/changes/2026-12-10-A32c.md (the templates, wording versions, "pending counsel" and practice mode), and the A33b lines in docs/changes/2026-12-12-A33b.md.

## Scope
- In:
  1. `packages/domain/src/agreement-document.ts` and `server/agreement-pdf.ts`: the contract, notice and execution record take their wording from `DOCUMENT_TEMPLATES` / `DOCUMENT_TEMPLATES_ES` via `renderTemplate` (`packages/domain/src/document-template.ts`), with the agreement's data. The pure part stays in `packages/domain`. Every value the papers print that reads "not set" keeps the practice gate's reasons (A33a `practiceCopy`); unknown never prints as a value.
  2. Notice: `noticesRequired` (A33a) decides which forms print, the door-to-door/home-solicitation notice and the storm notice. Each prints as a copy pair, "copy 1 of 2 (keep)" and "copy 2 of 2 (to cancel, sign and send)", once per signer, in the sale's language.
  3. Wording record: migration `113` adds, per stored `agreement_document`, the wording versions it was printed with: kind, docId, language, version, fingerprint, one entry per template used. It is written at insert and immutable after (the existing version-immutability rules). Fingerprints match `DOCUMENT_WORDING_MANIFEST`.
  4. Spanish: a sale presented in Spanish prints its papers from the Spanish versions as practice copies. A33a's reason `spanish_wording_not_lawyer_approved` keeps it in practice. The refusal `spanish_papers_not_built` becomes "a paper with no approved Spanish version cannot be prepared", naming the paper. Execution of a Spanish agreement stays held until a lawyer approves the wording.
  5. The LLC as contracting party and the signature block from A18b, if A18b's values exist in the company settings. Otherwise "Company legal name: not set" in the practice reasons (plan, 1.4j).
  6. Tests: `tests/unit/agreement-pdf.test.ts` pinned strings moved to the template wording (dated line); domain tests for the copy pairs per signer, both forms, Spanish, the wording record and fingerprint match; an integration test that a stored agreement's documents carry their wording record and that it cannot change; existing FX15, `s31-holiday-clocks` and `t13*` stay green.
- Out: the agreement screen (A33c, A33d); the receipt and the money papers (A34b); counsel's statutory wording (stays "pending counsel"); constants.

## Constraints
No new dependencies. Synthetic data only. Migration block 110-119 (113 next). Local database: PostgreSQL 16 + PostGIS 3.4 at `postgres://rooftec:rooftec-dev@127.0.0.1:5432/rooftec`. Run heavy checks one at a time. Report cap 15 lines.

## Acceptance checks
`npm run typecheck`; `npm test`; `npm run templates:check` (if present); `npm run words:check`; `npm run secrets:check`; integration: `t13*`, `a33a*`, `a32*`, `s31*`, FX15 files, the new A33b test; `npm run build`.
