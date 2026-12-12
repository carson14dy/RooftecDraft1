# Brief: A36a, the Production screen (schedule, permit, site review, work order, readiness)

Project: Rooftec
Tier: L (readiness sign-off by role, the General contractor's assigned-job rule, the pre-start payment amount by role, permit gates)
Skill stack: Feature build, screen port

## Goal
`/projects/:id/production` renders inside A28's project frame. It shows the generated `Project-Production` page on real data, except change orders and hidden conditions (A36b). On it:
- the Owner, an Admin and the General contractor on his assigned job set and move dates, assign the crew, publish work orders and record every permit status;
- the people the rule allows sign readiness;
- the Project manager and Sales read.

## Why
- **The plan.** A36a (`docs/plan/rooftec-app-plan.md:1706-1712`): FX11, the sign-off roles, the permit sheet (D103, D111) and the gate tests. "Screen done" is at plan :1124.
- **Dependencies.** A35, A10, A11, A15d, A33 and A34 are on main (A34 screen PR 153, 2026-12-12; coordinator: "A36a Production is unblocked"). A10 and A11's code is on main: migrations 028 to 031 and `server/production.ts`, `readiness.ts`, `work-orders.ts`, `crew-records.ts`.
- **The size rule** (plan :1163, :1190). `Project-Production` page logic is 82,631 bytes. A36a and A36b each take about half, which is 356 bytes over 40,960, so A36a is split again by card (coordinator reading, 2026-12-12):
  - **A36a-1:** the page frame and route, the readiness card and its sign sheet (PG-82), Schedule (PG-78, P-76), Work days, and Crew and work order (PG-80, PG-81, PG-87, P-96).
  - **A36a-2:** Permit (PG-77, the City lookup, "Check all open permits") and Site, weather and safety (P-79).
  - Until A36b, the Change orders and Hidden condition cards are not drawn. Their place is held by the design's own empty state, or hidden by place with no CSS rule.

## Pull requests (one bounded task each)
1. **A36a engine** (`claude/a36a-production`, from main): the server gaps below, with integration tests. Migrations from this lane's block, 104 to 109, only if needed.
2. **A36a re-pin** (P0, its own pull request): `design/canvas/v1/Project-Production.dc.html`, with PR 95's rules in full. The holes are listed under "Re-pin" below.
   - Only this pin's hash changes.
   - Same-Chromium before/after on every Production case.
   - A hole audit for page-CSS `X span` and `X *` rules that reach a hole's wrapper.
3. **A36a-1 screen**, then **A36a-2 screen**: `app/pages/project/production/`, `app/routes/project-production.tsx`, one line each in `app/routes.ts` and `app/shell/links.ts` (`Project-Production` into REPLACED; today it maps to `/planned/production`, :67 and :121), and words in both languages.
   - They follow the A35 Materials and A34 Payments pattern (`app/pages/project/materials/`, `app/pages/project/payments/`: bag, data, words, ui, save, repin-keys).

## Handlers mapped to routes (from `app/ui/legacy/Project-Production.logic.ts`)
| Design action (card) | Who (design) | Route | Part |
|---|---|---|---|
| Sign readiness, PG-82 `pgSignSave` | Owner, PM, a person with the grant, GC on his assigned job | `POST /projects/:id/readiness-signoffs` (`server/readiness.ts:280`), with `expectedFactsSha256` | A36a-1 |
| Add, confirm, cancel and move a schedule entry, PG-78 `pgEntSave`, P-76 | Owner, GC | `POST /projects/:id/schedule-entries` (`server/production.ts:213`); a move needs `rescheduleReason` (:259) | A36a-1 |
| Work-day proposal, PG-WD | GC proposes, Owner accepts | **missing** for the General contractor: the plan's "ask to move" (engine item 1); the accept is `server/payments.ts:458` | engine, then A36a-1 |
| Publish work order, PG-80 `pgWoSave` | Owner, GC | `POST /projects/:id/work-orders` (`server/work-orders.ts:128`) | A36a-1 |
| Record a decision, PG-81 `pgDecSave`; GC accept, P-96 | Owner; GC on an assigned job | `POST /work-orders/:id/decisions` (:239). Whether the GC holds `workorder.decide` is checked in the engine | A36a-1 |
| Assign crew, PG-87; end assignment | Owner, GC | crew sits on `schedule_entry.crew_member_id` through schedule-entries; checked in the engine | A36a-1 |
| Record permit, PG-77 `pgPermitSave` | Owner; GC (not "No permit needed") | `POST /projects/:id/permits` (:330). "No permit needed" is Owner or Admin with a 1 to 500 character reason (:366-369) | A36a-2 |
| Look up at the City, "Use these" | Owner, Admin, GC | `POST /projects/:id/permit-lookup` and `/use` (`server/permit-lookup.ts:356`, :373) | A36a-2 |
| Check all open permits, "Use these", "Use all" | Owner, Admin, GC | `POST /permit-checks`, `/permit-checks/use-all` (:384, :443) | A36a-2 |
| Permit card and history | readers | `GET /projects/:id/permit` (:401); `GET /projects/:id/permit-history` (city.read, :468) | A36a-2 |
| Site review, P-79 | Owner, GC, Sales with the grant | `POST /projects/:id/site-reviews` (:418) | A36a-2 |
| Change orders, hidden condition | per design | A36b | out |

## Engine items (PR 1), after the plan-gate reads (2026-12-12)
1. **"Ask to move": the General contractor's work-day proposal.** Dated reading, 2026-12-12. Plan :1708 names "a small route addition for 'ask to move'". The phrase appears nowhere in the design, the logic or the board. The design's only asking flow is PG-WD (`Project-Production.logic.ts:568`, `pgWdSave`): "Jaran proposed a work day for <job>: <day>. It counts once Carson accepts it" (board :889, :2539).
   - The work day is the Payments one (C11), a payment-trigger day, not a schedule date. Its route is `server/payments.ts:458-462`, which needs `agreement.manage` and `payment.read`, and the General contractor holds neither.
   - The route addition: the General contractor proposes a work day and a note on a job he may write (the count rule below). The Owner or an Admin accepts it, through the existing work-day route, or declines it.
   - Stored as a proposal row (migration 105, `work_day_proposal`) with its idempotency key. The proposal shows no amount.
   - The Payments screen's accept control is an open item for that screen's owner.
2. **The General contractor's writes follow the count rule as they stand.** Production is "Full" for him (`docs/plan/rooftec-app-plan.md:288`). His writes use `gcMayWriteJob` (`packages/domain/src/access.ts:238-240`): allowed while the company has fewer than two General contractors, or on a job assigned to him. Readiness sign-off alone is assigned-only (`server/job-scope.ts:177`).
   - No new refusal is built.
   - A test proves the schedule, permit, work order and site review writes follow the count rule (two General contractors, an unassigned job refused). If one does not, it is reported, not changed.
3. **Notices** (in-app bell only, `server/notifications.ts`; no email or text):
   - `workday_proposed`: to the Owner and Admin members, never the actor (A34a's rule, `docs/changes/2026-12-10-A34a.md`);
   - `work_order_published`: to the General contractor the work order is for;
   - `readiness_signed`: to the Owner and Admin members, never the actor.

   None carries an amount. Recipients are a dated reading, 2026-12-12, from the design's `notice.workday.*` and A34a's recipients. The design draws no work-order or readiness notice.
4. **The pre-start payment line: no change.** `factsForRole` shows the amount to `owner_admin` or `payment.read` (`server/readiness.ts:193`), and `payment.read` is Owner and Admin only (`server/authorize.ts:72`). That matches plan :1709, "a word to anyone but the Owner".
   - `docs/spec/permissions.md:50` and `schedule.read` (`authorize.ts:106`) give the deposit amount to the Project manager, and to Sales on their own jobs. That conflicts with the plan line and is an open item for Carson.
   - A test per role proves today's answer.
5. **Proof of the sign-off rules**, as tests where none exist:
   - the General contractor is refused on an unassigned job;
   - ending his assignment ends his right and keeps a sign-off he already gave (append-only rows, migration 029; no test found);
   - an unknown line blocks sign-off (`packages/domain/test/readiness.test.ts:100,118`);
   - Applied blocks, Pulled clears, "No permit needed" needs the Owner or an Admin and a reason (`server/production.ts:366-369`);
   - a status saved from the lookup moves the line the same way;
   - FX11's 13 cases are unchanged.
6. **Crew assignment and its end, and P-96.** Confirm the fields that assign and end a crew (`schedule_entry.crew_member_id` through schedule-entries), and whether the General contractor holds `workorder.decide` for accepting his own work order (docs/plan/rooftec-app-plan.md:288 says he may). Build the smallest addition only where a written rule needs it.

## Proof results (2026-12-12, `tests/integration/a36a-production.test.ts`, 17 tests)
- **The count rule holds** on schedule (add, move), permits, work orders and site reviews. With two General contractors he gets 403 `not_assigned` on an unassigned job; with one, he is allowed.
- **The sign-off rules hold.**
  - An unassigned General contractor is refused, even when he is the only one.
  - His sign-off stays after the assignment ends, and he cannot sign again.
  - Unknown gives 409 `not_ready`; Applied blocks, Pulled clears; "No permit needed" is Owner or Admin with a reason.
  - A status saved from the lookup clears the line like a typed one.
- **The pre-start amount** goes to the Owner, Admins, and any member with a stored Payments read. The Project manager, Sales with the grant and the General contractor read the word. Sales without the grant and Crew get 403 on the readiness read.
  - The stored grant is Carson's own choice when he gives it, so no change.
  - The A15 conflict stays an open item.
- **Crew** is set and ended on `schedule_entry.crew_member_id` through schedule-entries, with a `rescheduleReason`.
- **Another company's job:** 404 on all nine routes.
- **Does not hold: the General contractor and his own work order.** `docs/plan/rooftec-app-plan.md:288` gives him "accept or decline his own", but `workorder.decide` is Crew's and the Owner's only (`server/authorize.ts:82`, :210). The handler already decides for a member with a crew record on an assigned job.
  - Decision, 2026-12-12 (recommended, it follows the written rule): the General contractor gets `workorder.decide`, so he decides a work order addressed to his own crew record on a job assigned to him. Built in ticket E2.

## Engine tickets after the proof
- **E2:** the General contractor's `workorder.decide`, and the notices (item 3; the readiness recipients are listed for Carson).
- **E3, last and on its own:** the work-day proposal (item 1), with propose and withdraw by the General contractor, and accept or return by the Owner or an Admin. Migration 105.

## Carried into the A36a-1 screen brief
- **P-96 and "Record a decision for Jaran"** work only once the Owner links a crew record to the General contractor's login (`POST /crew-members`, then the link; migration 104 allows it). Until then the decision answers 404 for him, and the page says so instead of offering the control.

## Re-pin (P0, its own pull request, before A36a-1)
- **Date and time literals** (18 lines on the generated board):
  - :60 "As of 10:12 am";
  - :1147, :1235, :1318, :1391, :2122, :2186, :2399, :2508 "Carson DeYoung edited it at 10:09 am.";
  - the placeholders at :1585, :1589, :1593, :1680, :1684, :1688, :1860, :1864, :2527.
- **Text naming a person** (18 lines with "Jaran" or "Carson", among them :730, :755, :889, :1200, :1224, :1257, :1522, :2083, :2087, :2539). "Record a decision for Jaran" and "What Jaran answered" must read the real General contractor's name.
- `sampleSentinels` (`scripts/words-check.mjs`) is run over the board's literals to settle the full hole list.
- Each hole is a whole text node, and the design logic returns the old strings.
- Measure each screen part's bytes against 40,960 when the split is cut.

## Constraints
- **No real values.** Synthetic data only. Carson's own studio measurement numbers are the only real figures allowed in fixtures.
- **Values and amounts.** Unknown is never zero. Only measured or entered values reach a customer document. Amounts follow A15: the pre-start amount goes to the Owner and Admins only.
- **Pixel rules (PR 95):**
  - design CSS is frozen;
  - the hole audit;
  - a same-Chromium before/after before the first push;
  - the pixel gate, canvas checks and integration green on the same head;
  - a third pixel-gate failure means stop and report.
- **Isolation.** The page never imports `app/ui/legacy`, `fixtures/canvas` or `app/sample`.
- **Dependencies and migrations.** No new dependencies. Migrations 104 to 109 only, each referencing tables from before it.
- **Records.** For each PR: a change note `docs/changes/YYYY-MM-DD-a36a-<part>.md`, a task record `docs/tasks/A36a-<part>.md` and a CURRENT_STATE line. Full three review rounds (CURRENT_STATE: A36a is a full-three-rounds task).

## Acceptance checks
- [ ] **Engine:** `tests/integration/a36a-production.test.ts` covers items 1 to 6:
  - per role: Owner, Admin, Project manager, Sales, Sales with the grant, the General contractor assigned and not assigned, Crew;
  - another company's rows never appear;
  - idempotent writes.

  The t15-production, a10-permit-api, t15-crew-workorder and a14-roles suites still pass. FX11 is unchanged.
- [ ] **Re-pin:** `port:check`, `port:verify-canvas`, `repin-text-nodes`, a1a-pin, build plus client-bundle. Every Production case at 0 different pixels before and after.
- [ ] **A36a-1 and A36a-2:**
  - unit tests: values key coverage against the generated page, the role views, no design sample name;
  - end-to-end as the Owner: sign readiness once every line is known; move a date with a reason; publish a work order; record a permit as Applied (sign-off blocked) then Pulled (cleared);
  - end-to-end as the General contractor: on his job he moves a date and proposes a work day; on another job, no controls;
  - the pixel gate at 1440 and 390 on both seeds; the role views; loading, unavailable and offline; Español.
- [ ] `npm run typecheck`, `npm test`, `words:check`, `port:check`, `secrets:check`, `constants:check` and `licenses:check` exit 0. The full database suite passes locally before each push.

## Open questions (answered with the recommended option, dated; Carson items listed)
- 2026-12-12: "ask to move" is read as the General contractor's work-day proposal (engine item 1). It is the only asking flow in the design.
- 2026-12-12: the notice recipients in engine item 3.
- 2026-12-12: no new refusal for the General contractor's writes. The count rule stands (engine item 2).
- **For Carson:**
  - **The pre-start amount.** Plan :1709 and the code show it to the Owner and Admins only. `permissions.md:50` (A15) also shows the deposit amount to the Project manager, and to Sales on their own jobs. Which holds on Production?
  - **Readiness notice recipients.** Read as the Owner and Admin members, never the actor (2026-12-12). The plan names none.
  - **The ask-to-move reading.** If Carson meant a different flow (for example the Project manager asking the Owner to move a date), engine item 1 changes.
