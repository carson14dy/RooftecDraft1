---
publish: false
type: session
project: Rooftec
date: 2026-12-13
tier: L
status: parked
---
# 2026-12-13 A33c and A33d agreement screen

**Who:** Explore x3, builder x5, checker x5, reviewer x4, fixer x4, scribe x1. Advisor gates: plan gate before the first builder, and done gate before the report. Plan gate found: two design passes, fixed sample sentences, unassigned cards, and storm/insurance answers treated as agreement facts. Done gate: drive every control end to end, check parity by role, and check the deny panel by role.

**What:** The agreement page is built on a test address, with the preparing cards and rail. Storm and insurance answers are stored at prepare (migration 115) and sit on the agreement row, set at insert; null means unknown, and nothing is inferred from funding. Executed-job cards are built: hold, override, cancellation, and delivery log. The route switch (A33d2) moves the agreement route to the new page, retires the old screen and the ProjectTabs and PaymentsEntry pieces, and adds the Sales hand-over. `insurance_funded` stays false (no D03 addendum stored).

**When:** 2026-12-13. Latest commits on branch `claude/a33d-switch` from `git log --oneline -5`: `da2d7618` (A33d2 records), `d8afbf96` (merge main), `4bf67f0f` (A33d2 review fixes: revoke e2e and the dropped delivery target), `cbbe104e` and `1d576950` (A33d2 review fixes in progress). Pull requests from the summary: A33c1 #220 merged, A33c2 #221 merged, A33d1 #222 merged, A33d2 #223 open.

**Where:** repo `RooftecDraft1`, branch `claude/a33d-switch`. Records: `docs/tasks/A33c.md`, `docs/tasks/A33d.md`, `docs/changes/2026-12-13-A33c.md`, `docs/changes/2026-12-13-A33d1.md`, `docs/changes/2026-12-13-A33d2.md`. Other files touched: not listed in the summary (unchecked).

**Why:** Plan A33 and A33d: the Rooftec agreement screen, built from the design, then the route switched over.

**How:**
- Four PRs, with the route switch alone in A33d2, so the old screen stays until the switch.
- Re-pins follow the A34 precedent; the sample render is unchanged. The lane chart is off because the sample geometry is fixed.
- D07 is kept as the old screen had it.
- Lesson: generated-page wiring needs an e2e per control. A dropped delivery target shipped in A33d1 and was caught by A33d2's revoke test.
- Lesson: a CI integration test that lists every exported column catches new columns; the export needed them.
- Checks: results per PR are in the task records (unchecked here). Verify again with `npm run typecheck`, `npm test`, and the Playwright e2e suite (`npm run test:e2e`).

## Decisions for Carson's yes
- Card ownership follows the design's two passes. Proposer: coordinator (recommended option).
- Four PRs, with the route switch alone. Proposer: coordinator (recommended option).
- Storm and insurance answers are set on the agreement row at insert; null means unknown, and nothing is inferred from funding. Proposer: coordinator (recommended option).
- `insurance_funded` stays false; no D03 addendum is stored. Proposer: coordinator (recommended option).
- Re-pins follow the A34 precedent, with the sample render unchanged. Proposer: coordinator (recommended option).
- Lane chart off, because the sample geometry is fixed. Proposer: coordinator (recommended option).
- D07 kept as the old screen had it. Proposer: coordinator (recommended option).

## Next
- Open items for Carson:
  - Insurance answer from funding.
  - `insurance_funded` and D03.
  - Spanish oral-notice script: no stored version.
  - Build-written Spanish screen words, for review.
  - Company email and phone: no server field.
  - D07 blank-dated notice.
  - Lane chart.
  - 390 px clipped last job tab.
  - No loading line.
  - No Retry on a failed company read.
  - "Times are Central" and "accepted quote version" design text.
  - Storm refund and mail grace constants are unset.
- PR #223 is open. Its merge is the coordinator's call once CI is green on its head.
- Vault unreachable: no [[links]] added. Link to the A33 and A34 notes when filed.
