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
  - the start-up check reads each login's facts on its own connection (attributes, every role it reaches, ownership of relations, functions, schemas, types, large objects and the database, the ACL entries naming it on relations, columns, functions, schemas, the database, types and large objects, CREATE on the database and on public; since the review also what PUBLIC holds, parameter privileges and role settings) and refuses to start, in every mode, if either login holds more than the table above. `createApi()` accepts only the `RequestPool` brand that this check returns.
- **`server/db.ts`:** every pool comes from `createPool()`, which sets `application_name` and adds a pool `'error'` listener (absorbs pg-pool's re-emit for idle clients) and a per-client listener (covers checked-out clients, whose pg-pool listener is removed at checkout). The client listener logs `database (<pool>): a connection ended: <message>`. `getPool()` became `getOwnerPool()`.
- **`server/auth.ts`:** the first company through `auth_first_company_id()`; `revokeSessions()` through Better Auth's own adapter, on the sign-in pool.
- **`server/api.ts`:** member names come from `company_member_names()` on the tenant client, which also removes the export's nested second connection. The export's schema version was the build's newest migration; the review put it back on the database's own (`schema_version()`, migration 011).
- **`server/app.ts`** (since the review through `server/runtime.ts`, which the test worlds share): the server migrates, sets the passwords, opens and checks both pools, then builds the API; the start line ends `requests as rooftec_web, sign-in as rooftec_auth`. `/healthz` queries through `rooftec_web`, so `"db":"ok"` proves that login connects. `node server/cli.js migrate` now only migrates; the CLI never reads the secret.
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


## F12 review fixes (2026-11-07)

A review of the two commits above found eight confirmed and seven low findings. Each confirmed one was fixed with a test that failed first; each low one was reproduced first. The new tests are in `tests/integration/f12-review.test.ts` (one world, 9 tests) unless named.

| Finding | Verdict | Fix | Test, and how it failed before the fix |
|---|---|---|---|
| escape-1 (high): request SQL could overwrite `app.user_id`; `company_member_names()` lists every member's id; so a Crew member's request SQL could void, approve or accept as the Owner/Admin, with a forged audit actor | Confirmed, reproduced | Migration 011: withTenant signs `company|pid|transaction start|user` with HMAC-SHA-256 under `tenant_key`, a key only the owner reads; `app_company_id()` and `app_user_id()` go through `app_tenant_context()`, which refuses (42501) a context that does not match. Unsigned settings are trusted only on the owner's own sessions. Every tenant policy reads the company once per statement. A membership is added or changed only by an active Owner/Admin (`membership_guard`), and an audit row's actor must be `app_user_id()` (`audit_event_actor`) | "request SQL cannot take another member's identity or another company": before, all nine attacks in it ran ("no error"): voiding as the Owner/Admin, reading as them, reading company B (alone and with its Owner/Admin's id), a cleared tag, a tag replayed from the Owner/Admin's own transaction, self-promotion to Owner/Admin, adding an Owner/Admin member and a forged audit row. Now all nine answer 42501 and the draft, the audit count and the membership are unchanged. A second test shows the Owner/Admin's own requests still manage members, and the owner's own sessions stay trusted |
| escape-2 (medium): a DATABASE_URL the URL parser rejects (host in the query) printed the owner's URL, password included, after the migrations had run | Confirmed | `parseDatabaseUrl()` drops the parser's error and names the variable only; production checks DATABASE_URL in `loginSecretFromEnv()`, before any database contact; the login URLs are built before the passwords change; `app.ts`'s restore-check URL uses the same parser | `tests/unit/db-logins.test.ts`: before, `inspect(error)` held the password (`TypeError: Invalid URL … input: …`) and `parseDatabaseUrl` did not exist. `tests/e2e/f12-fail-closed.spec.ts` gains the production case (not run against the old build) |
| escape-3 (medium): the check never read grants to PUBLIC, so a SECURITY DEFINER function at the default EXECUTE-to-PUBLIC, or a table granted to PUBLIC, passed both logins | Confirmed | New fact `publicRights`: table, column and large-object rights to PUBLIC (PostGIS's own SELECT on its reference tables apart), EXECUTE on a SECURITY DEFINER function (defaults included), CREATE on a schema, database rights beyond CONNECT and TEMPORARY. `table-guard.test.ts` also checks that PUBLIC may run no SECURITY DEFINER function in public | The facts test: before, the definer function and `grant select on company to public` left both logins with no problem (`expected '' to match /PUBLIC…/`) |
| escape-4 (medium): after a role reset a login could ALTER ROLE itself (settings, password); a 1 ms statement_timeout survived restarts and made the start-up check refuse | Confirmed, reproduced (the start refused with "canceling statement due to statement timeout") | `prepareLogins()` (was `setLoginPasswords()`) clears each login's role settings in every database and restores a changed password at every start, logging what it cleared; new fact `settings` refuses any left | "at start, the owner clears the logins' own settings…": before, `openRuntimePools` refused: "sign-in (rooftec_auth) could not connect or read its rights: canceling statement due to statement timeout" |
| tests-1 (high): nothing made `openRuntimePools()` itself refuse | Confirmed | Test only | "openRuntimePools refuses to start, and ends both pools": with the refusal switched off (`if (false && problems.length)`) it fails |
| tests-2 (medium): Better Auth or `/healthz` could go back to the owner with every suite green | Confirmed | `server/runtime.ts` builds the API, Better Auth and the health check; `app.ts` and the test worlds both use it. `tests/e2e/f12-wiring.spec.ts` reads `pg_stat_activity` on the production server; CI's stack job does the same | Mutations: Better Auth on the owner in `runtime.ts`, the health check on the owner in `runtime.ts` (both killed by the integration test), and `/healthz` on the owner in `app.ts` (killed by the Playwright spec: "rooftec/rooftec-owner" ran the health check) |
| tests-3 (medium): most branches of the facts query had no database test | Confirmed | Test only: CREATE on the database and on public, another login reached, schema, database, type and function grants, and ownership of a function, schema, type and the database, one at a time | Mutations M2–M7 (each branch switched off) all killed |
| tests-4 (medium): two starts at once failed with "tuple concurrently updated" | Confirmed, reproduced (6 of 12 starts failed) | `prepareLogins()` runs in one transaction under `lock table pg_catalog.pg_authid in share row exclusive mode` (pg_authid is cluster-wide, so the lock is too) and skips a password whose stored SCRAM verifier already matches | "two starts at once…" (6 rounds, a fresh secret each, so both starts change both passwords): before, `['tuple concurrently updated', …]`; with the lock removed it fails again |
| escape-5 (low): parameter privileges and large objects were not read | Real, reproduced | New fact `parameters` (GRANT SET or ALTER SYSTEM ON PARAMETER to the login, a role it reaches, or PUBLIC); `owns` includes large objects; at start the owner takes over large objects a login made, logged | Facts and start-up tests; before, both passed unseen |
| ops-1 (low): `.env.example` said `.env` stops tests resetting the logins; neither runner reads `.env` | Real | `.env.example` says to export the value in the shell; so does `vitest.integration.config.ts` | Wording |
| ops-2 (low): CLAUDE.md's e2e row led to a refused start | Real | `playwright.config.ts` makes a secret for the run when none is set, so the documented variables work again (checked: smoke and wiring specs pass with only `DATABASE_URL`, `BETTER_AUTH_URL` and `BETTER_AUTH_SECRET`). CLAUDE.md is unchanged; see open item 6 | By hand |
| ops-3 (low): the restore runbook said the dump's grants name `rooftec_web` | Real (a dump names `rooftec_app` and `rooftec_auth` only) | Wording fixed | Wording |
| tests-5 (low): the export's schema version came from the build, so T9's assertion compared `listMigrations()` with itself | Real | `schema_version()` (SECURITY DEFINER, `rooftec_app` only) reads `schema_migrations`; the export uses it | "the export's manifest reports the database's schema version": with the newest row deleted, the build's version would be reported |
| tests-6 (low): revokeSessions' company scope was untested | Real (behavior right, test missing) | Test only | With the company clause removed (M14) it fails |
| tests-7 (low): the role scan missed `set_config('role', …)` and quoted names | Real | The scan catches `set_config('role'…)`, `set_config('session_authorization'…)` and quoted role names | Before, `select set_config('role', 'rooftec', true)` was not flagged |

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
| **After the review fixes** | |
| Typecheck, build | Pass |
| Unit and golden tests | 33 files passed, 1 skipped; 510 tests passed, 1 todo |
| Database tests (same server and secret) | 25 files, 341 tests passed in 213 s; run twice more: once 340 passed and 1 failed (`t11-measurements`, "adds nothing to the crew job view": a random UUID in the response held "1240", which the test's pattern forbids; it predates F12, see open item 8), then on the final tree 341 passed in 209 s |
| Playwright (fresh `rooftec_e2e`, production server) | 42 passed in 30 s, twice (the second on the final tree), including the wiring spec and the three fail-closed cases. With only `DATABASE_URL`, `BETTER_AUTH_URL` and `BETTER_AUTH_SECRET` set (CLAUDE.md's row), the smoke and wiring specs pass |
| Mutations (each in a scratch copy, then undone) | 14 run, 14 killed (13 against the review's database tests, 1 against the Playwright wiring spec): the refusal off; Better Auth, the health check (runtime.ts) and `/healthz` (app.ts) on the owner; each facts branch (CREATE on the database, on public, other logins, schema grants, database grants, non-relation ownership, PUBLIC's rights); the `pg_authid` lock; the settings reset; revokeSessions' company clause |
| Secret scan, licence list, constants | Pass; 147 production packages, no copyleft, no new dependency; constants.md unchanged |
| Cluster left clean | No role settings, probe roles or test databases left by these runs (`pg_db_role_setting` empty) |
| CI | Not run: this session does not push. The stack job's new step (which login ran the health check and a sign-in) first runs there |

## Exit lines (docs/spec/README.md IDs)

| Line | Result | Proof |
|---|---|---|
| A.2 | Passed: the tenant design now has three logins, requests never run on the owner, and (review) the tenant context request SQL acts under is signed, so it can be neither another member nor another company | `f12-db-logins.test.ts` (logins, pools used), `f12-review.test.ts`, `table-guard.test.ts` |
| C.1 | Passed: accepted-version immutability, and (review) the Owner/Admin-only void, approve and accept checks, now hold for any SQL reaching a request or sign-in connection, a role reset or an overwritten setting included | `f12-db-logins.test.ts` ("a role reset inside withTenant…"), `f12-review.test.ts` (escape-1), with T12's suites unchanged and passing |
| B1.3, B1.5, F.3 | Passed: after a role reset, company tables, auth tables, backup details and the sign-in function answer 42501; the sign-in login cannot read a company table; all T4–T12 tenancy and authorization suites pass on the new logins | `f12-db-logins.test.ts`, the whole database suite |
| F.4 | Passed for ended connections: idle and checked-out connections that PostgreSQL ends are logged and dropped, and the next transaction succeeds. Nothing is retried | `f12-db-logins.test.ts` (ended connections) |
| B1.6, F.6 | Passed locally: the T9 backup, restore and reconcile tests pass with the new grants and migration 011 (a restore carries `tenant_key`); the export reports the database's schema version again. Not run: CI on PostgreSQL 18 | `t9-backups.test.ts`, `t9-export-restore.test.ts`, `f12-review.test.ts` (tests-5) |
| F.8 | Passed: $0, no new dependency or service | Licence check |

## Deviations from the plan

1. **CLAUDE.md is unchanged.** The plan's §3 edited four Commands-table and layout lines. CLAUDE.md is Carson's approved instruction file, and a workflow message cannot authorize changing it, so the wording is offered under Open items instead.
2. **The role scan drops SQL comments.** The plan's pattern matched migration 001's comment "SET LOCAL ROLE inside each tenant transaction", and an applied migration can never be edited. The scan reads `.sql` files without `--` comments; everything else is scanned whole.
3. **`loginUrl()` refuses a DATABASE_URL with no host name** (a Unix-socket URL), rather than silently keeping the owner as the user.
4. **The ended-connection test waits for the client's own `remove` event** rather than `idleCount` 0: other idle clients from earlier tests may remain in the pool.
5. **pg-boss sets `application_name`** (`pgboss:…`), contrary to the plan's note. Nothing depends on it.
6. **Review: the escape-1 fix reaches past the actor.** The finding named `app.user_id`; the fix signs the company too (closing the earlier limit on `set_config('app.company_id', …)`), rewrites every tenant policy to read the company once per statement, and adds two checks in SQL (memberships, audit actors), because the role checks rest on membership rows and rooftec_app could write those and audit rows directly. The membership check enforces permissions.md's existing rule (member management is Owner/Admin only); no product rule changed.
7. **Review: CLAUDE.md is still unchanged** (ops-2). Playwright now makes a secret for its run, so CLAUDE.md's e2e row works as written; the other wording stays an open item.

## Known limits and risks (recorded, not hidden)

- Roles are cluster-wide. Integration tests, Playwright and development servers all reset the two passwords at start, so overlapping runs with different secrets break each other's new connections. Set one `ROOFTEC_DB_LOGIN_SECRET` for all of them (the test helpers and `.env.example` read it).
- `GRANT … WITH INHERIT FALSE, SET TRUE` needs PostgreSQL 16 or newer (local 16, CI and deploy 18); on older servers migration 010 fails loudly.
- Two databases on one cluster migrating 010 at the same moment can collide on `ALTER ROLE` (the migration lock is per database). Production has one database. Starts no longer collide (the review's `pg_authid` lock).
- Restoring onto a rebuilt server needs the app started once first: the dump's ACLs name `rooftec_app` and `rooftec_auth` (ops/backup/README.md §3).
- The superuser DATABASE_URL stays in the app container for the CLI, backups and pg-boss. The split defends against SQL reaching request or sign-in connections, not against code running inside the Node process.
- `auth_first_company_id()` relies on its owner bypassing forced RLS; if the owner were ever made a non-superuser, sign-in would answer 401 until that function's owner gets BYPASSRLS.
- Since the review, SQL on a request connection can no longer name another company or member: the context is signed per transaction. It can still do, inside its own company and as its own user, anything `rooftec_app`'s grants allow that no trigger checks by role (for example rename the company or edit a project, which authorize() limits by role). The checks in SQL by role are the quote lifecycle (009) and memberships (011).
- A login can still change its own password or role settings (any PostgreSQL login can). It lasts until the next start, which restores the password, clears the settings and logs it; meanwhile new connections can fail.
- Session state can still linger on a pooled request connection (a session-level setting, a temporary table); see open item 5.
- `tenant_key` is in every backup (like every other row). Whoever holds a backup holds all the data anyway; the key only lets request SQL forge a context, which needs a live request connection.
- A connection lost mid-request gives that request a 500 and a log line; nothing is retried.
- The first real run of `deploy/docker-compose.yml` is T10.

## Open items for Carson

1. **Carson at T10:** before the first deploy, `deploy/.env` needs `ROOFTEC_DB_LOGIN_SECRET`, from `openssl rand -hex 32`, different from POSTGRES_PASSWORD and BETTER_AUTH_SECRET (infra/oracle/README.md step 4 writes it; the append command adds it to an existing file). Without it `docker compose up` stops before changing anything, and so does every `compose exec`, the nightly backup included.
2. Confirm the corrected T12 claim: "an UPDATE on an accepted version fails even in SQL" now holds for any SQL reaching a request or sign-in connection, and so do the Owner/Admin-only quote checks (the review's signed context). What request SQL can still do inside its own company is in the limits above.
3. pg-boss stays on the owner until the first task that adds a queue; that task gets a jobs login and a restore step that fixes ownership. Is the deferral acceptable?
4. The owner stays a PostgreSQL superuser (the image's bootstrap user; PostGIS is untrusted; backups and bootstrap bypass forced RLS). A non-superuser owner would be a separate task.
5. Possible follow-ups: revoke PUBLIC CONNECT on `rooftec_restore_*` copies; stop session state lingering on pooled request connections (TEMP from PUBLIC, session-level settings); run the backup CLI in a one-off container holding only the owner credentials.
6. CLAUDE.md wording, if Carson wants it (ops-2 in the review; CLAUDE.md is his file, so this session leaves it as it is): the `npm start` row "needs `ROOFTEC_DB_LOGIN_SECRET` in `.env`"; the database-tests row "a PostgreSQL superuser with PostGIS" (migration 001's `create extension postgis` needs one unless PostGIS is already installed; migration 010's cluster-wide roles need one too); the `server/` layout line "database pools (owner, request login, sign-in login) and the runtime they serve (`server/runtime.ts`)". The e2e row works as written again: Playwright makes a secret for its run when none is set.
7. Review, for Carson to know: migration 011 enforces in SQL two rules permissions.md already states (only an Owner/Admin manages members; an audit row names who acted). If a later role (for example an office manager) should manage members, the check in `membership_guard()` changes with it.
8. A pre-existing flaky test, not changed here: `tests/integration/t11-measurements.test.ts` ("adds nothing to the crew job view") forbids `1240` anywhere in the crew job JSON, ids included, so a random UUID containing it fails the run (seen once in three runs here). It can fail CI by chance; a follow-up should drop ids before matching.

## Time and cost

| Field | Value |
|---|---|
| Wall clock | Build, from the first write to the last check: 07:32–07:55 UTC on 2026-11-07 (about 23 minutes), after the design workflow. Review fixes: about 09:10–09:45 UTC (the first red test run 09:14), including three database-suite runs of 213 s, 205 s and 209 s, two Playwright runs of 30 s, and 14 mutation runs. The whole database suite took 200 s and 198 s on its two runs; Playwright 29 s and 31 s. The whole workflow (map, two designs and a judge, build with an independent check, a review with 3 finders and 10 reproducers, the fixes and a final recheck) ran 06:48–09:55 UTC: 11,238,851 ms, 20 agents, 832 tool calls |
| Provider wait | Not measured |
| User wait | Not measured |
| Cost | $0 new spend: no paid service, account or dependency. Model usage: 4,004,833 tokens across the workflow's 20 agents (the main session's own tokens not measured); its dollar cost not measured |
