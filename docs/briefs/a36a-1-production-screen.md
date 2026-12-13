# Brief: A36a-1, the Production screen, part 1

Project: Rooftec
Tier: L (readiness sign-off by role, the General contractor's count rule, the pre-start amount by role)
Skill stack: Feature build, screen port

## Goal
`/projects/:id/production` renders inside A28's project frame. It shows the generated `Project-Production` page, part 1, on real data:
- the page frame and route;
- the readiness card and its sign sheet (PG-82);
- Schedule (PG-78, Move P-76);
- Work days (PG-WD, the General contractor's proposal);
- Crew and work order (PG-80, PG-81, PG-87, P-96).

The permit and site cards are A36a-2. Change orders and the hidden condition are A36b. Until then those cards are not drawn: the design's own empty state, or hidden by place with no CSS rule.

## Why
- **The plan.** A36a (`docs/plan/rooftec-app-plan.md:1706-1712`). The parent brief is `docs/briefs/a36a-production.md`: its handlers table, engine results and "Carried into the A36a-1 screen brief".
- **On main:** the engine (PR 188: the General contractor's `workorder.decide`, the work-day proposal, notices) and the re-pin (PR 190: the board's times, sample names and job number as holes).
- **The size rule.** The Production logic is 84,904 bytes (`app/ui/legacy/Project-Production.logic.ts`), so A36a is cut by card. A36a-1's cards are measured when the page is cut, and must stay under 40,960 bytes.

## Read gaps (from the map, 2026-12-13)
| Card | Read today | Gap |
|---|---|---|
| Readiness and sign sheet | `GET /projects/:id/readiness` (`server/readiness.ts:254`): facts by role, `allowed`, `factsSha256`, `schedule.install` and `.delivery`, `signoffs`, `changedSinceSignoff` | none |
| Schedule | only the current install and delivery entries inside the readiness read | **no list of a job's schedule entries** (history, moves and their reasons) |
| Work days | `GET /projects/:id/work-day-proposals` (`server/work-day-proposals.ts:134`) | none |
| Crew | `GET /crew-members` (`crew.rate`; a rate view for non-managers); `GET /projects/:id/crew` (`server/photos.ts:161`, `crew.assign`) | confirm what `/projects/:id/crew` returns |
| Work order | only the current version inside the readiness read; `GET /crew/jobs/:id/work-order` is the crew's view | **no list of a job's work-order versions** with their decisions |

## Pull requests
0. **A36a-1 reads** (server, first): `GET /projects/:id/schedule-entries` and `GET /projects/:id/work-orders`, each as a list of the job's versions with their reasons and decisions.
   - Readers follow the job's read rule: Owner, Admins, the Project manager, Sales, and the General contractor under his scope. Crew get their own route.
   - The pre-start amount never appears, and no amount at all.
   - A proof ticket names the tests for each role first, as in A36a and A37.
1. **A36a-1 screen:**
   - `app/pages/project/production/` (bag, data, save, ui, words, repin-keys, as in Payments and Materials);
   - `app/routes/project-production.tsx`;
   - `app/routes.ts` (`projects/:id/production`);
   - `app/shell/links.ts`: `Project-Production` into REPLACED, the job-tab line, and the file map at :67;
   - words in both languages.

## Rules the screen shows (A36a engine, proved)
- **Sign-off:** offered only to the Owner, an Admin, the Project manager, a person with the grant, or the General contractor on a job assigned to him. An unknown line blocks it, with the server's reason.
- **The pre-start payment line:** the amount for the Owner, Admins and members with a stored Payments read; the word for everyone else.
- **The General contractor:**
  - he moves dates (with a reason), assigns the crew and publishes work orders on a job the count rule lets him write;
  - he proposes and withdraws a work day, which the Owner or an Admin accepts or returns;
  - P-96 and "Record a decision for Jaran" work once the Owner links a crew record to him. Until then the page says so instead of offering the control.
- **Notices** (work order published, readiness signed, work day proposed) are the bell's. The page needs nothing for them.

## Constraints
- **Pixel rules (PR 95):**
  - design CSS is frozen;
  - the hole audit;
  - a same-Chromium before/after before the first push;
  - the pixel gate, canvas checks and integration green on one head;
  - a third pixel-gate failure means stop and report.
- **Isolation.** The page never imports `app/ui/legacy`, `fixtures/canvas` or `app/sample`.
- **Data rules.** Synthetic data only. Unknown is never zero. No money summed across jobs.
- **No new dependencies.** Any migration comes from this lane's block, 107 to 109 (106 is A37's).
- **Review.** Full three rounds (roles).
- **Records.** For each pull request: a change note, a task record (`docs/tasks/A36a-1-reads.md`, `docs/tasks/A36a-1-screen.md`) and a CURRENT_STATE line.

## Acceptance checks
- [ ] **Reads:** integration tests per role (Owner, Admin, Project manager, Sales, the General contractor assigned and not with two of them, Crew), another company 404, no amount.
- [ ] **Screen, unit:** values key coverage for part 1's cards against the generated page; the role views; no design sample name.
- [ ] **End-to-end as the Owner:**
  - sign readiness once every line is known;
  - move a date with a reason;
  - publish a work order;
  - accept a proposed work day.
- [ ] **End-to-end as the General contractor:** on his job he moves a date, publishes a work order and proposes a work day; on another job (two General contractors) he gets no controls.
- [ ] Pixel gate at 1440 and 390 on both seeds, the role views, loading, unavailable and offline states, and Español.
- [ ] `npm run typecheck`, `npm test`, `words:check`, `port:check`, `secrets:check`, `constants:check` and `licenses:check` exit 0. The full database suite and end-to-end on a fresh database pass locally, in the primary checkout, before each push.

## Order and open items (2026-12-13)
- **Order:** the coordinator asked for A37's screen, then A36b. A36b needs `app/pages/project/production/`, which this task creates, so A36a-1 and A36a-2 come before A36b. A37's screen goes first while its PRs (194, 195) merge.
- **Carried from A36a, for Carson:**
  - the pre-start amount (plan :1709 against A15);
  - the ask-to-move reading;
  - the readiness notice's recipients.

## Plan gate for the reads PR (2026-12-13)
- **Gate key:** both reads use `permit.read`, the Production area's read action (`server/authorize.ts:155`). Its holders by default are the Owner, Admins, Sales, the Project manager and the General contractor (Production "do" or "read", `packages/domain/src/access.generated.ts`); Crew hold none. A person's Production cell decides, so the page can gate on it like A37's reads. No new action, no migration.
- **Scope:** reads follow the readiness read: the General contractor's count rule binds writes only. (The work-day-proposals read differs: it refuses an unassigned General contractor in a company with two or more, so the screen's Work days card shows "not read" for him.) Sales read another seller's job's schedule and work orders, as they read the job (A15, "without amounts"). Neither body carries an amount.
- **Body:** built from `entryView` and `versionView`, not from `loadReadiness`, which carries the deposit.
