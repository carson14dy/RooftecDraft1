---
publish: false
type: session
project: Rooftec
date: 2026-12-13
tier: L
status: in review (PR 199 open)
---
# 2026-12-13 A34b payment papers from the templates

**Who:** coordinator (tier L: plan gate passed 2026-12-13, done gate and acceptance). Agents: builder, fixer, reviewer, checker, scribe. Advisor gates: plan (passed), done (coordinator's call).
**What:** The invoice, receipt and credit memo papers print from their templates in English and Spanish. Each stored paper records its wording version and printed text (migration 171). No screen.
**When:** 2026-12-13, branch `claude/a34b-payment-papers`, PR 199. Commits: `63a65771`, `c16aaa7d`, `43b45b83` (plus the brief `adcef5d0`). Recent commits: (unchecked at write time).
**Where:** repo RooftecDraft1. Files: `packages/domain/src/payment-paper.ts`, `db/migrations/171_payment_paper_wording.sql`, `server/payment-documents.ts`, `server/payment-pdf.ts`, `server/export.ts`, `docs/spec/data-model.md`, the A34b tests. Records: `docs/tasks/A34b.md`, `docs/changes/2026-12-13-A34b.md`.
**Why:** Plan A34 (payments) needs the money papers from the templates before the payments screen can show them. Goal: the money papers carry their wording version, and no paper loses a value.
**How:** `npm run typecheck` exit 0; `npm test` 5,650 passed; database subsets 107 passed; t14-* 237 passed, 1 failed locally (environment: grants list shows the local owner role; CI to confirm); secrets, constants, licences, templates checks and build pass. CI on PR 199: (unchecked). Verify again: `npm run typecheck && npm test`, then `npm run test:integration` on a fresh database.

## Decisions for Carson's yes
- Placeholders with no source print "not set" (English) or "no definido" (Spanish), never a figure. Proposed by the builder; reason: invariant 6. (Carson to confirm.)
- Pay-link sentences stay withheld until A38b. Proposed by the plan gate; reason: the payment service is off.

## Next
- Carson's answers: company phone at receipt time; Spanish money papers (papers of record or practice copies); the English text carrying a Spanish link; the unknown cancellation clock wording; who signs the Spanish fill words and date format.
- Credit memo balance-before clamp (NIT, open).
- Fill in CI results on PR 199.
