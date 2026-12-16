# Task record: sample 2b, the Sample Court cul-de-sac

This is the G7 record. It holds measured values only; anything not measured says so.

| Field | Value |
|---|---|
| Task | Sample 2b: twelve sample homes on the fictional Sample Court, with the main job at lot 7 and eleven neighbours at their stages. Brief: [docs/briefs/sample2-culdesac.md](../briefs/sample2-culdesac.md). |
| Approved | Carson, 2026-12-15 (through the coordinator); the go for this follow-up came from the coordinator on 2026-12-16 once sample 1's cul-de-sac (#285) was on main. Open choices were built with the recommended option under Carson's standing "just do recommended". |
| Tier | L (a migration on the shared building index, `sample_purge`, map and canvass readers). It ran with the advisor's plan gate. |
| Agents | Explore ×2 (recon, pricing map), builders ×2 (B1 migration and readers, B2 the twelve lots), reviewer ×1. |
| Branch | `claude/sample2-culdesac`, pull request 305. |
| Migration | 311 (block 310-319). |
| Files | `db/migrations/311_sample_buildings.sql`. Server: `buildings/import.ts`, `projects.ts`, `map/drawer.ts`, `map/watched.ts`, `canvass/walk-list.ts`, `canvass/routes.ts`, `canvass/phone.ts`, `sample-job.ts`, `sample-job-routes.ts`, `sample-culdesac-layout.ts`, `sample-culdesac-files.ts`. App: `pages/account/SampleJobPage.tsx`, `paper/sample-job-live.ts`. Build: `.dockerignore`. Tests: `tests/integration/sample-buildings.test.ts`, `sample-job.test.ts`, `sample-records.test.ts`, `tests/unit/sample-culdesac.test.ts`, `tests/e2e/sample2-missoula-job.spec.ts`. Docs: the brief, this record, the change note, open-items, CURRENT_STATE, data-model. |
| Effort | Not measured |
| Wall clock | About 1 h 10 min, from the coordinator's go (01:19 UTC) to this record (about 02:30 UTC). |
| Provider wait, user wait | Not measured; user wait 0. |
| Cost | $0 new spend. CI billed minutes: not measured. |

## Checks and defects
- `npm run typecheck`: clean.
- `npm test`: 6,491 passed. One failure came from a parallel builder's worktree copy under `.claude/worktrees/`, not from the repository.
- **Integration:** sample suites 56 tests (7 files); `sample-buildings` 8; the canvass phone, table guard and sample suites 59.
- **Playwright** `sample2-missoula-job`: 1 passed on a fresh database.
- **Timed Add:** 4.2 s locally.
- **Docker:** a context build carries only `fixtures/sample-missoula/{culdesac,house}` under `fixtures/`.
- **CI:** B1's head (fafb15d5) passed every job. The full head is in the pull request.
- **Defects found and fixed:** the canvass phone's door-address parcel join did not skip sample buildings (`server/canvass/phone.ts`). Now it does.
- **Exit lines:** none of the rev 17 exit lines is touched.
