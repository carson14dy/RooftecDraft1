# Brief: A33b2, the agreement contract printed from the template

Project: Rooftec. Tier: L (the legal contract, a migration).

## Goal
The stored contract paper prints from the drafted `agreement` template (A32b, English) through `renderTemplate`, in place of today's hand-written lines, and records its wording version. The LLC is the contracting party, with the signature block from the company's legal identity (A18b, plan 1.4j). The execution record keeps the line renderer (A33b3 decides, by whether its fields have sources). Spanish sales stay refused (A33b3).

## Why
Plan A33 (grep "**A33 · " in docs/plan/rooftec-app-plan.md, ~1677-1690; the LLC line). Binding dated lines: docs/changes/2026-12-12-A33b.md (the three-way split; "no value a paper prints today may be lost"; A33b2 carries what the template references that the typed document has under another shape or the database holds, with a parity test) and docs/changes/2026-12-10-A32b.md (grammar: `renderTemplate` throws on a field the data does not hold). Mapping: docs/tasks/A33b.md "Template references" (agreement: 74 references, a 34, b 15, c 25).

## Scope
- In:
  1. A pure data builder (`packages/domain`) for the `agreement` template from the stored contract inputs. Class (a) values come from the typed contract document (sections, extras, roof, price, workNotIncluded, terms, footer). Class (b) values come from the database (company signer fields and the legal name and address from `server/settings.ts`; the quote and payment schedule as the server already reads them), carried into the document input by the server. Class (c): every unguarded unset value passes "not set" (the grammar throws on a missing field; invariant 6). The guarded blocks (`material_lines`, `hidden_condition_prices_set`, `insurance_funded`, `selection_sheet`, and others) get their flag false, so they don't print. Count today: 12 guarded, 2 replacing today's text with "not set" wording (`excise_line`, `material_price_change_rule`), 11 new "not set" lines (product, colour, items to choose, extras total, estimated work days, estimated completion, permit fee treatment, disposal, manufacturer registration, storm answer, insurance answer).
  2. The storm and insurance answers print "unknown" while the job records none (A33c records them); the template's "unknown counts as yes" for the storm notice stays as drafted, listed for counsel.
  3. Parity: one fixture, today's contract lines against the new paper. Every value today's contract prints appears on the new paper, or is listed in the test as replaced by template wording, or by a "not set" line for an unset constant (PRC-10, CLK-11, the taxes term).
  4. A new migration (114) lets a template-printed contract carry its wording record (a new contract `schema` value; relax `line_papers_no_wording` for that schema only); old contract rows keep a null record.
  5. The LLC party and signature block: the contract names `legal_name` as the contracting party and prints the company signer name and title from settings; a missing legal name already makes it a practice copy (`legal_name_not_set`).
  6. Tests: the data builder per class; guarded blocks absent; "not set" for each unset value, never a blank or a made-up value; the parity test; the wording record on a stored contract (integration); the PDF page count and footer; the t13, a33a, a33b and FX15 tests stay green.
- Out: the execution record from its template, the Spanish papers (A33b3), counsel's wording, the receipt and money papers (A34b), any screen.

## Constraints
No new dependencies. Synthetic data only. Migration 114 (check main and open branches first). Local database as in A33b1's brief. Run heavy checks one at a time. Report cap 15 lines.

## Acceptance checks
`npm run typecheck`; `npm test`; `npm run templates:check`; `npm run secrets:check`; integration a33b, t13, a33a, t9-export-restore, s31; `npm run build`; the whole e2e suite once.
