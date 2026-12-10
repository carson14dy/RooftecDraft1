---
publish: false
type: session
project: Rooftec
date: 2026-12-10
tier: L
status: done
---
# 2026-12-10 A35 materials engine

**Who:** materials lane coordinator.
- Roles: Explore, builder, checker, reviewer (two rounds), fixer (two rounds).
- Advisor gates: plan and done.

**What:** A35, engine only.
- The price paid on a purchase (migration 120).
- "Place order" (P-71), held by the order hold in the route and in the database.
- The General contractor's Costs data with the "Permit fee" line.
- Delivery notices (`material_delivery`).

Brief: docs/briefs/a35-materials-engine.md. Record: docs/tasks/A35.md. Cost $0.

**When:** 2026-12-10. PR 101.

**Where:** db/migrations/120_material_price_paid.sql, packages/domain/src/materials.ts, server/materials.ts, server/notifications.ts, server/export.ts, public/words/*.json, tests/integration/a35-materials.test.ts, a14-roles and a15-sweeps re-points, docs/spec/permissions.md, docs/spec/data-model.md.

**Why:** Plan A35, with its 15th, 16th and 27th rounds. Jaran records purchases with quantities and prices paid, and the permit fee is a job cost that never appears on a customer document.

**How:**
- Most of the engine already existed (A11, T15, A14). The work was the gaps.
- Decisions, recommended option, dated 2026-12-10:
  - The price paid is optional and reads "not entered", never 0.
  - Costs open with cost.read or purchase.read.
  - Notices go to everyone with material.manage.
- Lessons:
  - Test the needle. The first permit-fee document test passed for nothing: the fee was typed after signing.
  - Name each key in a sweep allowance, never a subtree.
  - The A15 sweep catches any new money key a role gains.

**Open:**
- Notices only for the assigned General contractor (Carson).
- Supplier and mode inside Place order (screen part).
- No test yet for a Project manager or Sales member with a stored Cost Read and no grant.
