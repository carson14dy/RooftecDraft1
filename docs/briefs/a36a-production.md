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
2. **A36a re-pin** (P0): `design/canvas/v1/Project-Production.dc.html`, with PR 95's rules in full.
   - The date and time literals become whole-text-node holes. They are on the generated board at :60, :1147, :1235, :1318, :1391, :1585, :1589, :1593, :1680, :1684, :1688, :1860, :1864, :2122, :2186 and :2527.
   - The design logic returns the old strings, and only this pin's hash changes.
   - Same-Chromium before/after on every Production case. A hole audit for page-CSS `X span` and `X *` rules that reach a hole's wrapper.
   - This step may ride with PR 1 if it stays page-free.
3. **A36a-1 screen**, then **A36a-2 screen**: `app/pages/project/production/`, `app/routes/project-production.tsx`, one line each in `app/routes.ts` and `app/shell/links.ts` (`Project-Production` into REPLACED; today it maps to `/planned/production`, :67 and :121), and words in both languages.
   - They follow the A35 Materials and A34 Payments pattern (`app/pages/project/materials/`, `app/pages/project/payments/`: bag, data, words, ui, save, repin-keys).

## Handlers mapped to routes (from `app/ui/legacy/Project-Production.logic.ts`)
| Design action (card) | Who (design) | Route | Part |
|---|---|---|---|
| Sign readiness, PG-82 `pgSignSave` | Owner, PM, a person with the grant, GC on his assigned job | `POST /projects/:id/readiness-signoffs` (`server/readiness.ts:280`), with `expectedFactsSha256` | A36a-1 |
| Add, confirm, cancel and move a schedule entry, PG-78 `pgEntSave`, P-76 | Owner, GC | `POST /projects/:id/schedule-entries` (`server/production.ts:213`); a move needs `rescheduleReason` (:259) | A36a-1 |
| Work-day proposal, PG-WD | GC asks, Owner accepts on Payments | **missing**: this is the plan's "ask to move" (engine item 1) | engine, then A36a-1 |
| Publish work order, PG-80 `pgWoSave` | Owner, GC | `POST /projects/:id/work-orders` (`server/work-orders.ts:128`) | A36a-1 |
| Record a decision, PG-81 `pgDecSave`; GC accept, P-96 | Owner; GC on an assigned job | `POST /work-orders/:id/decisions` (:239). Whether the GC holds `workorder.decide` is checked in the engine | A36a-1 |
| Assign crew, PG-87; end assignment | Owner, GC | crew sits on `schedule_entry.crew_member_id` through schedule-entries; checked in the engine | A36a-1 |
| Record permit, PG-77 `pgPermitSave` | Owner; GC (not "No permit needed") | `POST /projects/:id/permits` (:330). "No permit needed" is Owner or Admin with a 1 to 500 character reason (:366-369) | A36a-2 |
| Look up at the City, "Use these" | Owner, Admin, GC | `POST /projects/:id/permit-lookup` and `/use` (`server/permit-lookup.ts:356`, :373) | A36a-2 |
| Check all open permits, "Use these", "Use all" | Owner, Admin, GC | `POST /permit-checks`, `/permit-checks/use-all` (:384, :443) | A36a-2 |
| Permit card and history | readers | `GET /projects/:id/permit` (:401); `GET /projects/:id/permit-history` (city.read, :468) | A36a-2 |
| Site review, P-79 | Owner, GC, Sales with the grant | `POST /projects/:id/site-reviews` (:418) | A36a-2 |
| Change orders, hidden condition | per design | A36b | out |

## Engine items (PR 1)
1. **"Ask to move": the General contractor's work-day proposal** (plan :1708, design logic :563-569).
   - The General contractor proposes a work day and a note on a job assigned to him. The proposal is stored and a notice goes to the Owner.
   - The Owner (or an Admin) accepts or declines it. Accepting writes the schedule entry through the existing route's rules: reason "crew", same `moveGroup` rules.
   - The design accepts on Payments. Here the accept route is server side with its test. The Payments control is listed for the Payments screen's owner.
2. **The schedule route's assignment check** (A35a open item, `docs/briefs/a35a-materials-screen.md`, "The schedule route"). `POST /projects/:id/schedule-entries` refuses the General contractor on a job not assigned to him, as the plan's Tests line and `job-scope.ts:177` hold for his other writes.
3. **Notices.** `work_order_published` (to the assigned General contractor) and `readiness_signed` (to the Owner and the job's Project manager) join the registry (`server/notifications.ts:79-213`). The design's `notice.workday.*` becomes the proposal's notice (item 1). Each notice carries no amount.
4. **The pre-start payment line** (plan :1709: "shows a word to anyone but the Owner"). Today `factsForRole` (`packages/domain/src/readiness.ts:247-252`) gives the amount to `owner_admin` or anyone with `paymentRead`. The amount goes to the Owner and Admins only, and everyone else reads the word. This is a money-by-role change and is proved in a test per role.
5. **Proof of the sign-off rules**, as tests where none exist:
   - the General contractor is refused on an unassigned job;
   - ending his assignment ends his right and keeps a sign-off he already gave (no test found);
   - an unknown line blocks sign-off (`signoffAllowed`, domain `readiness.ts:216-222`, tested at `packages/domain/test/readiness.test.ts:100,118`);
   - Applied blocks, Pulled clears, "No permit needed" needs the Owner or an Admin and a reason;
   - a status saved from the lookup moves the line the same way a typed one does;
   - FX11's 13 cases are unchanged (`fixtures/golden/fx11-readiness.json`).
6. **Crew assignment and its end.** Confirm the route and fields that assign and end a crew on the schedule (`schedule_entry.crew_member_id`), and whether the General contractor holds `workorder.decide`. Build the smallest addition if one is missing.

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
- 2026-12-12: the work-day proposal's accept lives in a server route with its test; the Payments screen's control is an open item for that screen's owner. Recommended because A34's screen is already merged.
- 2026-12-12: the pre-start amount goes to the Owner and Admins, as plan :1709 says "anyone but the Owner" and A15 treats an Admin as the Owner's seat.
- For Carson: none yet.
