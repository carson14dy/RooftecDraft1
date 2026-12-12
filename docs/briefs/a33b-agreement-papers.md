# Brief: A33b1, the cancellation notices printed from the templates, with the wording record

Project: Rooftec. Tier: L (cancellation notices, the FTC and South Dakota clocks, a migration).

A33b is split in three (see docs/changes/2026-12-12-A33b.md): **A33b1** (this brief), the notices and the wording record; **A33b2**, the contract from the template; **A33b3**, the Spanish papers. Spanish sales stay refused until A33b3.

## Goal
The stored cancellation notice prints from the drafted notice templates (A32b, English) through `renderTemplate`: both forms the job needs (`noticesRequired`, A33a), the door-to-door/home-solicitation notice and the storm notice, each as a copy pair ("copy 1 of 2 (keep)", "copy 2 of 2 (to cancel, sign and send)") per signer. Every stored agreement paper records the wording versions it was printed with (migration 113). The contract and execution record keep today's line renderer, with a null wording record.

## Why
Plan A33 (grep "**A33 · " in docs/plan/rooftec-app-plan.md, ~1677-1690: clock notices). Binding dated lines: docs/changes/2026-12-10-A33a.md line 7 (A33b's scope: the wording version recorded on the stored agreement, both notice forms, a copy pair per signer, the pinned notice strings moved with a dated line) and line 12 (Spanish); docs/changes/2026-12-10-A32b.md (templates, grammar, "pending counsel"); docs/changes/2026-12-12-A33b.md.

## Scope
- In:
  1. A mapping script: `templateReferences` over `door_to_door_notice` and `storm_notice` (and, for A33b2/A33b3's later use, `agreement` and `execution_record`), in English and Spanish. The table goes in docs/tasks/A33b.md. Each reference is classed (a) in the typed agreement document under another shape, (b) in the database but not carried (e.g. the company signer fields in `server/settings.ts`), or (c) no source anywhere. This ticket wires (a) and (b) for the two notices. A required value that is missing prints "not set". A block that does not apply follows A32b's grammar (read the A32b note for how).
  2. The notice's dates: the notice is stored at build, but the clocks are written at execution (`deadline_clock`). Print the cancel-by and storm-window dates the way today's notice and the template already handle that (blank to be filled, or "set at signing"). Never compute a date in the paper.
  3. Migration `113`: the wording record per stored `agreement_document`: a list of {kind, docId, language, version, fingerprint}, written at insert, append-only like the row, with RLS and audit as the table already has. Old rows: null, never backfilled. A new `schema` value for the template-printed notice; `textPdf` still writes the bytes, so the `renderer` check stays.
  4. Every page keeps its practice mark while the notice wording's `approvedOn` is empty ("pending counsel").
  5. Tests: the copy pairs per signer (one signer, two signers), both forms vs one form (`noticesRequired`), the wording record written and immutable, the fingerprint matching `DOCUMENT_WORDING_MANIFEST`, old rows null; `tests/unit/agreement-pdf.test.ts`'s pinned notice strings moved (dated line); no value the old notice printed is lost (a parity check on one fixture); FX15, `s31-holiday-clocks`, `t13*`, `a33a*`, `a38a*` stay green; export and restore include the new column (`server/export.ts`).
- Out: the contract and execution record from templates (A33b2); Spanish papers (A33b3, refusals unchanged); the receipt (A34b); counsel's statutory wording; constants; any screen.

## Constraints
No new dependencies. Synthetic data only. Migration 113 (free on main and on every open branch, 2026-12-12). Local database: PostgreSQL 16 + PostGIS 3.4 at `postgres://rooftec:rooftec-dev@127.0.0.1:5432/rooftec`. Run heavy checks one at a time. Report cap 15 lines.

## Acceptance checks
`npm run typecheck`; `npm test`; `npm run templates:check` (if present); `npm run secrets:check`; integration (`TEST_DATABASE_URL=postgres://rooftec:rooftec-dev@127.0.0.1:5432/rooftec npx vitest run --config vitest.integration.config.ts …`): the new A33b test, `t13*`, `a33a*`, `a38a*`, `t9-export-restore`, `s31*`; `npm run build`.
