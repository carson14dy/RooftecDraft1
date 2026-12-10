## 2026-12-10: A35a, the Materials screen (page, Order card, Pick list)

**Scope.** `/projects/:id/materials` draws the generated `Project-Materials` page on the A35 engine's data, inside A28's project frame. Pages and tests only: no migration, no server file. Task record: [docs/tasks/A35a.md](../tasks/A35a.md).

- **Reads.** The orders (`GET /projects/:id/materials`), the delivery day (`/readiness`), the access levels (`/me/access`) and, for the General contractor, his assignment (`/me`, `/gc-assignment`). The order's `effectiveSupplierId`, `effectiveFulfilment`, `settingId` and `complete` are read as the server sends them; the supplier's record only when it came with the order (purchase.read).
- **Writes.** Every write has an idempotency key that stays the same for the same typed values and changes when they change.
  - Place order: the purchase (supplier, mode, reference, each known line's price paid, `expectedSettingId`), then a tentative delivery day. A failed day leaves the purchase and says so; Move delivery sets the day.
  - Confirm delivery: the file (if any) as a `delivery_photo`, then a confirmed entry with the head's dates and crew. (Corrected by A35b engine: the General contractor cannot file a `delivery_photo`, so his Confirm sends no file.)
  - Move delivery: new day and reason with the head's id (a first entry has neither head nor reason).
  - Pickup or delivery, the supplier, a new supplier, Record delivery (no `receivedAs`), wrong, short, cancelled, reorder, accept and refuse a substitution.
- **Who sees a control.** The design's role rule, cut down by the person's Materials and Production levels; Move delivery for the Owner or the General contractor on his assigned job. An order's `complete` hides its supplier, mode and delivery-day controls. Unknown quantities and prices read unknown and are never sent as zero.
- **Kit sheets.** Record delivery, Add a supplier and Move delivery are the shell's generated sheets, loaded when one opens.
- **Reading dated 2026-12-10 (coordinator, standing rule).** A row folds the lines that reorder it, so Record delivery stays open for a row whose own order is complete while its reordered units are still to come.
- **Not in this task.** A35b's tabs' actions, Sales' substitution proposal (no engine kind), change-order Place order (the page has no key for it), the "together" toggle (the move sheet opened from Materials is delivery-only; the body builder is tested), a note on Move (no field stores it), the receipt file.
- **Open items.** The schedule route has no assignment check for the General contractor (A36a). The General contractor's delivery on an order made undecided writes no lien day by design.

**Review round 1 (2026-12-10).** The filed-document map is cleared after a write and on close; schedule writes name the raw head, a cancelled one included (a day set after a cancelled delivery is a move with its reason); "known so far" is the domain's `extensionsSoFar`; a pickup order with no saved day gets the same delivery line and Move delivery; "store not shown" for a withheld supplier. Details: [docs/tasks/A35a.md](../tasks/A35a.md).

**Reading, 2026-12-10 (coordinator brief, round 2).** Place order's delivery day is written only as a first entry. The schedule guard (migration 029) refuses a reason on unchanged dates and requires one for a move or the return of a cancelled entry, and the page had been inventing the reason "materials". Where a head already exists the page writes nothing for the same day and sends the person to Move delivery otherwise, which asks for their own reason. The "Enter waste in Measure" link is removed: no quote or order reads the per-job waste, and an executed order's quantities do not change (open item).
