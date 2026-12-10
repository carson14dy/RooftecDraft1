# Brief: A35 · Project: materials (engine only)

Project: Rooftec
Tier guess: L (money: purchases, prices paid, costs, the order hold)
Skill stack: Feature build

## Goal
The General contractor (Jaran) runs the job's purchasing in the back end: he records each purchase with its quantity and the price he paid, then deliveries, shorts, wrong items, substitutions, returns, reorders, supplier invoices, credits and payments. He also reads the job's Costs: each cost by state, and the permit fee line. The screen (`app/pages/project/materials/`) waits for A28 and is out of scope here.

## Why
Plan A35 (docs/plan/rooftec-app-plan.md, the A35 block and its 15th, 16th and 27th rounds; permissions.md dated line 2 and line 9). Most of the engine exists from A11, T15 and A14: `server/materials.ts`, migration 030 and its A14 widening in 037. This task fills the gaps.

## Scope
- In:
  1. **Price paid.** On a `purchase` event, an entered price paid per unit (`paidUnitPrice` in dollars, or `paidPriceUnknownReason`), stored on `material_event` (migration 120). Leave both out and the price paid reads "not entered" (unknown, never zero). The pricebook price on the line and every quote stay as they are. The view shows the price paid next to the line's pricebook price, with a flag when the two differ. A pure helper in `packages/domain/src/materials.ts` gives the paid total (units × price paid), which stays unknown when the price paid is unknown.
  2. **The Costs tab for the General contractor.** `GET /projects/:id/materials` returns `costViews` (each cost by state, never added across states) and `jobCosts` (direct, recorded, and a "Permit fee" line) to anyone holding `cost.read` or `purchase.read`. The permit fee line reads "not entered" until a person types it. It is shown only with `permit.fee`; anyone else gets "withheld", as today. The contract amount, profit, realized margin, commission and the hold override never reach the General contractor.
  3. **Delivery notices.** A stored notice kind `material_delivery`, labelled "Deliveries and delivery check-ins" (the GC's own notice list in app/shell/popups/live.ts), with `receive: ["material.manage"]`. It is written in the event's transaction on delivered, delivered_wrong, shorted, cancelled_by_supplier, substitution_accepted, substitution_refused and returned. It goes to every member who may receive it, except the person who recorded the event. The payload holds the job number, the event kind, the line label and the units; it never holds an amount.
  4. **Tests**, listed under acceptance checks.
- Out: the screen, the words files and Spanish lines (the notice text uses the support_message fallback pattern), pricebook writes, any quote or agreement change, deploys.

## Acceptance checks
- [ ] `npx vitest run packages/domain/test/materials.test.ts packages/domain/test/costs.test.ts`: FX08 unchanged and passing; the new paid-total unit tests pass (unknown never zero).
- [ ] `npm run typecheck` and `npm test` exit 0.
- [ ] `npm run test:integration -- tests/integration/a35-materials.test.ts` passes. It covers:
  - (a) with the hold on, a `purchase` is refused with 409 order_hold through the route, for Jaran and for the Owner. The database refuses a direct `insert into material_event (kind 'purchase')` as Jaran and as the Owner (RT409 order_hold).
  - (b) once the hold is released, Jaran records a purchase with quantity and price paid on each line, then deliveries, a short, a wrong item, an accepted and a refused substitution, a return, a reorder, a supplier invoice, a credit and a payment. All return 201.
  - (c) a purchase with no price paid reads unknown "not entered" with no cents and is never 0. The line's pricebook unit price is unchanged after a different price paid. The quote is unchanged.
  - (d) `costViews.byState` holds a separate total per state, and no field adds states together.
  - (e) Jaran's GET body has no `profit`, `contract`, realized margin, commission or override key at any depth. The Owner gets profit.
  - (f) the permit fee line is "not entered" until typed, then shows the typed amount. It is withheld for a Project manager who holds the internal-cost grant.
  - (g) costs hold no commission line, and `jobCosts.direct` is the same before and after a commission line exists.
  - (h) the permit fee never appears in the quote JSON or the agreement document for the job.
  - (i) a delivery notice is written for the Owner when Jaran records a delivery, and none is written for Jaran himself or for Crew.
  - (j) the price paid never reaches anyone without `purchase.read` (Sales and a Project manager without the grant, and Crew). It is absent from the event view in GET, POST and a replay, and absent from the pick-list PDF and CSV.
  - (k) a purchase-event idempotency key used before this change still replays (200): the new fields enter `request_sha256` only when they are present.
  - (l) the hold-release route with an override refuses Jaran (403).
  - (m) the database refuses a reorder and a change-order order while the hold is on, for Jaran as for the Owner.
  - (n) the customer documents that exist (quote, agreement, change order, payment documents, closeout) never hold the permit fee.
- [ ] `npm run test:integration` (whole suite) passes; `npm run secrets:check`, `npm run licenses:check` and `npm run constants:check` pass.

## Readings (2026-12-10, coordinator)
- **"Place order" is P-71** (app/ui/legacy/Project-Materials.logic.ts:178 and :353). It is an order-level purchase: one sheet takes each line's quantity and its price paid per unit. The price is filled from the pricebook and open to typing, and an empty field stays unknown. "Record the purchase" writes one `purchase` event per line. The engine adds `POST /material-orders/:id/purchase` for it. Each line also keeps its own `purchase` event route.
- **Costs gate.** Costs open with `cost.read` or `purchase.read`, which is the access table's "cost" area: "Supplier prices, labor rates and purchase costs". A Project manager or Sales member who has a stored Cost Read therefore sees the job's costs too. That is intended: the Owner chose to show that area. The permit fee stays behind `permit.fee`. `tests/integration/a14-roles.test.ts:199` ("jobCosts undefined for Jaran") is re-pointed on purpose: he now gets jobCosts, with no contract and no profit.
- **The order's supplier and fulfilment** are fixed when the order is created, and `material_order` has no update path. Choosing the supplier and the mode inside "Place order" is left for the screen part of A35 (open item).
- **Deferred to the screen part:** the `tests/e2e/canvas-gate/words.txt:110` item that says "fixed by A35".
- **The mission skill's "wait for a go" after the plan gate** does not apply in this lane, because no person answers here. The lane prompt says to proceed.

## Tickets
1. **Engine** (builder). Owns:
   - `db/migrations/120_material_price_paid.sql`
   - `packages/domain/src/materials.ts` and its test
   - `server/materials.ts`
   - `server/notifications.ts`
   - `server/export.ts`, at the material_event line
   - `docs/spec/data-model.md`, at the material_event lines

   Check: `npm run typecheck && npx vitest run packages/domain/test/materials.test.ts packages/domain/test/costs.test.ts`.
2. **Database tests** (the same builder, after ticket 1). Owns:
   - `tests/integration/a35-materials.test.ts` (new)
   - the re-point at `tests/integration/a14-roles.test.ts:199`
   - the column lists in t9-export-restore, only if they enumerate columns

   Check: `npx vitest run --config vitest.integration.config.ts tests/integration/a35-materials.test.ts tests/integration/a14-roles.test.ts tests/integration/t15-materials-api.test.ts tests/integration/t15-materials-sql.test.ts tests/integration/a11-purchase-lien-costs.test.ts tests/integration/a20a-notifications.test.ts tests/integration/t9-export-restore.test.ts`.

## Open questions (answered with the recommended option, 2026-12-10)
- Price paid is optional on a purchase. When it is missing it reads "not entered" (unknown). The route does not require it, so older purchase calls still work.
- A price paid is above zero, or unknown with a reason. A free item is entered as a "no charge" cost entry, as today.
- Delivery notices go to everyone who holds `material.manage`, not only the job's assigned General contractor. Narrowing them to his assigned jobs is an open item for Carson.
