# Task record: sample 2d, practice in-person signature for a sample job

| Field | Value |
|---|---|
| Task | A sample job can be signed in person as a practice signature labelled SAMPLE (open item 15 of Sample 2). |
| Approved | Carson, 2026-12-16: "Yes, practice only (Recommended)". |
| Tier | L (legal, execution, a migration). |
| Goal | The sample Missoula job is handed over, signed, executed and paid by hand; nothing leaves the app and nothing counts as real. |
| Files | `db/migrations/313_sample_practice_signature.sql`; `server/{commission,dashboard-cards,paperwork-dates,reports}.ts`, `server/tools/calendar.ts`; `tests/integration/sample-practice-sign.test.ts`; docs `docs/spec/data-model.md`, `docs/plan/open-items.md`, `docs/changes/2026-12-16-sample2-practice-sign.md`. |
| Effort | One builder. |
| Checks | `npm run typecheck`, `npm test`, the new test, the agreement, delivery, legal and sample integration tests, `npm run secrets:check`. Results in the pull request. |
| Defects found | Six readers added a sample job's executed agreement or clocks to company-wide numbers (red before the fix): timers by job, draft against measured, home productivity, home pipeline, the Paperwork card and the Calendar chips; and a sample deposit made a commission line. |
| Wall clock, provider wait, user wait | Not measured. |
| Cost | Not measured. No paid service used. |
