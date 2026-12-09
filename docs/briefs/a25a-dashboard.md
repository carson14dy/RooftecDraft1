# Brief: A25a, Dashboard: pipeline strip, projects, opportunity leads

Project: Rooftec
Tier guess: L (money on a card: per-job amounts and the revenue-totals switch; a new page at `/`)
Skill stack (DYT Brain, Skill stacks): Feature build, screen port

## Goal
The office layout's home page `/` is the Dashboard (`Artboard-brj7`), and its three cards run on real data: the pipeline strip (job counts per stage group from the 12-step track), Projects (the six jobs the person worked on last), and Opportunity leads (open inquiries and how many are in Leads). Carson's direction (2026-12-09): Rooftec is single-user for now, so build the Owner's view; other roles get only what the shared role checks already give.

## Why
The Dashboard is the first screen Carson sees each day; A27a (Pipeline) and the engine lane's A28 build on the same data.

## Scope
- In:
  - `server/dashboard-cards.ts` (routes NOT under `/dashboard`, see Constraints): `GET /api/home/pipeline` (counts per stage group, from `deriveStep` through `stepsOf`, open jobs only, Lost & Dead as its own count), `GET /api/home/projects` (up to six jobs the person touched last, newest first: id, job number, address, customer name, step; the per-job money figure the design shows, read through A15's own-job and amounts rules, never summed), `GET /api/home/leads` (open opportunity count from A19's inquiries, and the count of jobs in the Leads step). Guards: `project.read`, and `lead.create` for the leads card; a route that adds a figure up across jobs is wrapped in `totals()` (`server/visibility.ts`).
  - The page: `/` in the office layout renders the Dashboard frame with these three cards on real data (the design's empty, loading and unavailable states), replacing `app/routes/home.tsx`'s redirect for office roles; the other cards (schedule, productivity, approvals, paperwork dates, Team Hub) show their first-use state until A25b and A26.
  - The sample build keeps the design's own values through the same card code, so the dashboard pixel cases compare real code with the pinned design.
- Out: schedule and productivity (A25b), Approvals and Paperwork dates (A26), role-specific variants beyond the shared checks, any summed money (needs the switch).

## Context pointers
- Plan: `docs/plan/rooftec-app-plan.md` A25a (~line 1584); A16a's totals rule.
- Design: `design/canvas/v1/Artboard-brj7.dc.html` pipeline strip 1286-1300, Projects 1407-1433, Opportunity leads 1436-1440; logic `app/ui/legacy/Artboard-brj7.logic.ts` (moneyOf ~195, recent projects 205-207, leads 315); generated `app/ui/generated/Artboard-brj7.tsx:1260`.
- Data: `packages/domain/src/steps.ts` (STEPS, STEP_GROUPS, deriveStep), `server/steps.ts` (stepsOf), `server/projects.ts` (withStep, list), `server/inquiries.ts` (A19), `server/job-scope.ts` (stripAmounts, jobFacts), `server/visibility.ts` (totals).
- Routing: `app/routes.ts` (`/` is `routes/home.tsx` under old screens), `app/routes/_office.tsx`; A13/A20 shell wiring as the pattern for feeding generated screens real data.
- Pixel cases: `tests/visual/capture.ts:131-133, 236, 282-305`.

## Constraints
- A16a's sweep (`tests/integration/a16a-visibility.test.ts:145-147`) treats every `/dashboard` route as a totals route and expects 403 while the switch is off: keep these card routes off the `/dashboard` path unless a route really sums money (then wrap it in `totals()`).
- Unknown is never zero: a job with no figure shows "unknown". Only measured or entered values; no draft figures.
- No new dependencies. No migration expected (if one is needed, 064 to 069).
- Words in both languages. Change note in `docs/changes/`; record `docs/tasks/A25a.md`.
- A24 (pull request 88) is changing the shell and the port tool; after it lands, merge main and run `npm run port`.

## Acceptance checks
- [ ] `npm run typecheck`, `npm test`, `words:check`, `port:check`, `secrets:check`, `constants:check`, `licenses:check` exit 0
- [ ] `tests/integration/a25a-dashboard.test.ts`: pipeline counts equal `deriveStep` over the seeded jobs (per group and Lost & Dead); Projects lists the last six jobs touched, newest first, with each figure as the job's own page shows it and "unknown" when unknown; the leads card counts equal A19's open inquiries and the Leads-step jobs; another company never counts; A16a's sweep and A15's sweep still pass
- [ ] Signed in as the Owner, `/` shows the Dashboard with the three cards on real data, and the other cards in their first-use state (end-to-end)
- [ ] The full local database suite and end-to-end suite pass before the push; the dashboard pixel cases run in CI

## Open questions
- None blocking; readings dated in the record (e.g. what "worked on last" means: the newest of the person's own writes on a job).

## Plan for the page half (plan gate, 2026-12-09)
A24 left the office layout with no pages, so this is the first production page drawn from a generated screen. The Dashboard gets its values from a hand-written page bag. It does not touch `tools/port`, because a port-tool pull request is about to regenerate 23 boards, and it does not touch the sample render path.

1. **Server nits** (`server/dashboard-cards.ts`):
   - cap the audit read by job, not by row;
   - count the Leads step without loading every job's steps where avoidable;
   - keep the readings (retired jobs count in Follow Up and Lost & Dead; "worked on" means the newest of the person's own writes; the per-job `amountsWithheld` shape) as code comments and in the record.
2. **Page bag** (`app/pages/dashboard/bag.ts`): a pure module with unit tests.
   - It sets every `v.*` that `Page` and `PageAfter` in `app/ui/generated/Artboard-brj7.tsx` read, taking the names from the generated file.
   - The pipeline strip, Projects and Opportunity leads come from `/api/home/*` data, with the design's empty, loading and unavailable states.
   - Every other card shows the design's own first-use state. It shows no zeros and no NaN, and the revenue card stays off while the totals switch is off.
   - It never imports `app/ui/legacy/*` or `fixtures/canvas/*`.
   - A key-coverage unit test checks it. A card with no designed first-use state is listed as an open item, not invented.
3. **Route and data hook.**
   - Move `/` under the office layout, after checking how the sample route table shares `/`.
   - The data is fetched on the client (the `useNotices` pattern), so the loading and unavailable states can be reached. A 403 on leads shows as the card's denied state.
   - Keep `smoke.spec.ts`, `landing.ts` and its tests right for the other roles.
4. **Parity unit test** (a dated reading, narrower than the Scope bullet). Fed the design registry's values, the card builder equals the legacy logic's bag for the three cards' keys. The sample render stays on the design logic, because the pixel cases' role, loading and week variants depend on it.
5. **End-to-end test as the Owner.** It checks that the three cards show the seeded data and that no design sample name or figure appears.

Sequencing: merge main again (and run `npm run port`) only after A20c and the port-tool pull request have both landed.
