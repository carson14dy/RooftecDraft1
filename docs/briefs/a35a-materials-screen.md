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
  - Until A35b, those three tabs show real values with their action controls absent (plan gate round 1).
- **The stack.** A35a sits on A28's branch (PR 112) and on the order-settings PR. It merges only after both are on main. Coordinator, 2026-12-10 (dated line): "start the A35 Materials screen NOW stacked on A28's branch ... merge ONLY after A28 is on main".

## Two pull requests (plan gate round 1, 2026-12-10)
1. **A35 order settings (engine)**: branch `claude/a35-order-settings` from main, its own PR and done gate. It does not depend on A28.
2. **A35a screen**: branch `claude/a35-materials-screen`, stacked on A28 (PR 112) and on PR 1. It holds `app/` and its tests only. It touches A28's files `app/routes.ts` and `app/shell/links.ts` by one line each. It merges after A28 and PR 1 are on main, and is rebuilt as main plus its own diff if A28 is squashed.

## Handlers and fields, mapped to routes (from app/ui/legacy/Project-Materials.logic.ts)
| Design action (card or tab) | Who (design) | Fields | Route | Part |
|---|---|---|---|---|
| Place order, PG-71 `pgPlaceGo`, `pg71Save` (Order card) | Owner, GC | supplier, pickup or delivery, day, store reference, each line's price paid | `POST /material-orders/:id/purchase`, with PR 1's `supplierId` and `fulfilment`. The day is a delivery `schedule_entry` (`POST /projects/:id/schedule-entries`, kind delivery, tentative). | A35a |
| Confirm delivery, PG-CONF `pgConfGo`, `pgConfSave` (Order card) | Owner, GC | who confirmed and how (required), optional file | `POST /projects/:id/schedule-entries`: a new delivery entry superseding the head, status `confirmed`, `confirmation_note`. This is a slot confirmation and writes no lien day. The file is dropped while `supplier_file` is Owner/Admin only. | A35a |
| Move delivery, P-76 `pgMoveGo` (Order card) | Owner; GC on his own job | new day, reason (weather, crew, materials, customer) | `POST /projects/:id/schedule-entries` (supersedes, `reschedule_reason`) | A35a |
| Pickup or delivery, `pgFuls` (Order card) | Owner, GC | mode | PR 1 `POST /material-orders/:id/settings`, only on an order created `undecided` | A35a |
| Supplier card: change or add a supplier, `pgSupSave`, `pgSupChangeGo`, `pgSupAddGo` | Owner, GC | supplier, or a new one | PR 1 settings; `POST /suppliers` | A35a |
| Record delivery, P-73 `pgRecGo` (Pick list) | Owner, GC | units per line, day | `POST /material-order-lines/:id/events`, kind `delivered`. `receivedAs` follows the effective mode: `delivered_to_site` for Delivery, `picked_up` for Pickup, nothing when undecided. | A35a |
| Line events, PG-LINE and PG-ACT `act()`, `pgActSave` (Pick list): wrong, short, cancel, substitution (Sales propose; Owner or GC accept or refuse), reorder | Owner, GC (Sales propose a substitution) | units, what, photo, note | events route (`delivered_wrong`, `shorted`, `cancelled_by_supplier`, `substitution_accepted` and `refused`), reorder route. Sales' substitution proposal has no engine kind: the control is absent and this is an open item. | A35a |
| Return (PG-ACT `return`, `pgRetGo`; Returns tab) | Owner, GC | units, photo (required) | events `returned` (needs `jobDocumentId`) | A35b |
| Waste, P-72 `pgWasteGo` | Measure's | waste | the page links to Measure, where `POST /projects/:id/inspection/waste` is | A35a (link only) |
| Pick list CSV and PDF `pgCsvGo` | readers | none | `GET` pick list routes | A35a |
| Receipt, PG-RCPT `pgRcptSave`, `pgRcFile` (Costs) | Owner, GC | subtotal, tax, total, rebate, file | cost entries and supplier costs | A35b |
| Supplier invoice, credit and payment, P-74 `pgInvGo`, `pgCrGo`, `pgPayGo`, `pgCostSave` (Costs) | Owner, GC | amount, invoice, day, file | supplier-costs route | A35b |
| Tabs, `pgTabKey`; sheet close, scrim, menu keys | everyone | none | client only | A35a |

