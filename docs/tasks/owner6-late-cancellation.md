# owner6-late-cancellation: a late cancellation notice is a request the Owner decides

- **Task and approval:** Carson's answer of 2026-12-15 ("2. research what other companies would do"); lane started by the coordinator the same day with the researched behaviour. Tier L (cancellation rights, schema, money): advisor plan gate held (twice: the insurer-denial trigger and the "notice never properly given" rule came from it); Carson's standing "just do recommended" stands in for the wait for a go.
- **Goal:** a provably late notice is recorded as a request; the Owner releases or holds; everything else is a cancellation as today.
- **Files:** `packages/domain/src/clocks.ts`, `db/migrations/230_cancellation_request.sql`, `server/agreements.ts`, `server/export.ts`, `server/project-history.ts`, `docs/spec/data-model.md`, `app/pages/project/agreement/LateCancellation.tsx`, `Agreement.tsx`, `save.ts`, `public/words/en.json`, `public/words/es.json`, `packages/domain/test/owner6-late-cancellation.test.ts`, `tests/unit/owner6-late-cancellation-panel.test.ts`, `tests/integration/owner6-late-cancellation.test.ts`, `tests/integration/t9-export-restore.test.ts`, `tests/integration/a15-sweeps.test.ts`, `tests/e2e/owner6-late-cancellation.spec.ts`, `tests/e2e/addresses.ts`, `docs/plan/open-items.md`, `docs/changes/2026-12-15-owner6-late-cancellation.md`, `docs/briefs/owner6-late-cancellation.md`, `CURRENT_STATE.md`.
- **Effort:** not measured.
- **Checks and defects:** see the change note. Agents: Explore x2, builder x3, reviewer (fix-needed: one blocker, three notes; all fixed or listed). Defects found and fixed: the truncate test, the route sweep's unfilled parameter, the panel vanishing after a release. Exit lines: none of the rev 17 exit lines is touched (not run).
- **Wall clock:** not measured.
- **Provider wait and user wait:** not measured; no user wait.
- **Cost:** $0 in services; model usage not measured.
