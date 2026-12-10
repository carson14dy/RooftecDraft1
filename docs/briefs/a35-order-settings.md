# Brief: A35 order settings (supplier and pick-up or delivery)

Project: Rooftec
Tier guess: L (money-adjacent: the order's supplier, its purchase lock and the lien delivery day)
Skill stack (DYT Brain, Skill stacks): Feature build

## Goal
The Materials order's supplier and its pick-up or delivery choice get an engine, so the screen's Place order, Supplier card and Pickup/Delivery control have something to call. A choice is a new row; the order row is never changed.

## Why
Today an order's supplier and fulfilment are fixed when the order is made, and the execution draft is always made `undecided` with no supplier. The screen needs to choose them, and the choice must keep the lien delivery day exact (030's `material_event_day`).

## Scope
- In:
  - Migration `db/migrations/121_material_order_setting.sql`: append-only `material_order_setting`, `material_order_effective()`, a guard, row-level security, audit, the General contractor's job-scope trigger.
  - `server/materials.ts`: `POST /material-orders/:id/settings`; optional `supplierId` and `fulfilment` on `POST /material-orders/:id/purchase`; the effective values and `settingId` on `GET /projects/:id/materials`; the delivered-event default; the reorder copy.
  - `server/export.ts`, `tests/integration/t9-export-restore.test.ts`, `docs/spec/data-model.md`.
  - `tests/integration/a35-order-settings.test.ts`.
- Out: the screen (A28), clearing a supplier, widening `material_day`'s guard.

