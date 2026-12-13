# Brief: A48b follow-up, the Reports board draws and writes the pilot records

Project: Rooftec
Tier: M (a screen change on a live page; writes through existing routes; no money) with the advisor's done gate, one review round and one fix round (CURRENT_STATE, screen tasks)
Skill stack (DYT Brain, Skill stacks): Screen build

## Goal
On `/reports`, the Speed and quality section's paperwork fix log, the baseline line and the three sheets (PG-FIX Log a paperwork fix, PG-BASE Enter baseline, PG-REV Record a review result) work from the routes merged in PR 174 (`server/pilot-records.ts`: `GET`/`POST /api/pilot/fixes`, `POST /api/pilot/fixes/withdraw`, `GET`/`POST /api/pilot/baseline`, `GET`/`POST /api/pilot/reviews`).

## Why
A48b (PR 161) and its W8 follow-up (PR 171) kept these parts off (`app/pages/reports/values.ts` `REPORTS_UNDRAWN`, the `[data-s="quality"] > .pg-sub2` children and the baseline line and sheets); PR 174 added the routes. The engine lane's queue (2026-12-12).

## Decisions (engine lane, 2026-12-12, recommended option, for Carson to overrule)
- **Who:** only the full board (`may.reports` full: the Owner and an Admin) reads and writes; a Reports Read keeps "Owner only" with no request; a refused or failed read or write is said, never drawn as empty or as saved.
- **Fix log:** the design's rows (`pgFixRows`: job, text, on, minutes, by) from `GET /api/pilot/fixes` (withdrawn lines left out, as the server answers). PG-FIX: what, job (the company's jobs with a signed document; the job list from an existing route), the job's signed documents (from `GET /api/projects/:id/documents`, filtered to the server's signed kinds `SIGNED_DOCUMENT_KINDS`), minutes; one idempotency key per attempt, kept across a retry; the server's 400 field shown on its field. Withdrawing a line: a control only if the design draws one; otherwise not built (open item).
- **Baseline:** the design's line (`pgBaseLine`) from the current baseline (or "not entered"); PG-BASE writes the five numbers.
- **Review results:** the figures the design draws from the current result per figure; PG-REV writes figure, result, day (not after today), who, note.
- **Words:** English and Español rows for every new line; typed text (`what`, `who`, `note`, names) is `data-sh-nw`; hide by place, never by label.
- **Still off:** coverage, draft against measured (no route), door counts (A42).
- **No re-pin** unless a guard forces one.

## Scope
- In: `app/pages/reports/values.ts`, `client.ts`, `ReportsPage.tsx`, words, `tests/unit/reports-values.test.ts`, `tests/unit/reports-parity.test.ts`, `tests/e2e/a48b-reports.spec.ts` (the Owner logs a fix against a seeded job's agreement and sees it in the log; enters a baseline and sees the line; records a review result and sees it; a Reports Read sees "Owner only" and the pilot routes answer 403). Records: task record `docs/tasks/A48b-pilot.md`, change note, CURRENT_STATE, open items.
- Out: coverage, draft against measured, door counts, a period control.

## Acceptance checks
- [ ] `npm run typecheck`, `npm test`, `words:check`, `port:check`, `secrets:check`.
- [ ] e2e `a48b-reports` and `t9-export` pass; CI green.

## Where the build left the decisions (engine lane, 2026-12-12, at the done gate; for Carson to overrule)
- The job picker lists the company's open jobs (`GET /api/projects`) and, once a job is chosen, its signed documents; a job with none says so in the documents field (the check comes after the choice, not before).
- Review results draw as a five-row "Review results" group, each row opening that figure's history; a row reads "Passed, checked by <who>, <day>" (the design's shorter "Passed · who · day" fails the words guard's loose-pattern rule).
- No withdraw control (the design draws none on a log row; the route stands) and no prompt on closing a sheet with unsaved entries.
- The Settings Words test (`tests/e2e/a50-settings.spec.ts`, the settings lane's file) now searches by a paperwork row's own wording: this PR's word rows crowded the paperwork row out of a bare "paper" search (22 → 30 matching rows ahead of it, past the 25-row list).
