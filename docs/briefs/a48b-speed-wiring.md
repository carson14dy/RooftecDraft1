# Brief: A48b follow-up, the Reports board draws the A48a part 3 speed and draft figures

Project: Rooftec
Tier: M (screen wiring onto tested engine routes; no role, money or schema change)
Skill stack: Feature build

## Goal
The Reports board's Speed and quality figures show the sections-to-PDF median against its pass mark, and the draft-against-measured count. Both come from the engine routes PR 197 added, so they stop reading "no source".

## Why
A48a part 3 (PR 197, `docs/changes/2026-12-13-A48a-part3.md`) added these to the engine:
- per-stage timers and `medians` on `GET /api/timers/by-job`;
- `GET /api/quality/draft-vs-measured`.

The board still types only `firstContact` and `arrivalToApproval` (`app/pages/reports/values.ts:41-42`), builds two figures (`:489-500`), and feeds `pgDraft: []` (`:587`). It also leaves the draft-against-measured part undrawn (`REPORTS_UNDRAWN`, `:192-196`).

## Scope
- In:
  - `app/pages/reports/values.ts`:
    - `TimersBody` gains the new row fields and `medians`.
    - The figures gain the design's `sections-pdf` row (`design/canvas/v1/Reports.dc.html:2770`; the logic key at `app/ui/legacy/Reports.logic.ts:92`). The value is the `medians.sectionsToApproval` minutes over `jobs` quotes. The pass mark is "5 min or less", and the row reads met or not met (exit table, `docs/spec/c-asphalt.md:209-217`). With no median recorded it reads unknown, never 0.
    - The figures gain the design's `draft-measured` row (`:2779`, logic `:103`). The value counts roofs that have both a draft and a measured area ("N of M logged"), and the row makes no accuracy claim.
    - `pgDraft` is filled from the draft-against-measured jobs, if the design draws that list. Draft-against-measured comes off `REPORTS_UNDRAWN`; coverage stays on it (it has no definition: Carson).
    - Each figure keeps the board's existing "opens its definition and evidence" pattern.
  - `app/pages/reports/client.ts`: `loadDraftMeasured` for `/api/quality/draft-vs-measured`. `app/pages/reports/ReportsPage.tsx`: load it beside the timers. A role without `measurement.read` gets a refusal, and the row then says its read is refused, as other blocks do.
  - Tests: `tests/unit/reports-values.test.ts`, `tests/unit/reports-parity.test.ts` (bag keys still match `Reports.logic.ts`), `tests/e2e/a48b-reports.spec.ts` (the Speed and quality section shows the sections-to-PDF row on seeded events).
- Out:
  - Coverage. On-roof minutes (no stamp).
  - Photo durability: the design has no row for it, and its exit-table pass mark is the wipe-before-backup test, not a timer. Open item.
  - Approved-to-sent, approved-to-signed and capture-to-durable as board rows: the design draws none. They stay route-only; open item.
  - Edits under `app/ui/generated/`. The design.

## Constraints
- Test-first. No new dependencies. Unknown stays unknown. No role branching on the page; refusals come from the server.

## Acceptance checks
- [ ] `npx vitest run tests/unit/reports-values.test.ts tests/unit/reports-parity.test.ts tests/unit/a48a-reports.test.ts` passes:
  - sections-pdf is met at ≤ 5 min, not met above, and unknown with no median;
  - draft-measured reads "N of M logged";
  - a refused draft read reads refused.
- [ ] The Reports spec in `tests/e2e/a48b-reports.spec.ts` passes.
- [ ] `npm run typecheck` and `npm test` pass; CI's pixel gate and canvas checks pass.

## Open questions (Carson)
- Should the board show approved-to-sent, approved-to-signed and capture-to-durable (the engine has them; the design does not)?
- Coverage: what it measures.
