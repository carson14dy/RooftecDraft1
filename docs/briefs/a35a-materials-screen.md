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

## Readings for the screen (plan gate round 2, 2026-12-10)
- **The fold rule.** The design draws one order per job. The engine has an execution order plus change-order and reorder orders.
  - The Order card and Place order target the job's `execution_draft` order on its executed agreement.
  - Change-order orders show their lines in the pick list with their source tag, and get their own Place order on their line group.
  - Reorder lines attach to the line they reorder. They count as "reordered" in that line's figures, not as new rows.
  - The tiles count across all orders, and unknown-quantity lines are left out and said so.
  - The pickup-or-delivery control shows the execution order's effective mode. When orders differ, it reads "Differs by order", and each change-order group shows its own mode.
- **The schedule route** (`server/production.ts:213`, guard 029 as widened by 037:124). The General contractor holds `schedule.manage` through Production "do" in the access table. A14's tests cover it (`tests/integration/a14-roles.test.ts:409`).
  - **Confirm:** a new entry with the same dates, `status: confirmed`, `confirmationNote`, and `expectedHeadEntryId` set to the head.
  - **Move (P-76):** new dates, `rescheduleReason` and the head id. The "together" toggle moves the install entry too, with a shared `moveGroup`.
  - **The first day** (from Place order): `expectedHeadEntryId: null`, tentative.
  - The design gives P-76 to the Owner, or to the General contractor on his assigned job. The route has no assignment check; the page shows the control by the design's rule.
  - The missing server-side check is an open item for A36a, which owns Production.
- **Place order is two writes.** The purchase writes first, then the delivery day. If the day fails, the page shows "Purchase recorded. The delivery day was not saved: <reason>", with Move delivery offered to set it. A purchase is never rolled back by the page.
- **Files** (`102_job_document_filers.sql`). The General contractor files any kind except `supplier_file` on a job assigned to him.
  - The Confirm delivery file is a `delivery_photo`, sent as `confirmationDocumentId`. **Corrected 2026-12-10 (A35b engine):** only the Owner and an Admin file a `delivery_photo` (`server/job-documents.ts:175`, migration 102), so the General contractor has no file there and his Confirm goes without one; the file is optional.
  - The return photo is a `return_photo`, which A35b's Returns needs.
  - Receipts (`supplier_file`) stay with the Owner and Admin, an open item for A35b.
- **Parity test exclusions.** Keys whose design value comes from a sample fact the engine has no field for get "unknown" or are absent live. Each is listed in the test with its reason: Sales' substitution proposal, the receipt file, the Owner's override link (A33's), and mail grace.
- **Screen done, clause by clause** (recorded at the end in the task record):
  - pixels on the full seed as Owner at both sizes;
  - the first-use state;
  - the role views (Gabe, Eli, Jaran, Allen);
  - ten canvas checks;
  - no sample data in production;
  - no design logic left in `app/ui/legacy/` for this page;
  - no open-items line.

  A35a cannot meet "no design logic left", because the logic file stays for the sample build until A35b. That is recorded as not met.

## Tickets (screen)
| Ticket | Goal | Owned files | Check | Depends on |
|---|---|---|---|---|
| P1 read | Route, full-key read-only bag from `GET /projects/:id/materials` and the schedule reads, data hook, words, page. Then run the bundle check | `app/pages/project/materials/*`, `app/routes/project-materials.tsx`, one line each in `app/routes.ts` and `app/shell/links.ts`, `tests/unit/a35a-materials-bag.test.ts`, `tests/unit/a35a-materials-parity.test.ts` | `npm run typecheck && npx vitest run tests/unit/a35a-materials-*.test.ts && npm run build && npm run draft:check:prod` | none |
| P2 re-pin (only if P1's bundle check finds sample text live) | Holes in `Project-Materials.dc.html` by A28's rule, regenerated files, `SHA256SUMS`, the manifest's design field | the design file, `app/ui/generated/**` (regenerated), `tests/unit/repin-text-nodes.test.ts` | `npm run port:check && npm run port:verify-canvas && npx vitest run tests/unit/repin-text-nodes.test.ts` | P1 |
| P3 actions | Wire each A35a row of the handler table | `app/pages/project/materials/*` | P1's check, plus `npx playwright test tests/e2e/a35a-materials.spec.ts --trace off` | P1, PR 1 on its branch |
| P4 records | The open items :100-101, the words.txt comment, the change note, the task record, CURRENT_STATE, the plan block's A35a and A35b names | docs, `tests/e2e/canvas-gate/words.txt` | `npm test` | P3 |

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
