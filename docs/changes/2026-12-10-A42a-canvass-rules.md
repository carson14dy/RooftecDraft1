## 2026-12-10: A42a-1, the canvass rules (rows W19 and W20, the 500 cap, the roles)

Brief: `docs/briefs/a42-canvass.md` ("A42a split and A42a-1 decisions"). Branch `claude/a42-canvass-server`. Task record: [A42](../tasks/A42.md). Migration 152.

### Carson's words (2026-12-10, word for word; the decision register, part I)
- "for the mapping I eventually plan on pulling information we have already from storm atlas my local app."
- "its still a work in progress but the property maps section is the most advanced we have got so far. so implement what you want from that into our plan instead of starting from scratch. It can be for mapping and canvassing."
- The Storm Atlas port (its storm-lead score and walk list) is A42a-2. A42a-1 ports nothing.

### Scope

- **Door results as a list (W19, migration 152).** `canvass_result` is a shared reference table, the same for every company, written only by migrations. Each row holds a key, the key of its words and four behaviours: counts as a knock, needs a peddler licence, locks the building, offers a lead. Seven rows: the six earlier results and Come back. `canvass_event.status` has a foreign key to it, the guard reads "locks" and "needs a licence" from it, and `packages/domain/src/canvass.ts` holds the same list under a test that parses the migration.
- **The reason for Do not knock (W20, migration 152).** `canvass_event.dnk_reason` holds `sign_posted` or `asked_not_to_return`. A new Do not knock needs one, in the route and in the guard; no other result takes one. Earlier rows hold none and read "reason not recorded". The request body field is `dnkReason`.
- **Retry of an earlier event.** The route looks for a replay of the idempotency key before it asks for the reason, and the reason joins the request fingerprint only when given. A retry of a Do not knock sent before migration 152 (no reason, same key) answers 200 `replayed`; a new Do not knock without a reason is still refused with 400 `dnk_reason_required`.
- **The 500 cap** is per request on a bulk assignment, a route rule, as MX4 built it. The database has no request to check. A42a-1 adds the missing test. The brief's older "500 in the database" item is marked superseded.
- **Roles as built** (migrations 037 and 038) are proved by test and written into `docs/spec/permissions.md`: Owner/Admin read, record and manage; Sales and the Project manager read and record; the General contractor reads only; Crew none.

### Dated lines (2026-12-10)

- 2026-12-10 (W19, `docs/spec/data-model.md`): the door-result list is the table `canvass_result`; Come back is the seventh result (counts as a knock, needs a licence, does not lock the building, offers no lead). The edit is in the "Canvassing (MX4, migration 024)" section: the CanvassEvent line, the CanvassResult table and the "Do not knock reason" line.
- 2026-12-10 (W20, `docs/spec/data-model.md`): the Do not knock reason, its two values, its rule in the route and the guard, and "reason not recorded" for earlier rows.
- 2026-12-10 (W19 and W20, `docs/spec/permissions.md`): the canvass role list "as built", replacing the two older role lines that named only Owner/Admin and Estimators; Do not knock needs a reason for every role that records it; the 500 cap is per request and a route rule. Sources for the roles are written beside the list (see "Open for Carson").
- 2026-12-10 (the lane's reading, W19, "more can be added without a rebuild"): it means a new result is one migration row in `canvass_result` plus one row in the domain list, with its words in both word files and a colour. No code path changes: the guard, `checkStatusChange`, the CSV and the route read the behaviours from the list. A test keeps the migration and the domain list equal.
- 2026-12-10 (the lane's choice): Come back's dot colour is `#3F5E8C` (`app/map/layers.ts`, `app/styles/old/map.css`). Carson did not name a colour; the pinned design draws none for it. It is open for Carson to change.
- 2026-12-10 (decision register, part I): "A42 split under the size rule: A42a-1 the canvass rules (W19, W20, the cap test, the roles), A42a-2 the Storm Atlas walk list, A42b the Canvass board, A42c the canvass phone; W10 waits for the first task that files a lead from a door."

### Open for Carson

- The Project manager's canvass rights (read and record, built by A14's migrations 037 and 038) have no signed line that names them. The nearest signed source is Carson, 2026-11-17, "Project manager can be Allen. Let's keep it at default" (decision register, answer 4 and its mapping E11: the default is "Sales' rights on every job" plus approving and returning quotes, assigning jobs and signing readiness), with A14's record "canvasses as Sales do". The spec cites both and says this is a reading. Carson to confirm or narrow it.
- Come back's dot colour `#3F5E8C`.
- W10 (a lead keeps the storm day it was started from) is not built; it waits for the first task that files a lead from a door.

### Checks (2026-12-10)

- `npm run typecheck`: passed.
- `npx vitest run tests/unit/canvass.test.ts`: 11 passed.
- `npx vitest run --config vitest.integration.config.ts tests/integration/a42-canvass.test.ts tests/integration/mx4-canvass.test.ts`, on a fresh database with PostGIS: 15 passed.
- `npm run words:check`: ok, 5359 keys in each language.
