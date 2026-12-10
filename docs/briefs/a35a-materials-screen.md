# Brief: A35a, the Materials screen, part 1 (page, Order card, Pick list)

Project: Rooftec
Tier: L (money shown by role: prices, price paid, costs; one migration for the order's settings)
Skill stack: Feature build, screen port

## Goal
`/projects/:id/materials` renders inside A28's project frame in the office layout. It shows the generated `Project-Materials` page on real data from the A35 engine. The Owner and the General contractor can:
- place an order (P-71: supplier, pickup or delivery, date, reference, and each line's quantity and price paid);
- confirm or move a delivery;
- pick pickup or delivery;
- change the supplier;
- record line events from the Pick list.

## Why
- **The plan.** A35 (`docs/plan/rooftec-app-plan.md:1695`). The engine was merged in PR 101. "Screen done" is defined at plan :1124.
- **The size rule** (plan :1170, :1190). Project-Materials page logic is 53,316 bytes, over 40,960, so A35's screen is split by tab before it starts (coordinator reading, 2026-12-10):
  - **A35a (this brief):** the page frame and route, the finding line, the Order card (P-71, Confirm delivery, Move delivery P-76, pickup or delivery, the readiness line, the warnings), the fulfilment tiles, the supplier card, the timeline, and the **Pick list** tab with its line sheets (PG-LINE, PG-ACT, P-73 record delivery, the receipt photo) and its PDF and CSV.
  - **A35b (next):** the **Order and deliveries**, **Returns** and **Costs** tabs (P-74 supplier invoices, credits and payments, the cost entries, the Permit fee line, the margin line for the Owner only).
  - Until A35b, those three tabs render from the same bag in read-only form: values only, with their action keys inert and labelled "Coming with A35b" in the change note, not on the page. Or they show their first-use state. The builder picks whichever the parity test allows and records it.
- **The stack.** A35a sits on A28's branch (PR 112). It merges only after A28 is on main.

## Scope
- In (server, the order's settings):
  - **Migration `121_material_order_setting.sql`.** An append-only `material_order_setting` table holds the company, the order, `supplier_id`, `fulfilment` ('pickup', 'delivery' or 'undecided'), `delivery_on` (date, nullable) and who set it and when. The newest row wins. The guard admits the Owner or an Admin and the General contractor. RLS by company. The table goes into the export and the audit.
  - `material_order.supplier_id` and `fulfilment` stay as created. The effective values are the newest setting row, or else the order's own.
  - **The lien rule is unchanged.** `writesDeliveryDay` still reads the order's own fulfilment and the event's `receivedAs`. The screen's Confirm delivery sends `receivedAs: 'delivered_to_site'` when the effective mode is Delivery, and `'picked_up'` when it is Pickup. This is a reading; the change note gets a dated line.
  - `POST /material-orders/:id/settings` takes `supplierId?`, `fulfilment?`, `deliveryOn?`, an idempotency key and the expected current setting id (stale-safe). It is gated by `material.manage`, and it is not held by the order hold: choosing a supplier or a day buys nothing.
  - `POST /material-orders/:id/purchase` (Place order) also takes the same optional `supplierId`, `fulfilment` and `deliveryOn`, and writes one setting row in the same transaction.
  - `GET /projects/:id/materials` adds each order's effective `supplier`, `fulfilment` and `deliveryOn`.
- In (page): `app/pages/project/materials/`, on the A28 and A25a pattern. It holds a pure `bag.ts` covering every `v.*` key that `PageBody` and `PageAfter` read in `app/ui/generated/_pages/Project-Materials.tsx`, a `data.ts` client hook, `words.ts`, and `Materials.tsx`.
  - **The route.** `app/routes/project-materials.tsx`, plus the `projects/:id/materials` entry in `app/routes.ts`. `app/shell/links.ts` gets the Materials tab and drops the planned fallback.
  - **Role views, from the server's answers only:**
    - The Owner, an Admin and the General contractor act.
    - Sales and a Project manager read. They see prices only where the server sends them.
    - Crew has no page.
  - **Unknown values.** An unknown price or quantity reads "unknown" and is never 0. There are no summed amounts beyond what the server sends.
  - **The pick list note and its price source label** (open items `docs/plan/open-items.md:100-101`): the live page names the real source, the pricebook price with its date, or "unknown". The two open-items lines close. If the closing leaves `tests/e2e/canvas-gate/words.txt:110` unused for Materials, its comment is updated; the line itself stays while the Pricebook (A43b) still needs it.
  - **Waste (P-72).** The page reads whether order quantities are known from the server, since the order line's quantity is either known or unknown with a reason. If A30's engine (now on main) has a waste route, P-72 posts to it. If not, P-72 says where waste is entered and links to Measure. The builder checks which, and records it.
  - **Receipt photo and returns documents.** These go through `POST /projects/:id/job-documents` with kind `supplier_file` (A28's migration 101).
- In (pin): if the live page would render design sample text (job numbers, supplier names, figures, dates) from a literal in the generated page, re-pin `design/canvas/v1/Project-Materials.dc.html` with holes, following the A28 and A25a rule (`tests/unit/repin-text-nodes.test.ts`):
  - whole text nodes only;
  - the design logic returns the same strings;
  - the design renders identically;
  - `SHA256SUMS` and the manifest's design field are updated.

  Add the client-bundle sentinel for the page.
- Out: A35b's three tabs' actions, Crew, the Pricebook, deploys.

## Context pointers
- Generated page: `app/ui/generated/_pages/Project-Materials.tsx` (`Page` :10, `PageBody` :20, `PageAfter` :912; 195 keys, 34 handlers).
- Design logic, the meaning of every key: `app/ui/legacy/Project-Materials.logic.ts` (sections at :178, :192, :202, :211, :217, :220, :227, :235, :304, :312, :318, :338, :353).
- Patterns: `app/pages/project/overview/*`, `app/routes/project-overview.tsx`, `tests/unit/a28-overview-bag.test.ts`, `tests/unit/dashboard-parity.test.ts`, `tests/unit/pipeline-parity.test.ts`, `tests/unit/repin-text-nodes.test.ts`, `tests/e2e/a28-project.spec.ts`.
- Engine: `server/materials.ts` (GET :785, the purchase route :888, events :864, reorder :930, supplier costs :990, suppliers :1050-1084, cost entries :1118, the pick list :1228).
- Checks wiring: `tests/visual/cases-a7b.ts:21`, `tests/e2e/canvas-gate/pages.ts:52`, `tests/unit/visual-gate.test.ts:409`, `tests/unit/cases-a7b.test.ts:16`, `design/canvas/v1/SHA256SUMS:16`.

## Constraints
- Unknown is never zero. Only measured or entered values. No new dependencies. Migrations only in 120 to 129.
- The sample build stays on the design logic. The pixel gate and the canvas checks compare it.
- No design sample text in the production bundle (`npm run build && npm run draft:check:prod`).
- Words in both languages.
- No supplier price, cost or vendor output in git. The fixtures are synthetic.

## Acceptance checks
- [ ] `npm run typecheck`, `npm test`, `words:check`, `port:check`, `port:verify-canvas`, `secrets:check`, `constants:check`, `licenses:check`, and `npm run build && npm run draft:check:prod` all exit 0.
- [ ] Unit: the bag covers every key of PageBody, PageAfter and the frame. A parity test shows the bag, fed the design's facts, equals the design logic's output for the Order card, tiles, supplier card, timeline and Pick list. The role views (Owner, General contractor, Sales, Project manager) show prices only where they are given. No design sample name appears in the bag's output.
- [ ] `tests/integration/a35a-order-settings.test.ts`:
  - settings are written by the Owner and the General contractor, and refused for Sales, the Project manager and Crew (route and database);
  - settings are allowed while the hold is on, and a purchase is still refused then;
  - a stale setting returns 409;
  - Place order writes its setting in the same transaction;
  - the GET returns the effective values;
  - the lien day still follows `receivedAs`;
  - the export holds the table.
- [ ] End-to-end as the Owner: `/projects/:id/materials` on a seeded executed job shows the frame, the Order card and the Pick list on real data, and no design sample name, date or figure. As the General contractor, Place order with a typed price paid records the purchase. As Sales, no price shows.
- [ ] A15 sweep: the new routes are in it and pass. A16a passes.
- [ ] Pixel gate and canvas checks green in CI (the sample build). Full database and end-to-end suites green in CI on the same head, after A28 is on main.

## Open questions (answered with the recommended option, 2026-12-10)
- The split is by tab, as above.
- The order's settings are an append-only table, and the lien day is unchanged (the screen sends `receivedAs`).
- Choosing a supplier or a date is not held by the order hold.
