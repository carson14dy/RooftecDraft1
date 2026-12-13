# Brief: A48a part 3, the W1 speed-measure routes and draft against measured

Project: Rooftec
Tier guess: M (engine routes over existing tables; no schema, money, auth or role change)
Skill stack: Feature build

## Goal
Every W1 stage the spec names that the app already stamps has a tested engine route, so A48a's "every report number comes from a tested route" holds for them. The pilot report can then show sections-to-approved-PDF, approved-to-sent, approved-to-signed and photo capture-to-durable per job, the medians the exit table needs, and draft against measured per roof.

## Why
`docs/plan/open-items.md:479`: coverage, draft against measured and the other W1 speed measures (sections entered, PDF approved, sent, signed, photo capture to durable) have no engine route. Spec: `docs/spec/c-asphalt.md:196-217` (timers, per-stage minutes, "draft vs measured logged for every pilot roof, with no accuracy claim", exit table: sections-to-PDF median 5 minutes or less).

## Scope
- In:
  - `GET /api/timers/by-job` (`server/reports.ts:236`) gains fields, additively (the board reads `firstContact` and `arrivalToApproval`; those stay byte-for-byte as they are):
    - `sectionsToApproval`: wall clock from "sections entered" to the first approved original estimate version (`estimate_version.approved_at`, `amends_id is null`). "Sections entered" = the latest `roof_section.created_at` among the project's roof sections created at or before that approval (the moment the last section went in before the PDF). No section, or no approval: not recorded.
    - `approvalToSent`: first approval to the first `delivery.sent_at` of that approved version (the quote's own send, `delivery.version_id`).
    - `approvalToSigned`: first approval to the first `agreement.executed_at` on the project.
    - `captureToDurable`: over the project's photos with both `photo.captured_at` and `photo.durable_at` and durable not before captured: `{ photos, medianMinutes }`, plus `pending` (photos with no `durable_at`) and `clockSkewed` (durable before captured, the phone's clock: counted, never used as negative or zero). No usable photo: median not recorded.
    - `medians`: a top-level object beside `rows` with the median, across jobs whose timer is recorded, of `arrivalToApproval`, `sectionsToApproval`, `approvalToSent`, `approvalToSigned` (minutes, plus `jobs` = how many jobs fed it; none recorded: not recorded, never 0). The firstContact median in business minutes too.
  - Median and per-photo math as pure functions in `packages/domain` (no I/O), with unit tests; follow the shape of the existing timer helpers (`wallClockTimer`, `businessTimer`).
  - `GET /api/quality/draft-vs-measured`, gated like the other measurement reads (`measurement.read`), the company's non-deleted projects: per job and per roof, draft roof area (sum of `section_draft_value` kind `roof_area`, and pitch where it is one value) against measured roof area (sum of `measurement` roof_area on those sections), each with its label; difference in square feet and percent only when both are known; unknown stays unknown (invariant 6). No accuracy claim wording. If studio import totals (`studio_import_line`, `studio_model_total`, migrations 140-142) are the better draft/measured source for a roof, report them as a second source line rather than mixing them.
  - Header comment in `server/reports.ts` (lines 40-47) names the new fields and route.
- Out:
  - "Coverage" (no definition in the spec: open item for Carson).
  - "On-roof minutes" (no column stamps leaving the roof: open item).
  - The Reports board screen (`app/pages/reports/`): no change in this PR; wiring the new fields is a follow-up.
  - No migration (every stamp already exists). If one turns out to be needed, stop and report.

## Context pointers
- Pattern: `server/reports.ts:236-257`, `tests/integration/a48a-timers.test.ts` (seeds with `paymentApiWorld`, `newProject`, `buildRoof`, direct SQL backdating under `session_replication_role = replica`).
- Tables: `roof_section` (004), `estimate_version.approved_at` (009:186), `delivery.sent_at` (014:62-93), `agreement.executed_at` (013:276), `photo.captured_at` / `durable_at` (005:54,64), `section_draft_value` (007:180), `measurement` (007:83).
- Rules: `docs/spec/invariants.md` (unknown is not zero; draft values stay internal: this route is internal, not a customer document), `docs/spec/permissions.md`.

## Constraints
- Test-first: write failing tests, then the code.
- No new dependencies. Response field names in camelCase like the existing route. A reversed or missing end reads "not recorded", the existing convention.
- RLS and company scope: every subquery filters `company_id = $1`.

## Acceptance checks
- [ ] `TEST_DATABASE_URL=… npx vitest run tests/integration/a48a-timers.test.ts tests/integration/a48a-draft-measured.test.ts` passes: each new field recorded, not recorded on a missing end, not recorded on a reversed end, medians over recorded jobs only, other company's jobs absent, roles without the permission refused on the new route.
- [ ] `npx vitest run` on the new domain test passes; `npm test` passes.
- [ ] `npm run typecheck` exits 0.
- [ ] The existing `firstContact` and `arrivalToApproval` values are unchanged (the existing test still passes untouched).

## Open questions
- Coverage: what it measures (Carson).
- On-roof minutes: needs a stamp (Carson, A42 or a crew task).
- "Sections entered" read as the last section created before the first approval (coordinator's reading; Carson can change it).
