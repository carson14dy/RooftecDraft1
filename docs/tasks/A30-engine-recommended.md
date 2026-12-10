# Task record: A30 engine, recommended answers

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | The engine-side answers to the A30 open items, tier M |
| Approved | Carson, 2026-12-10: "just do recommended" |
| Goal | Measure editors link job photos to inspection records on an open job; Crew refused the `inspection` stage; the job's waste feeds the takeoff's order quantities |
| Files | `server/photos.ts`, `server/inspection.ts`, `tests/integration/a30-recommended.test.ts`, docs |
| Effort | Not measured |
| Wall clock | Not measured |
| Provider wait, user wait | Not measured |
| Cost | $0 |
| Checks | Main at `922c99f` merged in. `npm run typecheck` clean; `npm test` 3,705 passed; integration: the a30 files, t11, t12-fx07, t15-change-order, a15-sweeps, t9-export-restore, a47-purge and migrations pass (local PostgreSQL 16 + PostGIS). Review: fix-needed (two should-fix, three nits); the waste-warnings fix, provenance and change-note lines done; setWaste kept as the route (dated line); the locked section prices stay an open item. Full suites: the pull request's CI |
| Exit lines | F.8 ($0 new spend): passed. FX03, FX04 (`t11-draft-quote`): passed unchanged. No other exit line touched |
| Legal audit | None |

## T0: the engine contract

Added the screen brief's engine contract: `locked`, `may`, `takeoff.materialsTotal`, 409 `details` (changedBy, changedAt), an optional reason for a pitch change or retraction (stored when given; the new screen requires it) (migration `077_section_pitch_reason.sql`, one nullable column), and `POST /projects/:id/measurements/batch`. New test file `tests/integration/a30-engine-contract.test.ts` (14 tests). No existing test was edited. Check results: see the session report (typecheck, `npm test`, the listed integration files). FX03 and FX04 unchanged. Effort, wall clock and cost: not measured; $0.
