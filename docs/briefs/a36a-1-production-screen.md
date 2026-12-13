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
- **Gate key:** both reads use `permit.read`, the Production area's read action (`server/authorize.ts:155`). Its holders by default are the Owner, Admins, Sales, the Project manager and the General contractor (Production "do" or "read", `packages/domain/src/access.generated.ts`); Crew hold none. The page gates on the action (`permit.read`), which the Production cell or the Permit record cell grants (see the screen plan gate below). No new action, no migration.
- **Scope:** reads follow the readiness read: the General contractor's count rule binds writes only. (The work-day-proposals read differs: it refuses an unassigned General contractor in a company with two or more, so the screen's Work days card shows "not read" for him.) Sales read another seller's job's schedule and work orders, as they read the job (A15, "without amounts"). Neither body carries an amount.
- **Body:** built from `entryView` and `versionView`, not from `loadReadiness`, which carries the deposit.

## Plan gate for the screen PR (2026-12-13)

Recon (generated board `app/ui/generated/_pages/Project-Production.tsx`, 70,723 bytes):
- **Cards and their lines:** readiness and sign sheet 25-290 (PG-82 at 1056); hidden condition 291 (`pgHcElse`); change orders 313; crew 630 (`pgRail`); work order 680; schedule 763; work days 834 (`pgWdOn`); permit 894 (`pgPermitCard`); site 992.
- **Part 1's sheets:** PG82, PG80, PG81, PG87, PG78, PGWD. PG77 and PGCA belong to A36a-2; PG83, PGPR, PG85, PG86 and PGHC to A36b.
- **`pgFull`** is the design's sample-job flag (`app/ui/legacy/Project-Production.logic.ts:293`), not a role flag. It gates the schedule, the work order, the change orders and the site card together.
  - The live page sets it true and draws the change-order and site cards in their own empty state.
  - Their buttons are notices ("not on this page yet").
  - Any flag whose literal would claim something false stays off. Example: "No changes to this job have been applied" stays off unless the page knows there are none.
  - `pgHcElse` and `pgPermitCard` are false, which hides those cards by their own gates.
  - No re-pin, no generated-file edit, no CSS.
- **The size rule** (plan :1161-1163) measures the design's page logic per task. Production's 82,631 bytes over A36a and A36b is why A36a is split into A36a-1 and A36a-2. Nothing further is measured in code.

Correction to the reads plan gate above: `permit.read` is granted by the Production cell **or** the Permit record cell. The page's read gate checks the action, not one cell.

Tickets, run in turn (they share `bag.ts`):
1. **The read-only page.**
   - **Files and structure:** `app/pages/project/production/` (bag, data, ui, words, repin-keys, Production.tsx), `app/routes/project-production.tsx` and `app/routes.ts`.
   - **Links:** `app/shell/links.ts`, with `Project-Production` into REPLACED and its test, `OLD_JOB_TAB` and the file map. `ProjectFrame.tsx:116` leads to `/projects/:id/production`. The `a28-overview-bag` and port-isolation tests are updated.
   - **Shared helpers:** `mayDoAction` and `gcMayWrite` move from `closeout/data.ts` into a shared module.
   - **Reads:** readiness, schedule entries, work orders, work-day proposals and the crew assignment. `GET /crew-members` is read only with `crew.rate`.
   - **Card contents:**
     - the pre-start line exactly as the readiness read returns it for the role, never computed;
     - the work-day card reads "not read" on a 403 (an unassigned General contractor in a two-GC company);
     - a work-order head counts as stale when its `contractVersionId` differs from the readiness read's current one;
     - `reasonHidden` gets words in both languages.
   - **Tests:** role views for the Owner, Admin, Project manager, Sales, the General contractor (assigned, and unassigned with two), plus loading, unavailable and offline.
2. **The sheets and saves.** Sign readiness (PG82): `expectedFactsSha256`, and a 409 `facts_moved` reloads with the server's sentence. Move and schedule (PG78): `expectedHeadEntryId`. Publish a work order (PG80): `expectedHeadWorkOrderId`. Record a decision (PG81). Assign crew (PG87): no idempotency key, so a busy guard. Propose, withdraw, accept and return a work day (PGWD).
   - Every control is gated on its server fact. `readiness.sign` follows the readiness read's `allowed`. Writes follow the role plus `gcMayWrite` and fail closed.
   - Every write has a busy guard and an offline guard.
3. **End-to-end** (`tests/e2e/a36a-1-production.spec.ts`), run locally with `BETTER_AUTH_URL=http://127.0.0.1:3100`.
   - **As the Owner:** sign readiness, move a date with a reason, publish a work order, accept a work day.
   - **As the General contractor:** on his job, move a date, publish a work order and propose a work day.
   - **Two-GC company:** an unassigned General contractor on another job gets no controls.
   - **The Project manager and Sales:** read only.
