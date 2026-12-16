## 2026-12-16: gates 3, part C: measuring, the studio import, hidden conditions, and materials and orders warn instead of refusing

Lane gates 3. Inventory: [docs/tasks/gates3-owner-never-blocked.md](../tasks/gates3-owner-never-blocked.md). It uses the shared block ([docs/spec/acknowledge.md](../spec/acknowledge.md)) and `warning_acknowledged()` (migration 360).

### Why
- Carson, 2026-12-16: "For legal things I want an acknowledge button but nevers stops you. Only warns with acknowledge".
- Carson, 2026-12-16: "I want that for the entire rooftec app as well. Nothing for the owner should be blocked".
- Carson, 2026-12-16 (relayed by the coordinator): "Keep the exceptions".

### What changed
- **Measuring** (`server/studio-intake.ts`, `server/measurements.ts`):
  - a line already measured is replaced after Acknowledge (`studio.already_measured`);
  - a replacement or correction with no reason stores "No reason given (warning acknowledged)." (`studio.replace_without_reason`, `measurement.correction_without_reason`);
  - a second roof-area total on one property is kept (`studio.would_double_count`). The quote prices both sections and already shows its own "may double count" warning.
- **Studio import:** Save import runs the preview itself when none was run.
- **Hidden condition with no photo** (`server/inspection.ts`, migration 365): recorded after Acknowledge (`inspection.hidden_condition_without_photo`). The production sheet asks with a second press of Record.
- **Materials and orders** (`server/materials.ts`, migrations 366 and 367). Each warns, then goes through:
  - an inactive supplier;
  - a second order for a change, or an order with nothing on it;
  - an undecided pick-up or delivery;
  - a return without its document;
  - a reorder past the short units;
  - store 3192;
  - counts past what was ordered, delivered or wrong;
  - changing a decided or complete order's setting.

  The screens clamp counts past the order, so nothing reads negative. A return can take back what was recorded as delivered.
- **Kept:** the delivery date window (agreement signed to today) feeds the lien ledger, a legal rule left to legal 1. `material_day_guard` and `material_event_day` are untouched. A pick-up order changed to delivery records no lien delivery day, and the Materials screen says so.
- **Constraints moved into triggers that warn:** `returned_has_document`, `not_store_3192`, and the unique index `material_order_one_per_change` (now enforced under the agreement lock).

### Functions redefined (other lanes: copy from these)
- `hidden_condition_photo_check` (365).
- `material_event_guard`, `material_order_line_guard`, `line_fulfilment` (366).
- `material_order_guard`, `material_order_setting_guard`, `supplier_guard`, `material_order_complete`, `material_order_effective` (367).

### Checks
- `npm run typecheck` clean; `npx vitest run` 6520 passed; `words:check` ok.
- Integration on local PostgreSQL 16 + PostGIS: `materials-warnings`, `a11-purchase-lien-costs`, `t15-materials-api`, `t15-materials-sql`, `a35-order-settings`, `a12b-concurrency`, `gates3-measure-warnings`, `studio-intake`, `t11-measurements`, `a30-inspection-api`, `gates3-leads-projects` passed.
- A reviewer pass; its two findings are fixed: a long idempotency key is acknowledged under its sha256, and a delivery on an order changed from pick-up records no lien day and says so.