## Scope
- **In, PR 1 (engine):**
  - **Migration `121_material_order_setting.sql`.** An append-only `material_order_setting` table holds the company, the order, `supplier_id` (nullable), `fulfilment` (nullable: 'pickup' or 'delivery') and who set it and when. The newest row wins for each field.
    - A `fulfilment` value is refused unless the order was created `undecided`. That keeps the lien rule, `writesDeliveryDay` and the 030 `material_event_day` trigger, exact.
    - The guard admits the Owner or an Admin and the General contractor. RLS by company. The table goes into the export and the audit.
    - It is not held by the order hold, because choosing buys nothing.
  - **`POST /material-orders/:id/settings`** takes `supplierId?`, `fulfilment?`, an idempotency key and the expected current setting id, which makes it stale-safe. It is gated by `material.manage`.
  - **The purchase route** takes the same optional fields and writes the setting row in its own transaction.
  - **The GET** returns each order's effective `supplier` and `fulfilment`.
  - **Tests:** `tests/integration/a35-order-settings.test.ts` covers roles in the route and the database, the hold, stale writes, a fulfilment refused on a created mode, the lien day unchanged, the export and the A15 sweep.
- **In, PR 2 (screen):**
  - `app/pages/project/materials/` holds `bag.ts` (every `v.*` key of PageBody, PageAfter and the frame), `data.ts`, `words.ts` and `Materials.tsx`.
  - The route is `app/routes/project-materials.tsx`, plus one line each in `app/routes.ts` and `app/shell/links.ts`.
  - **A35b's three tabs** show real values with their action controls absent (not inert, not a first-use state on a job that has data).
  - **Role views come from the server's answers.** An unknown price or quantity reads "unknown".
  - **The pick list note and source label** name the real source (pricebook price and date, or "unknown"). Open items :100-101 close.
  - **Re-pin** `Project-Materials.dc.html` if the live page would render design sample text, by A28's rule. `npm run port` regenerates without `design-ref/`; only `visual:remake` needs it, and it is not used here.
- **Out:**
  - A35b's actions;
  - Sales' substitution proposal (no engine kind);
  - the Confirm delivery file and receipt photos, while `supplier_file` is Owner/Admin only;
  - Crew;
  - deploys.

## Baseline on the stacked branch (`e35244a`, 2026-12-10)
- These pass: typecheck, `port:check`, `port:verify-canvas`, and the build with `draft:check:prod`.
- `npm test` passes 3,638 tests with 1 failure: `tests/unit/a1a-records.test.ts:567`, three `_Shell.dc.html` open-items lines written by A28. That failure is A28's, not this lane's; it is left to A28.
- The A28 end-to-end test needs the local database (since restarted).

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
- [ ] PR 1: `tests/integration/a35-order-settings.test.ts` as above, and its own CI green and its own done gate.
- [ ] End-to-end as the Owner: `/projects/:id/materials` on a seeded executed job shows the frame, the Order card and the Pick list on real data, and no design sample name, date or figure. As the General contractor, Place order with a typed price paid records the purchase. As Sales, no price shows.
- [ ] A15 sweep: the new routes are in it and pass. A16a passes.
- [ ] Pixel gate and canvas checks green in CI (the sample build). Full database and end-to-end suites green in CI on the same head, after A28 is on main.

## Open questions (answered with the recommended option, 2026-12-10)
- The split is by tab, as above.
- The order's settings are an append-only table, and the lien day is unchanged (the screen sends `receivedAs`).
- Choosing a supplier or a date is not held by the order hold.
