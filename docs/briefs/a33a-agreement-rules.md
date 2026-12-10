# Brief: A33a, the agreement rules (engine only)

Project: Rooftec
Tier guess: L (clocks, roles, customer documents)

## Goal
The agreement engine answers, for any agreement: whether it is a practice copy and why (reason codes), which notices it needs, which paper language it may print in, the refund dates (provisional tenth business day; storm earlier target), whether the hold override may be offered, and it enforces the roles of A33 (General contractor read without amount, no actions; Sales may attach a signed copy on own jobs).

## Why
Plan A33 (docs/plan/rooftec-app-plan.md:1676-1684). Dated lines: docs/changes/2026-12-10-A33a.md (binding; read first).

## Scope
- In:
  1. Pure domain module (e.g. `packages/domain/src/agreement-gate.ts`): `practiceCopy(input)` → `{ practice: true, reasons: Code[] } | { practice: false }` over: license numbers (city, state excise), company legal name (`company-identity.ts`, A18b), total, extras, payment schedule, valid-until, warranty term, Spanish wording not approved by a lawyer (Spanish sale; read `DOCUMENT_WORDING_MANIFEST` `approvedOn`), and the standing practice-mode rule (always present until a constant/setting Carson sets; there is none, so it is always a reason). `noticesRequired({storm, insurance})`: door-to-door always; storm when storm or insurance is yes OR unknown. `paperLanguageFor(kind, salesLanguage)`: reuse `paperLanguage`/`availableLanguages`/`wordingFor` from `document-kinds.ts`; refuse with a code when no version exists.
  2. Clocks (`packages/domain/src/clocks.ts`, reuse `refundDueDay` and the business-day/holiday code; no new date maths elsewhere): refund line `{ day: Maybe<IsoDay>, provisional: true }`; storm job adds `{ stormTarget: Maybe<IsoDay> }` = canceled day + 10 calendar days per SDCL 37-24-51, shown only when earlier. A mailed cancellation input with `postmark: "unreadable"` counts as on time. `holdState`'s override: offered only after BOTH windows end (door-to-door and, on a storm job, the 72-hour storm window); add tests; CLK-7 values untouched; golden `fixtures/golden/s31-holiday-clocks.json` and FX15 unchanged (`packages/domain/test/clocks.test.ts:73`, `tests/integration/t13-clocks-sql.test.ts`).
  3. Server (`server/agreements.ts`): expose the gate result, required notices, paper language and refund/clock detail days on the agreement read; the cancellation route (`:1372`) accepts the unreadable-postmark case; the agreement read for the General contractor omits the contract amount (use the existing amounts rule / jobScopeFor) and every agreement write refuses him; `POST /agreements/:id/returns` (`:949`) allows a Sales member on a job he sold (`project.sold_by`) for an approved agreement; reading returns stays `agreement.manage`. Read the job's sales language (`project.sales_language`, migration 058).
  4. Words: every reason code's words in `public/words/en.json` and `es.json` (follow how existing server reason codes reach the screen, e.g. notifications or words keys; `npm run words:check`).
  5. Tests: unit tests for the pure module and clocks (each dated line has a test); integration `tests/integration/a33a-agreement-rules.test.ts` for the server parts (General contractor read has no amount key and every write 403; Sales uploads a return on his job and is refused on another's; a Spanish sale's gate shows the lawyer-approval reason; unreadable postmark honored; override not offered while the storm window is open). Existing t13 tests stay green.
- Out: printing from templates, migrations, notice PDFs (A33b); any screen (A33c, A33d); CLK-7; golden fixtures; constants.

## Constraints
- No new dependencies. One migration, 110 (see the change note). Unknown stays unknown. No PostGIS locally: integration tests run in CI; follow `tests/integration/t13-agreement-api.test.ts` and `agreement-helpers.ts` patterns.
- Report cap 15 lines.

## Acceptance checks
- `npm run typecheck`; `npm test`; `npm run words:check`; `npm run secrets:check`; `npm run access:check` if the access table changes; CI `npm run test:integration`.
