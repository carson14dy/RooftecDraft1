# Brief: A32b, the wording templates (English) and the template renderer

Project: Rooftec
Tier guess: L (legal documents, money on documents)
Skill stack: Feature build

## Goal
The 17 switched-on customer documents exist as English wording templates copied from the approved drafts, render through one pure renderer, and are guarded by tests: statute words equal the saved statute text, "pending counsel" in the footer only, no forbidden clause, no unknown printed as $0.00, US spelling. Nothing is wired to a screen or a stored document yet (that is A32).

## Why
Plan A32 (docs/plan/rooftec-app-plan.md:1665) and 1.4e (line ~480). The split and every dated line are in `docs/changes/2026-12-10-A32b.md`; read it first. The old renderers (`packages/domain/src/{quote,agreement,change-order,closeout,payment}-document.ts`, `server/*-pdf.ts`) have pinned hashes and must not change.

## Scope
- In:
  1. `scripts/document-templates.mjs`: copies each template's printed section out of `docs/reference/legal/drafts/<file>.md` (verbatim, HTML comments kept) into `packages/domain/src/document-templates.generated.ts`. Bounds per file live in a manifest inside the script (start/end by exact marker text: `<!-- BEGIN PRINTED DOCUMENT…-->`/`<!-- END PRINTED…-->` where present; otherwise the file's own `---` separators or the "Printed document starts here" comment; for D07/D08 the cover page AND the form page). Parts not switched on are cut out by marker and listed in the manifest with their reason: D06 part 2 (subcontract terms), the adjustment-invoice part of D15, the app-sent part of D11. The drafts are NEVER edited. `--check` mode exits 1 on drift. Add `npm run templates` and `npm run templates:check` to package.json.
  2. Generated file also exports the wording manifest: per kind `{ kind, docId, language: "en", version: 1, approvedOn: "2026-11-17", source: <draft path>, fingerprint: sha256 hex of the template source }`.
  3. `packages/domain/src/document-template.ts` (pure, no I/O, no node:crypto; a hash function is passed in): `renderTemplate(source, data)` strips `<!-- -->` comments and supports `{{name}}`, `{{#if name}}…{{else}}…{{/if}}`, `{{#each list}}…{{/each}}` (item scope, then parent scope), nested. Strict: a referenced field missing from `data` throws with its name. A helper `printMoney(m: Maybe<number cents>, unknownWord)` (use `Maybe` from `unknown.ts`) never returns "$0.00" for an unknown. `documentFingerprint(render, hash)`: render with `document_fingerprint` = "" , hash the NFC text, then render again with that hash; it must be reproducible from the stored text by blanking the printed fingerprint.
  4. `packages/domain/src/document-kinds.ts`: the 17 kinds (D-id, file, printed title, customer-facing flag); the not-switched-on list (adjustment invoice, D18, D22, D06 part 2, D11 app-sent part, D23, D12) with reasons; `mayOpen(role, kind)` for the General contractor (Jaran): opens pick list, work order (D06 part 1), inspection report, certificate (D19), warranty (D20); refused on quote D01, agreement D02, change order D05, invoice D15, receipt D16, credit memo D17 (pick list and inspection report are kind names only here; their prints are A32). Read the role names from `packages/domain/src/access.ts`. `paperLanguage(salesLanguage, available)`: a Spanish sale never gets an English agreement or notice, and an English sale never a Spanish one; a missing language version refuses with a plain reason, never falls back. Export the new modules from `packages/domain/src/index.ts`.
  5. `tests/unit/a32b-templates.test.ts` (and a renderer unit test file if cleaner):
     - templates:check passes (no drift from drafts); fingerprints in the manifest equal sha256 of each template source.
     - Statute words: compare against `docs/reference/legal/statutes/*.txt` (saved 2026-12-10). D07 form (FORM BEGINS..FORM ENDS) vs SDCL 37-24-5.4(1) form; D08 form vs SDCL 37-24-51 notice form; the bold signature statement on D02 and D05 vs SDCL 37-24-5.3(1); the storm bold statement on D02, D03, D05 vs SDCL 37-24-51(1). Normalize: drop `**`, collapse whitespace, map the completed blanks back to the statute's blank labels per the drafts' comments. Allowed differences: exactly two, both in D07: "YOUR RESIDENCE" (statute "YOU RESIDENCE") and the added ", OR SEND A TELEGRAM". The test names them. Any other difference: do NOT edit a template or a draft to make it pass; stop and report the diff.
     - On printed text (comments stripped) of every template: no "licence|colour|honour|programme|neighbour|cancelled|cancelling" outside statute blocks (field names inside `{{}}` excluded); no "doing business as"; no "whichever is later" (the design's own cancellation sentence); no confession of judgment; no waiver of a cancellation right; no card or bank payment line (credit card, debit card, card number, ACH, bank transfer, routing number, wire); no "late fee"; no store or brand name (Home Depot, Menards, Lowe's, ABC Supply, Beacon, SRS, GAF, Owens Corning, CertainTeed, IKO, Atlas, Malarkey, TAMKO); every sentence with "deductible" is a negative one.
     - Footer: every template ends with the two-line footer and "Lines marked pending counsel have not been reviewed by a lawyer yet." `{{pending_counsel}}` never inside a statute block or a FORM BEGINS..FORM ENDS span.
     - Render every template with a synthetic filling built from its own field references (unknown money through `printMoney`): no "$0.00", no constant ID (reuse `internal-figure.ts`'s pattern/check), no internal key, no "simulated"; party line and signature from `partyLine`/`signatureBlock(DEV_LEGAL_SEED)` equal "DeYoung Contracting LLC" and "DeYoung Contracting LLC, by Carson DeYoung, Member". Synthetic values only, no real address or phone.
     - Renderer: missing field throws; if/else/each/nesting; fingerprint reproducible.
     - mayOpen matrix for the General contractor; paperLanguage both ways; no template exists for a not-switched-on kind.
- Out: Spanish versions (A32c); `server/documents.ts`, routes, migrations, search, PDFs, screens (A32); any change to existing renderers, word files (`public/words/*.json` refuse `paper.` keys), golden fixtures, constants.

## Context pointers
- Drafts: `docs/reference/legal/drafts/`, shared rules `shared-fields-and-patterns.md` (sections 1-9).
- Statute text: `docs/reference/legal/statutes/`.
- Patterns: generator + check like `scripts/` constants generator (`npm run constants` / `constants:check`); domain style `packages/domain/src/company-identity.ts`, `internal-figure.ts`, `unknown.ts`.

## Constraints
- No new dependencies. Pure domain code. No model names anywhere. No secrets.
- Report cap 15 lines; references as path:line.

## Acceptance checks
- [ ] `npm run typecheck` exits 0
- [ ] `npx vitest run tests/unit/a32b-templates.test.ts` passes
- [ ] `npm test` passes (all golden fixtures unchanged)
- [ ] `npm run templates:check` exits 0
- [ ] `npm run secrets:check`, `npm run licenses:check`, `npm run constants:check` exit 0
