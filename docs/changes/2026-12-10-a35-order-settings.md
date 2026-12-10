## 2026-12-10: A35 order settings (the Materials order's supplier and pick-up or delivery)

- **Why:** the Materials screen's Place order, Supplier card and Pickup/Delivery control need an engine. An order's supplier and fulfilment were fixed when it was made, and the execution draft is always made `undecided` with no supplier.
- **Change:**
  - Migration 121 adds `material_order_setting` (append-only, newest row wins per field, per-order `seq` written under the order's lock) and `material_order_effective()`. The order row is never changed. An active Owner/Admin or General contractor writes it; Sales, the Project manager and Crew are refused in the route (403) and in the database.
  - The order hold does not stop a choice; a cancelled agreement does (`order_closed`). The fulfilment is chosen only on an order made `undecided` (`fulfilment_decided`) and not after a delivery (`fulfilment_locked`). The supplier is locked once the order has a purchase or a supplier invoice (`supplier_locked`).
  - `POST /material-orders/:id/settings` (`material.manage`; `expectedSettingId`, null when none, else 409 `stale_revision`; a replay answers 200; another body on the key is 409 `key_reused`). `POST /material-orders/:id/purchase` takes optional `supplierId` and `fulfilment` and writes one setting row in the same transaction, after the hold check and before the first purchase; a value the order already has writes nothing. `GET /projects/:id/materials` adds `effectiveSupplierId`, `effectiveFulfilment`, `settingId` and, with `purchase.read`, `effectiveSupplier`.
  - A reorder copies the effective supplier and fulfilment. The export holds the new table; `docs/spec/data-model.md` documents it.
- **Reading (2026-12-10, coordinator brief):** a `delivered` event with no `receivedAs` on an order made `undecided` takes the effective choice (`delivery` gives `delivered_to_site`, `pickup` gives `picked_up`, none gives null). 030's day trigger is unchanged. The readers decisions are in [the brief](../briefs/a35-order-settings.md).
- **Open item for Carson:** `material_day`'s guard (028) is Owner/Admin only, so a General contractor's delivery that writes a lien day is refused by the database. Not changed here.
- **Not done:** the screen (A28); clearing a choice; no golden value changed.
- **Checks:** see [the task record](../tasks/A35-order-settings.md).
