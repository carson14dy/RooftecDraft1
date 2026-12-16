## 2026-12-16: Sample 5, Track B of the back-half walk uses sample 2's sample job

Branch `claude/sample5-walk-sample`. HOLD until PR 299 merges: Track B checks the readiness line it fixes.

### Scope
- `tests/e2e/sample-walk-back.spec.ts`: Track B now adds sample 2's Missoula sample job through the Owner's own Add route (`POST /api/sample-job`, as Settings does) instead of a job of its own. On each back-half tab it checks the SAMPLE label and "Sample job: nothing for a sample job leaves the app.". It also checks the breadcrumb with the sample's own job number (P-90001 and on), the sample's permit record (Permit required: Yes), and that the order hold's readiness line shows no epoch day (PR 299). Track A is unchanged.
- `docs/tasks/sample5-walk.md`: Track B's description, and issues 15 (the epoch day, PR 299) and 16 (the sample quote's approval is refused while the direct rates are unset; left).

### Decisions
- Coordinator, 2026-12-16: point the walk at the sample job now that sample 2 is merged. The sample job stops at the same Montana gate, so it serves Track B; Track A keeps its recorded-rules job.

### Checks
- `npx playwright test tests/e2e/sample-walk-back.spec.ts` against a local production build of main with PR 299's domain change (PostgreSQL 18 + PostGIS 3.7.0, owner-only on): 2 passed. Against main alone, Track B fails at the epoch check, as expected until PR 299 merges.
