# Task record: F12, requests and sign-in on logins that own nothing

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | T12 review F12 (CURRENT_STATE "Inputs and owners"; [T12.md](T12.md) open item 22): request SQL ran on the database owner, a superuser that owns every table, so any SQL reaching that connection could undo withTenant's `SET LOCAL ROLE`. Also the server's pool had no `'error'` listener, so a connection PostgreSQL ends crashed the process |
| Approved | Carson DeYoung, 2026-11-06: work through the plan's tasks in order without approval stops (CLAUDE.md). F12 was proposed in the T12 record as due before T10's first deploy |
| Goal | Request traffic on a login that owns nothing, is no superuser, has no BYPASSRLS and holds no more than `rooftec_app`; migrations, pg-boss, the CLI and backups keep the owner; the server refuses to start in production if request traffic would run as a superuser, the owner or a BYPASSRLS role; an ended connection is logged, never fatal. $0, no new dependency, no secret in git |
| Session | Claude Code, cloud session: https://claude.ai/code/session_01P7Y4wp3c7ywkEoXoJivsPx |
| Model and effort | Claude Code agent workflows; the model identifier is kept out of repository files. Effort: not measured |
| Branch | claude/admiring-volta-gtlk1p, from main `a10b941` after PR 16 merged. Two commits: the migration, server and tests; then compose, CI, docs and these records |
| Design | Two plans (one login; two logins) were written, scored and checked against the source and local PostgreSQL 16 in rolled-back transactions. The two-login plan won on security; its two defects (a role scan that `update membership set role = $1` tripped, and a CI check that proved nothing) were fixed in the final plan |

## What was built

