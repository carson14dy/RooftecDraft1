## 2026-12-13: A36a-1 screen, the Production page, part 1

Brief: [docs/briefs/a36a-1-production-screen.md](../briefs/a36a-1-production-screen.md). Task record: [docs/tasks/A36a-1-screen.md](../tasks/A36a-1-screen.md). PR 206. Branch `claude/a36a-1-production-page`. Builds on PR 204 (the reads) and the A37 page pattern (PR 201).

### What changed
- `/projects/:id/production` draws the generated Project-Production board on real data, part 1.
- Readiness card and sign sheet (PG-82). The sign-off uses the facts hash, and a 409 reloads the page with the server's sentence. The pre-start line is shown exactly as the readiness read returns it for the role; the page never computes it.
- Schedule (chain newest first, move reasons as words, crew names). Add, confirm, and move through the kit sheet P-76, with a required reason.
- Work order: versions, decisions, crew names, a decline reason hidden for roles without `crew.rate`, a head marked stale when its contract version differs from readiness's current one. Publish (PG-80). Record a decision (PG-81): the Owner for the install crew; the General contractor only as his linked crew record; otherwise the page says so.
- Crew: assign (PG-87) and end an assignment.
- Work days: the General contractor proposes (PG-WD) when the count rule lets him write; he withdraws his own proposal. A 403 shows "not read", for example an unassigned General contractor in a two-GC company.
- Change-order and site cards are drawn as their own empty state with notice buttons (A36b and A36a-2). Hidden-condition and permit cards are hidden by their own flags.
- Busy and offline guards on every write. A late answer leaves a newer sheet alone.
- Scheduling controls follow the person's stored Production access (`mayDoAction`) as well as the count rule (`gcMayWrite`).
- `mayDoAction` and `gcMayWrite` moved to `app/pages/project/access.ts`, shared with Closeout.
- Project-Production is recorded as REPLACED. The project frame's Production tab and the Quote page's change-order link lead to the page.

### Review
- Round 1: one BLOCKER, the Owner cannot accept or return a proposed work day. Decided as an open item: the design puts accept and return on the Payments board, whose block carries a literal naming Carson, so it needs a re-pin first. Follow-up PR before A36a-2. One SHOULD-FIX (the returned-day line follows the newest proposal) fixed; two NITs fixed.
- Round 2: two SHOULD-FIX fixed (the Owner's "Accept or return on Payments" link is hidden because Payments cannot accept yet, with a plain notice instead; scheduling controls follow stored access).
- Round 3: pass. One SHOULD-FIX fixed (the work-day example is today, since the server takes no future day). Six unused words removed.

### Checks (measured)
- Typecheck: clean.
- `tests/unit`: 254 files, 4,693 tests passed.
- `npm run words:check`: 7,293 keys in each language.
- `npm run port:check`: 131 generated files match.
- End-to-end `tests/e2e/a36a-1-production.spec.ts`: 8 of 8 passed locally on PostgreSQL 16 with PostGIS. `BETTER_AUTH_URL=http://127.0.0.1:3100` is what makes local end-to-end runs work; CI sets it.
- CI on ticket 1 (`eb43d592`): pixel gate, canvas checks and end-to-end green.
- CI on the final head: see PR 206.
- Full database suite: not run locally (no server change in this PR); CI decides.
- Pixel gate: the existing sample-build Production cases pass. Screen pictures of role views, loading, unavailable, offline and Español are not made (open item, as for A37).

### Not touched
No migration. No server file, no test under `tests/` outside the new end-to-end spec. No rev 17 exit line. No pinned design file changed (the Payments re-pin is open).

### Open items
See the task record, (a) to (h): the Owner's accept or return of a work day; cancelling a schedule entry is a notice; the confirm sheet's file and time fields refuse input; crew assign, readiness sign and work-order decide follow the role; a typed day such as "Dec 30" in early January rolls to next year; `pgWdNone` stays off; Carson's carried questions; old branches for Carson to delete.

### Verify again
`npm run typecheck`, `npx vitest run tests/unit`, `npm run words:check`, `npm run port:check`, then `npx playwright test tests/e2e/a36a-1-production.spec.ts` with `BETTER_AUTH_URL=http://127.0.0.1:3100` and `DATABASE_URL` set.
