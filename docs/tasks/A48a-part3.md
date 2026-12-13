# Task record: A48a part 3, the W1 speed-measure routes and draft against measured

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | A48a part 3 of the app plan (the W1 speed measures and draft against measured have routes), tier M (a few files, no schema, no migration) |
| Approved | Carson DeYoung, 2026-11-06: working through the plan's tasks in order. Brief `docs/briefs/a48a-speed-routes.md` |
| Goal | The W1 per-stage timers (sections to approved PDF, approved to sent, approved to signed, photo capture to durable) and their medians have tested routes; draft against measured has a route per job and per section. A48a's "done when: every report number comes from a tested route" is not yet met: coverage and on-roof minutes have no route (open items) |
| Files | `server/reports.ts`, `packages/domain/src/reports.ts`, `tests/integration/a48a-timers.test.ts`, `tests/integration/a48a-draft-measured.test.ts` (new), `tests/unit/a48a-speed-measures.test.ts` (new), brief `docs/briefs/a48a-speed-routes.md` |
| Branch | `claude/a48a-speed-routes`. Pull request 197 |
| Effort | Tier M. Agents: Explore x2, builder, checker, reviewer, fixer, scribe. No advisor gate (tier M) |
| Wall clock, provider wait, user wait | Not measured |
| Cost | $0: no paid service, purchase or package. Model usage is Carson's own |
| Golden fixtures | Unchanged. No migration |
| Exit lines | T17 partly passed: per-stage timers (sections to approved PDF, approved to sent, approved to signed, capture to durable) and the medians have tested routes. On-roof minutes and coverage have no route. The exit table screen wiring is still open |

## What was built
- `GET /api/timers/by-job` (`server/reports.ts`) adds `sectionsToApproval`, `approvalToSent`, `approvalToSigned` and `captureToDurable`, each `{photos, medianMinutes, pending, clockSkewed}`, to each row; a top-level `medians` (`firstContact` in business minutes, `arrivalToApproval`, `sectionsToApproval`, `approvalToSent`, `approvalToSigned`, each `{minutes, jobs}` or not recorded).
- New `GET /api/quality/draft-vs-measured` (`measurement.read`): draft against measured roof area per job and per section, plus the latest studio import's line. Unknown stays unknown; no accuracy claim is made.
- Definitions (`packages/domain/src/reports.ts`): "sections entered" is the latest roof section created at or before the first approval of the original estimate version. Sent is the first quote delivery of that version. Signed is the first agreement `executed_at`. Phone-clock skew is counted, never used. Sections are matched through the project's property.

## Checks
| Check | Result |
|---|---|
| `npm run typecheck` | Exit 0 |
| `npm test` | 297 files passed, 5567 tests passed |
| Integration `a48*` files | 90 passed, 0 failed (local PostgreSQL 16 + PostGIS 3.4; CI runs PostgreSQL 18) |
| Secrets, constants, licences checks | Pass |

## Defects
- Review: a re-run draft was summed twice in the draft area. Fixed: the route takes the latest draft row per section, as `server/measurements.ts` does.

## Open items
- Coverage: needs a definition from Carson.
- On-roof minutes: no stamp exists (Carson).
- Reports board wiring of the new fields: a follow-up.
