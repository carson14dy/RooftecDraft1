## 2026-12-16: Sample 5, the order-hold readiness line shows no epoch day without an agreement

Branch `claude/sample5-readiness-epoch`. Found by the sample 5 walk on sample 2's sample job (409 Woodford St, Missoula; [record](../tasks/sample5-walk.md)).

### Scope
- On a job with no agreement (the Missoula sample job: Montana's rules are unset, so no agreement can be made), Production's readiness card read "Permits and holds · Not ready · an order hold is still running · Recorded on Dec 31, 1969". With no agreement, `server/readiness.ts:67` sends the hold with an empty agreement id and `new Date(0)`, and `packages/domain/src/readiness.ts` made that a record source.
- `packages/domain/src/readiness.ts`: the order-hold fact has no source when there is no agreement, so the line reads "No record yet". With an agreement it keeps the agreement as its source, as before. The FX11 golden cases are unchanged.
- `packages/domain/test/readiness.test.ts`: two cases (no agreement: no source; an agreement: its source).

### Decisions
- None needed: no rule, value or golden fixture changes.

### Checks
- `npx vitest run packages/domain/test/readiness.test.ts`: 37 passed. `npm run typecheck`: passed.
- `npx vitest run --config vitest.integration.config.ts` on `a36a-1-reads`, `a36a-production`, `t15-readiness-api` and `t15-readiness-sql` (local PostgreSQL 18 + PostGIS): 115 passed.
