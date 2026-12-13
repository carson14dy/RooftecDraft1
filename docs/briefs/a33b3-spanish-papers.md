# Brief: A33b3, the Spanish agreement papers

Project: Rooftec. Tier: L (customer papers, legal wording, a refusal moved to execution).

## Goal
A Spanish sale (`project.sales_language = 'es'`) prepares its agreement and both notices in Spanish, as practice copies, from the Spanish templates (`DOCUMENT_TEMPLATES_ES`, A32c, translated 2026-12-10, not lawyer-approved). Only prepare and preview open. Execution and every send stay refused for a Spanish paper.

## Why
A33b's split (docs/changes/2026-12-12-A33b.md, lines 9 and 12: "A33b3, the Spanish papers after both: the refusal moves from prepare to execute, and the execution record moves to its template only if its fields have sources"). A33a line 12 (rows W40, W59): a Spanish sale prepares its papers in Spanish as practice copies; they cannot leave practice mode until a lawyer approves the Spanish wording; a sales talk not held in English never makes an English paper the paper of record. Dated lines: docs/changes/2026-12-13-A33b3.md.

## Scope
- In:
  1. The notice and contract builders (`packages/domain/src/agreement-notice.ts`, `agreement-contract.ts`, the counsel mark in `document-kinds.ts`) take a language and print from the Spanish template and manifest for `es`; the wording record entry says `language: "es"` with the Spanish version. The language comes from the same function the gate uses (`paperLanguageFor`).
  2. `server/agreements.ts` preview and prepare print the Spanish papers for a Spanish sale instead of refusing.
  3. The refusal moves to execute (`POST /agreements/:id/execute`, after the replay check, before `executeCheck`) and stays on every send of the agreement (deliveries, links, send controls). Each refusal is keyed on the stored paper's wording-record language and on the job's current sales language, so a job switched to English after prepare cannot execute or send its Spanish paper, and a job switched to Spanish after an English prepare cannot execute or send that English paper (A33a line 12; the corrected dated line); test both directions. The agreement's refusal reason is the gate's lawyer-approval reason when both word files hold a sentence for it; `spanish_papers_not_built` stays for the money papers (A34b, PR 199), untouched.
  4. Every route that acts on a prepared agreement is listed with what it does for a Spanish paper, each with a test: in-person hand-over, recording a signed return, the link's sign, the order gate, execute, send.
  5. No English from code inside a Spanish paper: every literal the builders or `server/agreements.ts` feed into the papers (practice banner, copy labels, footer, signer relationship, work type, installment names, "None listed", "unknown", an unsourced field's print) has a Spanish source in the template or `public/words/es.json`, or is listed (no new translation is written). A test holds that the Spanish render carries none of the listed English literals.
  6. Dates and similar formatted values inside a Spanish paper print in Spanish (month names) where the builders format them.
  7. PDF: every character of the Spanish templates encodes in the PDF font (`server/pdf.ts` `byteOf`); a Spanish agreement PDF test with ñ ¿ ¡; the notices' page count and layout rules hold in Spanish.
- Out: the receipt and money papers (A34b); the execution record's template (it stays on its line renderer: a Spanish paper cannot execute); counsel's wording; new translations; any screen.

## Constraints
No new dependencies. Synthetic data only. Migration only if migrations 113/114 reject `language: "es"` or a null `approvedOn` (then 115). Local database: PostgreSQL 16 + PostGIS at `postgres://rooftec:rooftec-dev@127.0.0.1:5432/rooftec`. Run heavy checks one at a time. Report cap 15 lines.

## Acceptance checks
`npm run typecheck`; `npm test`; `npm run words:check`; `node scripts/document-templates.mjs --check`; `npm run secrets:check`; integration `a33b-agreement-papers`, `a33a-agreement-rules`, `a38a-link-kinds`, `t13-agreement-api` and any new A33b3 file; unit `a33b-notice`, `a32c-spanish-templates`, `agreement-pdf`.
