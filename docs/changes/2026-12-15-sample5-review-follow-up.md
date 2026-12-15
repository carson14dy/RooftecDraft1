## 2026-12-15: Sample 5, the review request names the person who follows up

Branch `claude/sample5-review-follow-up`. Found by the sample 5 walk of the back half ([record](../tasks/sample5-walk.md), issue 6).

### Scope
- The Closeout page's review request sheet read "Hand over puts the message on the follow-up person’s phone. the follow-up person sends it from his own phone, then logs the result here." The design's hole (`pgFu`) is used mid-sentence and to open the next one, and the page filled it with the fixed lower-case words "the follow-up person". The design's own render puts a name there.
- `server/closeout.ts`: `GET /api/projects/:id/closeout` answers `followUpName`, the name of the member `followUpPerson` picks (the seller while active, else the accountable person, else the company's Owner, else any Owner/Admin); the close's follow-up task and the review request's hand-over go to that same person. A company member's name only; null when no one could take it.
- `app/pages/project/closeout/data.ts`, `bag.ts`: `pgFu` is that name, and the old words only when the read names no one (or comes from an older server).
- Tests: `tests/unit/a37-closeout-bag.test.ts` (two cases), `tests/integration/a37-closeout-engine.test.ts` (the read names the person before the close, and the close's task goes to the same name).

### Decisions
- None needed: the design names a person here; no rule or value changes. The pronoun in the design's sentence ("his own phone") is the pinned design's and is unchanged.

### Checks
- `npx vitest run tests/unit/a37-closeout-bag.test.ts`: 32 passed. `npm run typecheck`: passed.
- `npx vitest run --config vitest.integration.config.ts tests/integration/a37-closeout-engine.test.ts` (local PostgreSQL 18 + PostGIS 3.7.0): 31 passed.