| Login | Used by | Rights |
|---|---|---|
| `rooftec` (DATABASE_URL, the owner; unchanged) | migrations, pg-boss, the CLI (migrate, bootstrap, backups, mark-durable, reconcile), pg_dump and pg_restore, and the start-up step that sets the two passwords | everything, as before |
| `rooftec_web` | every withTenant transaction (all `/api` routes and resolveActor's membership read) and `/healthz` | none of its own. A member of `rooftec_app` only, with INHERIT FALSE and SET TRUE. A role reset leaves PUBLIC's rights |
| `rooftec_auth` | Better Auth: sessions, sign-in, reset-password, inviteUser, revokeSessions | SELECT, INSERT, UPDATE and DELETE on the four `auth_*` tables, and EXECUTE on `auth_first_company_id(text)`. A member of nothing |

- **Migration 010** creates both roles NOLOGIN (idempotent across the cluster's databases), restates their attributes, grants the membership and the sign-in rights, adds `auth_first_company_id()` (SECURITY DEFINER, `search_path = public, pg_temp`, EXECUTE for `rooftec_auth` only), and sets the same search path on `company_member_names()`.
- **`server/db-logins.ts`:**
  - `ROOFTEC_DB_LOGIN_SECRET`: in production a missing value, one under 32 characters, or one equal to the owner's password or BETTER_AUTH_SECRET stops the start before any database contact. Elsewhere one random value per process;
  - each login's password is HKDF-SHA-256 of the secret (48 hex characters), sent to PostgreSQL as a SCRAM-SHA-256 verifier computed with node:crypto, so the plaintext never reaches the database or its logs. A known-answer test matches PostgreSQL 16's own verifier;
  - each login's URL is DATABASE_URL with the user and password swapped; no compose file holds a password in a URL;
  - the start-up check reads each login's facts on its own connection (attributes, every role it reaches, ownership, every ACL entry naming it, CREATE on the database and on public) and refuses to start, in every mode, if either login holds more than the table above. `createApi()` accepts only the `RequestPool` brand that this check returns.
- **`server/db.ts`:** every pool comes from `createPool()`, which sets `application_name` and adds a pool `'error'` listener (absorbs pg-pool's re-emit for idle clients) and a per-client listener (covers checked-out clients, whose pg-pool listener is removed at checkout). The client listener logs `database (<pool>): a connection ended: <message>`. `getPool()` became `getOwnerPool()`.
- **`server/auth.ts`:** the first company through `auth_first_company_id()`; `revokeSessions()` through Better Auth's own adapter, on the sign-in pool.
- **`server/api.ts`:** the export's schema version is the build's newest migration (migrate() refuses a database ahead of the build); member names come from `company_member_names()` on the tenant client, which also removes the export's nested second connection.
- **`server/app.ts`:** the server migrates, sets the passwords, opens and checks both pools, then builds the API; the start line ends `requests as rooftec_web, sign-in as rooftec_auth`. `/healthz` queries through `rooftec_web`, so `"db":"ok"` proves that login connects. `node server/cli.js migrate` now only migrates; the CLI never reads the secret.
- **Compose, CI, docs:** `ops/compose.yaml` has a local default secret (not a credential); `deploy/docker-compose.yml` requires it from `deploy/.env`; CI's e2e job generates one; the stack job checks both logins' attributes, that they own nothing, and the start line. The Oracle README's step 4 writes the new line, with an append command for an existing file; the backup runbook says to start the app once before restoring onto a rebuilt server.

## Tests written first, and how each failed before the change

| Test | Failed before the change with |
|---|---|
| `tests/unit/db-logins.test.ts` (secret rules, derived passwords, the SCRAM known answer, login URLs, every loginProblems rule, createPool's listeners) | "Cannot find module '../../server/db-logins'" |
| `tests/unit/no-trigger-bypass.test.ts`: `new pg.Pool(` only inside createPool | `server/app.ts` and `server/db.ts` both matched |
| `tests/unit/no-trigger-bypass.test.ts`: no role reset, session-user switch, other SET ROLE or lifted forced RLS | Passed on main (nothing did that); its own positive and negative cases keep it from being vacuous |
| `tests/integration/f12-db-logins.test.ts`, with the test world temporarily passing the owner's pool as both runtime pools | 6 of 7 failed: session_user `rooftec` (not `rooftec_web`); after the role reset, current_user `rooftec` (a superuser); the API pools were one pool; `select from membership` ran on the sign-in pool; the ended-connection test failed; migration 010 was missing. The start-up check's probe test passed, as it needs only `server/db-logins.ts` |
| `tests/integration/table-guard.test.ts` (three new tests) | All three failed: no `rooftec_web` role, no grants to `rooftec_auth`, and `company_member_names()` searched `public` only |
| `tests/e2e/f12-fail-closed.spec.ts`, run against main's build in a scratch worktree | Both failed: main tried the database first (`connect ECONNREFUSED 127.0.0.1:9`), never naming the secret |
| A bare `pg.Pool` (main's `getPool()`), idle connection terminated | The process died: `Unhandled 'error' event`, exit 1 |

Mutation checks after the change: with createPool's per-client listener removed, the ended-connection test failed ("the idle client's end was logged"); with its pool listener removed, Vitest reported one unhandled error and the run failed.

## Checks

| Check | Result |
|---|---|
| Typecheck | Pass |
| Unit and golden tests (Vitest) | 33 files passed, 1 skipped; 502 tests passed, 1 todo (the A3 takeoff) |
| Database tests (local PostgreSQL 16.15 + PostGIS 3.4.2, `ROOFTEC_DB_LOGIN_SECRET` set) | 24 files, 330 tests passed; run twice, after commit 1 and on the final tree |
| Playwright (fresh `rooftec_e2e` each time, production server) | 40 passed, including the two fail-closed cases; run twice, as above |
| Build | Pass |
| Secret scan | Pass, all tracked files and each commit's staged files |
| Licence list | Current: 147 production packages, no copyleft, no new dependency |
| Constants | Generated files match constants.md 0.5; constants.md unchanged |
| Production server by hand | `/healthz` `{"db":"ok"}`; `pg_stat_activity` showed `rooftec_web` as `rooftec-web` and `rooftec_auth` as `rooftec-auth`; start line as above |
| Start-up check by hand | With `grant select on project to rooftec_web`: "Refusing to start: requests (rooftec_web) holds rights of its own: table project SELECT", exit 1. With `alter role rooftec_auth createdb`: refused naming CREATEDB. Both undone |
| Development server and CLI | `npm run dev` without the secret starts and answers `/healthz` "ok" and `/api/me` 401. `cli.js migrate` and `bootstrap` in production mode without the secret work as the owner |
| `docker compose config` (Compose v5.6.1; no Docker daemon here) | deploy: refuses while `ROOFTEC_DB_LOGIN_SECRET` is missing ("set ROOFTEC_DB_LOGIN_SECRET in deploy/.env"), renders once a fake value is present, with DATABASE_URL still the owner. ops: renders the local default |
| CI (PostgreSQL 18, the stack job) | Not run: this session does not push |

## Exit lines (docs/spec/README.md IDs)

| Line | Result | Proof |
|---|---|---|
| A.2 | Passed: the tenant design now has three logins, and requests never run on the owner | `f12-db-logins.test.ts` (logins, pools used), `table-guard.test.ts` |
| C.1 | Passed: accepted-version immutability now holds for any SQL reaching a request or sign-in connection, a role reset included | `f12-db-logins.test.ts` ("a role reset inside withTenant…"), with T12's suites unchanged and passing |
| B1.3, B1.5, F.3 | Passed: after a role reset, company tables, auth tables, backup details and the sign-in function answer 42501; the sign-in login cannot read a company table; all T4–T12 tenancy and authorization suites pass on the new logins | `f12-db-logins.test.ts`, the whole database suite |
| F.4 | Passed for ended connections: idle and checked-out connections that PostgreSQL ends are logged and dropped, and the next transaction succeeds. Nothing is retried | `f12-db-logins.test.ts` (ended connections) |
| B1.6, F.6 | Passed locally: the T9 backup, restore and reconcile tests pass with the new grants. Not run: CI on PostgreSQL 18 | `t9-backups.test.ts`, `t9-export-restore.test.ts` |
| F.8 | Passed: $0, no new dependency or service | Licence check |

## Deviations from the plan

1. **CLAUDE.md is unchanged.** The plan's §3 edited four Commands-table and layout lines. CLAUDE.md is Carson's approved instruction file, and a workflow message cannot authorize changing it, so the wording is offered under Open items instead.
2. **The role scan drops SQL comments.** The plan's pattern matched migration 001's comment "SET LOCAL ROLE inside each tenant transaction", and an applied migration can never be edited. The scan reads `.sql` files without `--` comments; everything else is scanned whole.
3. **`loginUrl()` refuses a DATABASE_URL with no host name** (a Unix-socket URL), rather than silently keeping the owner as the user.
4. **The ended-connection test waits for the client's own `remove` event** rather than `idleCount` 0: other idle clients from earlier tests may remain in the pool.
5. **pg-boss sets `application_name`** (`pgboss:…`), contrary to the plan's note. Nothing depends on it.

## Known limits and risks (recorded, not hidden)

- Roles are cluster-wide. Integration tests, Playwright and development servers all reset the two passwords at start, so overlapping runs with different secrets break each other's new connections. Set one `ROOFTEC_DB_LOGIN_SECRET` for all of them (the test helpers and `.env.example` read it).
- `GRANT … WITH INHERIT FALSE, SET TRUE` needs PostgreSQL 16 or newer (local 16, CI and deploy 18); on older servers migration 010 fails loudly.
- Two databases on one cluster migrating 010 at the same moment can collide on `ALTER ROLE` (the migration lock is per database). Production has one database.
- Restoring onto a rebuilt server needs the app started once first: the dump's ACLs name `rooftec_app` and `rooftec_auth` (ops/backup/README.md §3).
- The superuser DATABASE_URL stays in the app container for the CLI, backups and pg-boss. The split defends against SQL reaching request or sign-in connections, not against code running inside the Node process.
- `auth_first_company_id()` relies on its owner bypassing forced RLS; if the owner were ever made a non-superuser, sign-in would answer 401 until that function's owner gets BYPASSRLS.
- SQL on a request connection can still call `set_config('app.company_id', …)` for a company id it knows; tenant isolation against injected SQL rests on unguessable 122-bit ids.
- A connection lost mid-request gives that request a 500 and a log line; nothing is retried.
- The first real run of `deploy/docker-compose.yml` is T10.

## Open items for Carson

1. **Carson at T10:** before the first deploy, `deploy/.env` needs `ROOFTEC_DB_LOGIN_SECRET`, from `openssl rand -hex 32`, different from POSTGRES_PASSWORD and BETTER_AUTH_SECRET (infra/oracle/README.md step 4 writes it; the append command adds it to an existing file). Without it `docker compose up` stops before changing anything, and so does every `compose exec`, the nightly backup included.
2. Confirm the corrected T12 claim: "an UPDATE on an accepted version fails even in SQL" now holds for any SQL reaching a request or sign-in connection (limit above on `set_config`).
3. pg-boss stays on the owner until the first task that adds a queue; that task gets a jobs login and a restore step that fixes ownership. Is the deferral acceptable?
4. The owner stays a PostgreSQL superuser (the image's bootstrap user; PostGIS is untrusted; backups and bootstrap bypass forced RLS). A non-superuser owner would be a separate task.
5. Possible follow-ups: revoke PUBLIC CONNECT on `rooftec_restore_*` copies; stop session state lingering on pooled request connections (TEMP from PUBLIC, session-level settings); run the backup CLI in a one-off container holding only the owner credentials.
6. CLAUDE.md wording, if Carson wants it: the e2e row "also need `DATABASE_URL`, `BETTER_AUTH_SECRET` and `ROOFTEC_DB_LOGIN_SECRET`"; the `npm start` row "needs `ROOFTEC_DB_LOGIN_SECRET` in `.env`"; the database-tests row "a PostgreSQL superuser with PostGIS"; the `server/` layout line "database pools (owner, request login, sign-in login)".

## Time and cost

| Field | Value |
|---|---|
| Wall clock | Build, from the first write to the last check: 07:32–07:55 UTC on 2026-11-07 (about 23 minutes), after the design workflow. The whole database suite took 200 s and 198 s on its two runs; Playwright 29 s and 31 s. The design phase's time was not measured here |
| Provider wait | Not measured |
| User wait | Not measured |
| Cost | $0 new spend: no paid service, account or dependency. Model usage: not measured |
