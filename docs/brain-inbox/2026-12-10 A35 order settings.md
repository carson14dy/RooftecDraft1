---
publish: false
type: session
project: Rooftec
date: 2026-12-10
tier: L
status: in-review
---
# 2026-12-10 A35 order settings

**Who:** materials lane coordinator.
- Roles: builder, reviewer (round 1), fixer.
- Advisor gates: plan passed; done in progress.

**What:** A35 order settings, engine only. The supplier and pick-up or delivery of a material order, chosen after the order exists.
- Migration 121: append-only `material_order_setting`, newest row wins per field.
- `POST /material-orders/:id/settings`, and `supplierId` and `fulfilment` on Place order in the same transaction.
- A delivery with no stated receipt takes the order's choice, only when an Owner/Admin records it.

Brief: docs/briefs/a35-order-settings.md. Record: docs/tasks/A35-order-settings.md. Cost $0.

**When:** 2026-12-10. PR 115.

**Where:** db/migrations/121_material_order_setting.sql, server/materials.ts, server/export.ts, tests/integration/a35-order-settings.test.ts, docs/spec/data-model.md, docs/spec/permissions.md.

**Why:** The Materials screen's Place order, Supplier card and Pickup/Delivery control need an engine, and the lien delivery day must stay exact.

**How:**
- Decisions, recommended option, dated 2026-12-10:
  - Both choices change until the order is complete, as the design's controls do.
  - The General contractor's delivery keeps no stated receipt (A14.md:92).
  - An equal value is no change and writes no row.
- Lessons:
  - Read the value a trigger depends on after the lock, never before; prove it with two connections and a test that goes red when the read is moved.
  - A replay must never write: only compare its hash.
  - A worktree's stale `.vite` cache and missing `node_modules` packages cause local failures that CI does not show.

**Open:**
- Carson: may the General contractor's delivery to the site write the lien delivery day? (recommendation: yes, only the day the event trigger writes for his event.)
- The screen (A28).
