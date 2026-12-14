---
publish: false
type: session
project: Rooftec
date: 2026-12-14
tier: L
status: parked
---
# 2026-12-14 A60a, service areas foundation

**Who:** a coordinator lane (tier L, mission skill), started by the main coordinator session. Agents: Explore x3, builder x5 (T1a, T1b, T2, T3, docs), fixer x2, reviewer x2. Advisor gates: plan, done. Pull-request CI result: green on PR #247's final head before it was marked ready.
**What:** a company now has service areas. Each company has "Sioux Falls, SD", which holds all existing data with rules `SD`, and "Missoula, MT", which is the default with rules unknown. Records are tagged by area, and a project pins its area and rule set at create. The shared public stores are kept per region. Settings → Areas lets the Owner/Admin list, add, edit, set the default and delete an unused area.
**When:** 2026-12-14, branch `claude/a60a-areas-foundation`, PR #247, with main merged in twice.
**Where:** repo RooftecDraft1.
- Migrations: `db/migrations/180_area.sql`, `181_area_tags.sql`, `182_store_regions.sql`.
- Server and app: `server/areas.ts`, `server/cli.js` (`bootstrap --area`), `server/blob/*` (area-prefixed keys) and `app/pages/settings/AreasPane.tsx`.
- Records: `docs/tasks/A60a.md`, `docs/changes/2026-12-14-a60a-areas-foundation.md`, `docs/briefs/a60a-areas-foundation.md`.
- Cost: $0.
**Why:** Carson, 2026-12-14: the focus moves to Missoula (Kalispell to Hamilton), Sioux Falls data stays, and areas must be addable from Settings ("Tagged by area").
**How:** decisions, with reasons:
- Shared stores carry `region_key` (a global `data_region`), not `area_id`. They have no `company_id`, so a company's area can't own their rows.
- Index by region, not partitions. A new region would need DDL that the app role can't run.
- The backfill is a column rewrite. The repository forbids switching triggers off.
- There is no default-area fallback: a record's area comes from its box, then a single state match, else unknown.

Lessons:
- PostgreSQL 18 reports ON DELETE RESTRICT as 23001.
- pg_restore can't re-create a trigger WHEN clause that compares geometry, so put the comparison in the function body.

Verify again: `npm run typecheck && npm test`; then `npm run test:integration` with `TEST_DATABASE_URL`; then `npx playwright test tests/e2e/a60a-areas.spec.ts` with `DATABASE_URL`, `BETTER_AUTH_SECRET` and (locally) `BETTER_AUTH_URL=http://127.0.0.1:3100`.
