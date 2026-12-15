# Task record: owner 9, sign-in lockout

This is the G7 record. It holds measured values only; anything not measured says so.

| Field | Value |
|---|---|
| Task | Owner lane 9: a failed sign-in limit for the Owner's private app (A24's held-back lockout, open-items "Other items"). Brief: [docs/briefs/owner9-sign-in-lockout.md](../briefs/owner9-sign-in-lockout.md). |
| Approved | Carson DeYoung, 2026-12-14, under the owner-only direction to finish blocked features with the recommended choice. The coordinator started this lane on 2026-12-15. |
| Tier | L (auth and a migration). It ran through the mission skill with the advisor's plan gate. Ticket A (server) and ticket B (client, page, e2e) each had a builder. A reviewer found 0 blockers, 2 should-fix and 3 nits, and a fixer round fixed both should-fix items. The checker ran the final checks. |
| Goal | Pause sign-in after repeated wrong passwords, per email and per client address, with a doubling wait to a cap, reset on success. The Owner can clear it, and the lock reveals nothing about which accounts exist. |
| Branch | `claude/owner9-sign-in-lockout`, pull request 268. |
| Migration | 270 (block 270-279). |
| Files | Migration `db/migrations/270_sign_in_lock.sql`. Domain: `packages/domain/src/sign-in-lock.ts`, `server.ts`, generated constants. Server: `server/sign-in-lock.ts`, `auth.ts`, `api.ts`, `app.ts`, `authorize.ts`, `cli.js`, `db-logins.ts`. App: `app/paper/signin-live.ts`, `signin.ts`, `sign-in-locks-live.ts`, `app/pages/account/SignInLocksPage.tsx`, `app/routes/account-sign-in-locks.tsx`, `routes.ts`, `routes/settings.tsx`. Tests: `tests/unit/sign-in-lock.test.ts`, `owner9-signin-locked.test.ts`, `tests/integration/owner9-sign-in-lock.test.ts`, `tests/e2e/owner9-sign-in-lockout.spec.ts`, `addresses.ts`, plus updates to `table-guard`, `db-logins`, `authorize`, `access` and `a1a-records`. Docs: constants.md (LCK-1 to LCK-5), permissions.md (`signin.locks`), open-items.md, CURRENT_STATE.md, `infra/aws/README.md`, the change note. |
| Effort | Not measured |
| Wall clock | Not measured |
| Provider wait, user wait | Not measured |
| Cost | $0 new spend. CI billed minutes: not measured. |

## Checks and defects
- **Local, at `bf82358`** (after merging main), on PostgreSQL 16 with PostGIS 3.4:
  - `npm run typecheck` is clean.
  - `npm test`: 350 files and 6,331 tests passed (1 expected fail, 5 skipped, 1 todo, as on main).
  - `constants:check`, `words:check`, `secrets:check` and `licenses:check` pass.
  - Integration: 9 files and 95 tests pass. They are `owner9-sign-in-lock` (20), `table-guard`, `a24-sign-in`, `two-factor`, `owner-only`, `profile-sign-in`, `t4-auth-audit-tenancy` and the `f12` login checks.
  - Playwright, `owner9-sign-in-lockout`: 1 passed, against a fresh database with the CI-style server on port 3100.
- **Defects found by review and fixed.**
  - A burst of parallel wrong passwords could all be checked before the fifth one started the lock. Each try is now reserved before the password check. The test sends 12 parallel tries and gets exactly 5 answered 401 and 7 answered 429.
  - The set-password hooks could refuse or break a reset if the lock store erred. They now log and carry on, and this is tested.
  - The secret scan flagged three synthetic wrong passwords in the e2e spec. They are marked as allowed.
- **Reviewer nits, not changed and recorded here.**
  - Lock-start audit rows can grow under a large botnet with rotating emails, at 5 failures per row.
  - Clients behind one NAT64 /64 share an address key.
  - A right password from an address resets that address's count. Only the Owner has a working password.
- **Re-review** of the fix round and of ticket B. No blocker. It raised two should-fix items, both fixed in `c6ad281`:
  - A lock-store error after a right password could turn the answer into a 500. It is now logged instead.
  - The audit-trigger exemption is narrowed to `table_name = 'auth_sign_in_lock'`.
  - A page nit is also fixed: the note shows even when the re-read fails.
  - After the fix, integration (owner9, t4, a24, two-factor) passes 55 of 55.
  - The re-review found no e2e flake risk from the count-before-check rule. Each spec has its own Owner email, tests within a spec run in order, and no spec signs in in parallel.
- **CLI smoke from the production build**, on a fresh database: `clear-sign-in-locks --email` exits 0 and removes that email's lock and the address locks. A bare `--email` exits 2. No flag clears everything.
- **CI on `cbf2d2f`.** Every pull-request job passed:
  - Node 26 checks;
  - Playwright and the sample smoke;
  - integration, 3 of 3 shards on PostgreSQL 18;
  - pixel gate, 2 of 2 shards;
  - canvas checks, 4 of 4 shards;
  - OpenTofu.
  The final head, after the next main merge, is on the pull request. The PR is marked ready only on a green head.
- **Done gate.** The advisor asked for four things before ready, and all are done: CI on the current head, a re-review of the code that ships, a CLI smoke, and a PR body that names the shared trigger change.

## Exit lines
- G11 (sign-in hardening): passed for the failed-try limit. The values are provisional for Carson.
- F.8 ($0 new spend): passed.
