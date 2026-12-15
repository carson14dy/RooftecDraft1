## 2026-12-15: Sample 5, the back half of the Owner's job flow, walked end to end

Branch `claude/sample5-walk-back`. HOLD until PRs 280, 282, 287 and 289 merge: the walk passes with them, and on main alone it stops at the photos step.

### Scope
- `tests/e2e/sample-walk-back.spec.ts` (new):
  - **Track A.** A job under the recorded rules, its front half seeded through the API as `a35a-materials.spec.ts` does, with the deposit paid. The Owner then walks every back-half step on the screens: materials (the draft pick list, unknown quantities, Place order off with its reason), the permit, the install day, the decking change order (prepared, priced, approved by the Owner, a practice copy), one photo per stage from the Overview, the final inspection, the walkthrough, physical completion, the completion certificate, the labor years from Settings, the warranty product and color, the stored warranty, paperwork completion, the progress and final invoices and payments (balance $0.00), the review request drafted and not handed over, closing the job, and the history.
  - **Track B.** A Missoula, MT job: each back-half tab opens with no error, every link has an address, the Agreement says "Montana rules not set yet.", Payments waits for the executed agreement, Permit required starts at Yes, and the material order is refused.
  - Every screen checks the breadcrumb, that every link has an address, and that there is no page error and no failed API call.
- `tests/e2e/addresses.ts`: `sample-walk-back` added to SPECS.
- `docs/tasks/sample5-walk.md`: the issue list with each fix's PR, or why it is left.
- `CURRENT_STATE.md`: not here; the lane's last pull request updates it for every sample 5 fix (coordinator, 2026-12-15).

### Decisions
- Coordinator plan: two tracks, because a Missoula job cannot reach an executed agreement on main (MTR-1 to MTR-5 unset). No Montana value is invented and no South Dakota rule applies.

### Checks
- `npx playwright test tests/e2e/sample-walk-back.spec.ts` on a local production build with the four fixes merged (PostgreSQL 18 + PostGIS 3.7.0, owner-only on): 2 passed.
