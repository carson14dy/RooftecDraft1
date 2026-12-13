# Brief: A33c1, the storm and insurance answers at prepare

Project: Rooftec
Tier guess: L (schema, agreement papers, cancellation notices)
Skill stack (DYT Brain, Skill stacks): Feature build

## Goal
The Owner (or an Admin) answers "Is this work to repair storm damage?" and "Is insurance paying for any of this work?" (yes, no or unknown) when preparing an agreement, and the stored agreement keeps both answers. The notices the job needs, the stored contract and notice papers, the practice-copy rules and the refund lines read the stored answers instead of the hard-coded `null`.

## Why
Plan A33 (grep "**A33 · " in docs/plan/rooftec-app-plan.md): "an unknown storm or insurance answer is treated as yes, so the storm notice prints". The design's Prepare sheet (PG-50, `app/ui/generated/_pages/Project-Agreement.tsx:1826-1855`, fieldset `pg-f-storm`) asks both questions. A33b left them as `null` with "A33c" notes (`server/agreements.ts:344,386,643,667`; `packages/domain/src/agreement-contract.ts:20,198-200`; `tests/unit/a33b-notice.test.ts:141-143`). This is the server half of A33c; the screen (A33c2) sends the answers. Invariant 2: the answers are facts of the prepared agreement, set once at prepare; a change is a void and a new prepare, never an update.

## Scope
- In:
  1. Migration `db/migrations/115_agreement_storm_insurance.sql` (documents block 110-119; 115 is free on main as of 2026-12-13, re-check before commit): two nullable columns on `agreement` (`013_agreements.sql:241`), `storm_answer` and `insurance_answer`, each `text` checked to `'yes'|'no'`, null meaning unknown (or a three-value check if that fits the table's style better: say which). Set only at insert; if the table has an update guard or audit trigger, extend it so these two columns cannot change after insert. RLS and audit as the table already has.
  2. `POST /api/quote-versions/:id/agreements/preview` and `/agreements` (`server/agreements.ts:1001,1017`) accept optional `stormAnswer` and `insuranceAnswer` (`"yes"|"no"|"unknown"`; anything else is a 400 with a reason); absent means unknown. They are stored and used for `noticesRequired({ storm, insurance })` everywhere `null` is passed today (`server/agreements.ts:344,386,667`), and passed into the contract and notice papers (`agreement-contract.ts` `storm_answer`, `insurance_answer`; `insurance_funded` only if the template's meaning is "insurance is paying": read `docs/reference/legal/drafts/` and the template first; if it means something else, leave it `false` and list it as an open item).
  3. `GET /api/projects/:id/agreement` (`server/agreements.ts:904`) returns both stored answers on the agreement (`"yes"|"no"|"unknown"`), so the screen can show them.
  4. Domain (`packages/domain`): a pure parser for the answer (yes/no/unknown to `boolean|null`), and the contract input taking the answers instead of fixed `unknown`. Unknown stays unknown: it prints "unknown" in the job's paper language and counts as yes for the storm notice.
  5. Comments and the A33b "A33c" notes updated to say where the answers now come from.
  6. Tests: unit tests for the parser and the contract/notice inputs (yes, no, unknown, each combination: storm notice needed unless both are "no"); integration tests (`tests/integration/`, the agreements suite) that prepare with each combination and read back the stored answers, the stored papers' kinds (both notices unless both "no"), and a 400 on a bad value; the columns cannot be updated after insert.
- Out: any screen (A33c2); deriving the insurance answer from a job's funding (the design does; no funding column exists; an open item for Carson); CLK-7; golden fixtures; constants; the storm refund target constant (stays "not set").

## Context pointers
- `server/agreements.ts` (prepare 1001-1093, rules 636-680, read 904-1000, papers 320-390)
- `packages/domain/src/agreement-gate.ts:86-98` (`noticesRequired`), `agreement-contract.ts`, `agreement-notice.ts`, `agreement-words.ts:17`
- `db/migrations/013_agreements.sql:241`, `110_agreement_rules.sql`, `113_agreement_wording_record.sql` (style for an append-only column)
- Pattern: A33a (`docs/briefs/a33a-agreement-rules.md`, `docs/tasks/A33a.md`) for rules plus migration plus integration tests.

## Constraints
- With no answer given, the stored contract and notice papers are byte-identical to today: every existing test, and the pinned strings in `a33b-notice.test.ts`, `a33b3-spanish-papers.test.ts` and `agreement-pdf.test.ts`, pass unchanged. No golden fixture value moves.
- No new dependencies. Synthetic data only. Every rate and clock from constants.md; nothing invented.
- Report cap 15 lines.

## Acceptance checks
- [ ] `npm run typecheck` exits 0
- [ ] `npm test` exits 0 (unchanged pins pass)
- [ ] `npm run test:integration` agreements suite exits 0 with a PostgreSQL+PostGIS `TEST_DATABASE_URL` (or CI's database job green)
- [ ] `npm run secrets:check`, `npm run constants:check` exit 0
- [ ] Prepare with storm "no" and insurance "no" stores only the door-to-door notice; any other combination, or none, stores both
- [ ] The read returns both answers; an update to either column after insert fails

## Open questions
- Insurance answer from the job's funding (design behaviour): no column; left unknown, listed for Carson.
