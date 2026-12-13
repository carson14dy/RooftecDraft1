# Task record: A36a-2 screen, the Production page's permit and site cards

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | A36a-2 of the app plan (`docs/plan/rooftec-app-plan.md`), the Production page's permit and site cards. Brief: [docs/briefs/a36a-2-permit-site.md](../briefs/a36a-2-permit-site.md). |
| Approved | Carson DeYoung: working through the plan's tasks in order without stopping (2026-11-06); the coordinator queued it (2026-12-13). |
| Tier | L (public data, the permit fee, "No permit needed"). |
| Goal | The Production page's permit card and site card work on real data: the permit record, the fee rule by role, "No permit needed", the City lookup on a person's press, the open-permit check, inspections, and site reviews. |
| Branch | `claude/a36a-2-permit-site`. Builds on A36a-1 (PR 206) and the A36a-1 reads (PR 204). |
| PR | 212 |
| Plan gate | Decided by the coordinator, because the advisor tool was unavailable. |
| Files | `app/pages/project/production/Production.tsx`, `bag.ts`, `data.ts`, `save.ts`, `ui.ts`; new `app/pages/project/production/permit-bag.ts` and `permit-save.ts`; `public/words/en.json` and `es.json`; `docs/briefs/a36a-2-permit-site.md`; `tests/e2e/a36a-2-permit-site.spec.ts`; `tests/e2e/addresses.ts`; `tests/unit/a36a-1-production-bag.test.ts`; `tests/unit/a36a-1-production-data.test.ts`; new `tests/unit/a36a-2-permit-site.test.ts`; the change note `docs/changes/2026-12-13-a36a-2-permit-site.md`; this record. |
| Migration | None |
| Server | None changed. Reads and writes from earlier PRs are used. |
| Effort | Not measured |
| Wall clock | About 11:52 to 12:45 UTC on 2026-12-13. |
| Provider wait, user wait | Not measured |
| Cost | $0 |

## Agents and gates
- Explore (recon), builders, fixers, reviewers (three rounds), scribe.
- Advisor gates: the plan gate was decided by the coordinator, because the advisor tool was unavailable. Done gate: see PR 212.

## Review
- Round 1: pass. One SHOULD-FIX fixed: stored text no longer depends on the viewer's language. Three NITs fixed.
- Round 2: one BLOCKER fixed: inspections recorded from the sheet were stored as "Final". They are now stored as a neutral "Inspection".
- Round 3: pass. Two NITs fixed: an unused helper removed; the note's window may span lines.

## Checks
Measured:
- Typecheck: clean.
- `npx vitest run tests/unit`: 4,767 tests passed, 258 files. New file `tests/unit/a36a-2-permit-site.test.ts`: 48 tests.
- `npm run words:check`: 7,380 keys in each language.
- `npm run port:check`: 131 generated files match.
- End-to-end `tests/e2e/a36a-1-production.spec.ts` and `tests/e2e/a36a-2-permit-site.spec.ts`: 17 passed locally. The City lookup runs against a stored synthetic `city_permit` row; the test asserts that no live City call is made.
- CI on the final head: see PR 212. Not checked by the scribe (unchecked).
- Full database suite: not run locally (no server change); CI decides.

## Exit lines
None touched.

## Open items
- (a) The synthetic `city_permit` row the e2e inserts is not cleaned up. It is a global table, and this affects test databases only.
- (b) "Use all" over more than 200 changed jobs returns 400 (server cap).
- (c) An absent issued day reads "not entered", while absent applied and finaled print nothing.
- (d) The Spanish wording of the new sentences could use a native check.
- (e) The permit's file attach is a notice: no upload route fits. The City's search button is a notice: no verified address.
- (f) Carson's carried questions: the pre-start amount (plan vs A15); whether "ask to move" means the General contractor's work-day proposal; who receives the readiness notice.
