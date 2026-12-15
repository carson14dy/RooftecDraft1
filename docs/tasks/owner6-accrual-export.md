# owner6-accrual-export: the accrual-basis CPA export

- **Task and approval:** Carson's answer of 2026-12-15 ("3. yes"); lane started by the coordinator the same day. Tier L (money): advisor plan gate held (the per-installment balance method came from it, after recon showed an invoice carries no amount); Carson's standing "just do recommended" stands in for the wait for a go.
- **Goal:** the Owner downloads an accrual-basis CPA CSV beside the unchanged cash one, under listed rules the CPA can change.
- **Files:** `packages/domain/src/accrual.ts`, `packages/domain/src/index.ts`, `server/reports.ts`, `app/pages/reports/ReportsPage.tsx`, `client.ts`, `values.ts`, `public/words/en.json`, `public/words/es.json`, `packages/domain/src/csv.ts`, `packages/domain/test/csv.test.ts`, `packages/domain/test/owner6-accrual.test.ts`, `tests/integration/owner6-accrual-export.test.ts`, `tests/e2e/a48b-reports.spec.ts`, `docs/plan/open-items.md`, `docs/changes/2026-12-15-owner6-accrual-export.md`, `docs/briefs/owner6-accrual-export.md`, `CURRENT_STATE.md`.
- **Effort:** not measured.
- **Checks and defects:** see the change note. Agents: Explore x2, builder, reviewer (pass, four notes). Defect found in CI and fixed: negative cents written as `'-…` text by the shared CSV writer. Exit lines: T14-CPA-1 (the month-1 CSV reconciles to the manual books) stays not run: it needs the CPA and real books.
- **Wall clock:** not measured.
- **Provider wait and user wait:** not measured; no user wait.
- **Cost:** $0 in services; model usage not measured.