## Constraints
- No new dependency. Migration 121 only (the lane's block is 120 to 129). Fixtures synthetic.
- Unknown is never zero: an order with no choice reads supplier `null` and fulfilment `undecided`.
- Who writes: an active Owner/Admin or General contractor (030's guards as widened by 037). Sales, the Project manager and Crew are refused in the route (403) and in the database.

## Acceptance checks
- [x] `npm run typecheck`
- [x] `npm test`
- [x] `npm run secrets:check && npm run licenses:check && npm run constants:check && npm run words:check`
- [x] `npx vitest run --config vitest.integration.config.ts tests/integration/a35-order-settings.test.ts tests/integration/a35-materials.test.ts tests/integration/a15-sweeps.test.ts tests/integration/t9-export-restore.test.ts tests/integration/t15-materials-api.test.ts tests/integration/a11-purchase-lien-costs.test.ts tests/integration/a14-roles.test.ts`

## Rules the migration holds
- Newest row wins per field. `seq` (1, 2, 3 per order) is written by the guard under the order's lock, because `now()` is the transaction's start and two transactions can commit out of start order.
- The fulfilment is chosen only on an order created `undecided`; on an order made as `pickup` or `delivery` any fulfilment is refused (`fulfilment_decided`). (Migration 121 also refused a different fulfilment after a delivery, `fulfilment_locked`, and a supplier change after a purchase or invoice, `supplier_locked`; migration 122 replaced those with `order_complete`.)
- The supplier and the fulfilment change until the order is complete (`order_complete`; migration 122 replaced 121's first-delivery, first-purchase and first-invoice locks, see the dated reading below).
- Both are refused when `purchase_stage(...)` is `closed` (a cancelled agreement, `order_closed`). The order hold (`hold`) does not stop a choice: choosing buys nothing.
- A value equal to the one the order has now is no change and is not refused by the lock, so a second Place order repeats the supplier it already has.

## Readers of `material_order.supplier_id` and `fulfilment`: decisions (2026-12-10)
- **`server/materials.ts` reorder route:** changed. It copies the effective supplier and fulfilment, not the creation values. A reorder made from a delivery-chosen draft is made `delivery`, so its own delivery day is exact; from an undecided draft with nothing chosen it stays `undecided`.
- **`recordEvent` (delivered events):** changed (the reading below).
- **`GET /projects/:id/materials`:** `supplierId` and `fulfilment` stay as the order was made. Added: `effectiveSupplierId` and `effectiveFulfilment` (everyone who reads the order), `settingId` (the head, null when none), and `effectiveSupplier` (the supplier's record, only with `purchase.read`, as `suppliers` and `GET /suppliers` already are).
- **Pick list (PDF and CSV, `server/pick-list.ts`):** unchanged, because it prints quantities only and no supplier or fulfilment. Crew-safe by construction; printing a supplier would show a supplier to a role that sees none today (a15-sweeps exempts it as "quantities only").
- **`server/change-orders.ts:391` (`impactOf`):** unchanged, because it reads `line_fulfilment()` (units ordered, delivered and outstanding per line), not the order's supplier or fulfilment column.
- **030 readers (`line_fulfilment`, `order_outstanding_units`, `order_pending_substitution`, `reorder` guard, lines 332 to 379, 438):** unchanged, because they count units from events and lines; none reads the supplier or the order's fulfilment.
- **030 `material_event_day` (:612):** unchanged. It reads the order's own `fulfilment` and the event's `received_as`. An `undecided` order writes a day only when `received_as = 'delivered_to_site'`, so the route resolves the choice into `received_as` and the trigger stays exact. `writesDeliveryDay` and `requireMaterialDay` get the resolved value.
- **`server/readiness.ts:92`:** unchanged, because it reads outstanding units and pending substitutions, not the supplier.
- **`server/export.ts`:** the new table is exported; the order's own columns are exported as made.

## Dated readings (2026-12-10)
- **Place order on a bought order (done gate of PR 124, 2026-12-10).** Under 121 a later Place order with a different supplier or mode was refused by the supplier lock; 122 removed that lock, so it is now written (or refused by the guard once the order is complete), never dropped. The replay skip keys on THIS request's own first event (its derived key), not on the order having purchases. Place order accepts an optional `expectedSettingId` (null when none): given, a moved head is 409 `stale_revision` and nothing is bought (one transaction); absent, the choice is written (the screen will send it). `GET /projects/:id/materials` returns `complete` per order from `material_order_complete()`, so the page never works the rule out again.
- **Locks follow the design (migration 122, done-gate round).** The screen's controls end at "complete" (`Project-Materials.logic.ts` :194 `pgFulDo = (owner||gc) && !m.complete`, :308 `pgSupChange = (owner||gc) && !!so && !m.complete`), so supplier and fulfilment change until the order is complete, not at the first delivery, purchase or invoice. Complete (`material_order_complete`): the order has lines, every line's quantity is known, and no line has units still to arrive (ordered less delivered and accepted substitutions, shorted and cancelled; a return never reopens an order, as the design's `open` at logic :51 and :74) or shorted or cancelled units nobody reordered (030 `line_fulfilment`); an unknown quantity means not complete, and so does an order with no lines (conservative, 2026-12-10). Refusal: `order_complete`. Kept: fulfilment only on orders created `undecided`, a cancelled agreement refused, the hold not applied, the roles. The lien day stays exact because each delivery event stores its own `received_as` when it is recorded; a later change never rewrites an event.
- **Delivered default (revised, coordinator done gate).** When the client sends no `receivedAs` on a `delivered` event, the order was created `undecided`, AND the actor may write a material day (`agreement.manage`, Owner/Admin: the right `server/lien.ts`'s manual-day route uses), `receivedAs` takes the effective fulfilment: `delivery` gives `delivered_to_site`, `pickup` gives `picked_up`, no choice gives null. For the General contractor `receivedAs` stays null, so his delivery saves exactly as on main (no stated receipt, no day). Reason: A14 recorded (docs/tasks/A14.md:92, 2026-11-30, recommended answer, Carson to confirm) that the General contractor is refused material days, so `material_day_guard` is not widened. It is resolved after the replay check, so the request hash holds only what the client sent. An explicit `receivedAs` always wins; the General contractor sending `delivered_to_site` is 403 from `material_day_guard`, unchanged from main.
- **Three modes.** `fulfilment` may be `pickup`, `delivery` or `undecided`, only on an order created `undecided` and until the order is complete (122; 121 shipped the first-delivery lock).
- **Equal value is no change.** On Place order a supplier or fulfilment equal to the order's effective value writes no row (a second Place order for other lines may repeat it). A request whose body differs from the first on the same key is `key_reused`, checked against the hash of the fields the request named.
- **Nothing clears a value.** A row cannot say "no supplier" or "back to undecided". Not built.
- **Inactive supplier.** A setting that names an inactive supplier is 409 `supplier_inactive`; an unknown one is 400.
- **Open item for Carson:** may the General contractor's delivery to site write the lien delivery day? Recommendation: yes, only the day the event trigger writes for an event he recorded; a direct `material_day` insert stays Owner/Admin.
