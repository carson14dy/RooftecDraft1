---
publish: false
type: session
project: Rooftec
date: 2026-12-13
tier: L
status: in review (PR 199 open)
---
# 2026-12-13 A34b payment papers from the templates

**Who:** coordinator (tier L). Agents: builder, fixer, reviewer, checker, scribe. Advisor gates: plan (passed 2026-12-13), strike (passed 2026-12-13, after the second failed review), done (pending).
**What:** The invoice, receipt and credit memo papers print from their templates in English and Spanish. Each stored paper records its wording version and printed text (migration 171). No screen.
**When:** 2026-12-13, branch `claude/a34b-payment-papers`, PR 199. Commits: `63a65771`, `c16aaa7d`, `43b45b83` (plus the brief `adcef5d0`). Recent commits: (unchecked at write time).
**Where:** repo RooftecDraft1. Files: `packages/domain/src/payment-paper.ts`, `db/migrations/171_payment_paper_wording.sql`, `server/payment-documents.ts`, `server/payment-pdf.ts`, `server/export.ts`, `docs/spec/data-model.md`, the A34b tests. Records: `docs/tasks/A34b.md`, `docs/changes/2026-12-13-A34b.md`.
**Why:** Plan A34 (payments) needs the money papers from the templates before the payments screen can show them. Goal: the money papers carry their wording version, and no paper loses a value.
**How:** `npm run typecheck` exit 0; `npm test` 5,650 passed (earlier build); database subsets 107 passed; t14-* 237 passed, 1 failed locally (environment: grants list shows the local owner role; CI to confirm); secrets, constants, licences, templates checks and build pass. Final run on commit `b6d1c56c` (PostgreSQL 16, local): a34b + columns + t14-documents-api + t9-export-restore, 58 passed; typecheck clean. Review defects: review 1 (JSON-key regex not mirrored by the server pre-check) → fix 1 (`73063e34`, superseded) → review 2 (cross-field split) → strike gate → fix 2 (`b6d1c56c`: the CHECK keeps 018's two rules only; the server re-renders tripping fields as "not set" / "no definido" and never throws) → review 3, pass. CI on PR 199: green on 65ad79e9 (2026-12-13): Checks (Node 26), Integration on PostgreSQL 18 + PostGIS (3 shards, t14-work-day included), End-to-end and its sample build smoke, Pixel gate (2 shards), Canvas checks (4 shards); OpenTofu and the stack skipped (not in scope). Verify again: `npm run typecheck && npm test`, then `npm run test:integration` on a fresh database.

## Decisions for Carson's yes
- Placeholders with no source print "not set" (English) or "no definido" (Spanish), never a figure. Proposed by the builder; reason: invariant 6. (Carson to confirm.)
- Pay-link sentences stay withheld until A38b. Proposed by the plan gate; reason: the payment service is off.

## Next
- Carson's answers: company phone at receipt time; Spanish money papers (papers of record or practice copies); the English text carrying a Spanish link; the unknown cancellation clock wording; who signs the Spanish fill words and date format.
- Typed value matches the backstop (Carson): a typed "simulated" or a constant-ID-shaped string such as "LAB-12" prints "not set" on a paper of record in its place.
- Credit memo balance-before clamp (NIT, open).
- Fill in CI results on PR 199.
