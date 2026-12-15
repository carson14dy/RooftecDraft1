# Brief: owner 9, sign-in lockout for the Owner's private app

Project: Rooftec
Tier guess: L (auth, a migration)
Skill stack (DYT Brain, Skill stacks): Feature build

## Goal
Repeated wrong passwords stop working for a while. After 5 straight failed sign-ins for one email (or 10 from one client address), sign-in for that email (or address) is paused for a short time that doubles with each new lock up to a cap. A right password resets the counts. The Owner sees and clears locks from a page linked below Settings, and can clear them from the server's command line when locked out.

## Why
Carson, 2026-12-14: the app is a private app for him alone, on the public internet. A24 found that `server/auth.ts` has no failed sign-in limit (docs/plan/open-items.md, "Other items"). Better Auth's own rate limit (3 tries per address per 10 seconds, production only) slows guessing but never stops it. Carson, 2026-12-14: build with the recommended option; he may change it later.

## Scope
- In:
  - Migration `db/migrations/270_sign_in_lock.sql` (this lane's block is 270-279).
  - A pure lock schedule in `packages/domain`, values in constants.md, the hooks in `server/auth.ts`, a small server module, an Owner-only API, a page below Settings, a CLI command, the sign-in page's new message, and tests at the unit, database and end-to-end levels.
- Out:
  - The two-factor routes (`/two-factor/*`), which keep the plugin's own lock.
  - `/reset-password`, which is never refused.
  - Better Auth's own rate limit, which stays as it is.
  - The generated SignIn board, the sample build and any pixel reference.
  - Anything that serves only another role.

## Design (settled at the plan gate)
1. **Keys.**
   - **Account key:** the submitted email, trimmed and lower-cased, as `sha256("account:" + email)` hex. It is computed for every submitted email, so an unknown email is counted and locked exactly like a real one: same status, code, message and Retry-After. The lock must never reveal whether an account exists.
   - **Address key:** `sha256("address:" + ip)`. The address is the first `X-Forwarded-For` value when it is a valid IP (`node:net` `isIP`). IPv4-mapped IPv6 becomes IPv4, and other IPv6 is cut to its /64. No valid address means no address key; the account key still applies.
   - Raw emails and addresses are never stored in the lock table.
2. **Table `auth_sign_in_lock`.**
   - Columns: `key text primary key`, `kind text check (kind in ('account','address'))`, `failures int not null default 0` (straight failures since the last lock or success), `locks int not null default 0` (locks since the last success; drives the doubling), `locked_until timestamptz`, `last_failed_at timestamptz not null default now()`.
   - It is global (no company), like `auth_two_factor`.
   - Grant select, insert, update and delete to `rooftec_auth` only. Add it to `AUTH_GRANTS` (server/db-logins.ts) and to `GLOBAL_TABLES` (tests/integration/table-guard.test.ts) with its reason, and update any exact-grant test (f12-db-logins).
   - Rows that are stale (not locked now, and last failed longer ago than the forget time) are pruned on write, so made-up emails cannot grow the table.
3. **Schedule (pure, `packages/domain/src/sign-in-lock.ts`).**
   - The only place the wait is computed.
   - The settings come from CONSTANTS:
     - LCK-1, account failures before a lock: 5.
     - LCK-2, address failures before a lock: 10.
     - LCK-3, first lock: 60 seconds.
     - LCK-4, longest lock: 900 seconds (15 minutes).
     - LCK-5, forget after: 24 hours with no failed try. After that, failures and locks start again from 0.
   - Lock n (n = 1, 2, …) lasts `min(LCK-3 × 2^(n-1), LCK-4)`.
   - When a lock ends, `failures` is back at 0 and `locks` stays.
   - Export small pure helpers, for example `lockSeconds(locksSoFar, s)`, `isStale(row, now, s)` and `lockSettings()`.
4. **Counting must be atomic.**
   - One statement upserts the failure and returns the row: `failures = case when stale then 1 else failures + 1 end`, and stale also resets `locks`.
   - When `failures >= threshold`, a second statement starts the lock: `update … set locked_until = now() + $secs, locks = locks + 1, failures = 0 where key = $1 and failures >= $threshold returning …`. That makes the lock start exactly once under concurrent failures. The seconds come from the pure function.
   - Run it on the sign-in pool, which Better Auth's `db` already uses.
5. **Hooks in `server/auth.ts`.**
   - They are separate from the profile-audit code, which returns early when `auditPool` is absent; the lockout must run without `auditPool` too.
   - `before`, path `/sign-in/email`: read the email and the address. If either key is locked now, throw `APIError("TOO_MANY_REQUESTS", { code: "SIGN_IN_LOCKED", message: SIGN_IN_LOCKED_MESSAGE, retryAfterSeconds })` with a `Retry-After` header if APIError supports one. The longer of the two locks wins. A right password is refused too.
   - `after`, path `/sign-in/email`:
     - Count a failure on both keys only when the answer is the wrong-password 401 (`INVALID_EMAIL_OR_PASSWORD`).
     - Never count a 403 `OWNER_ONLY`, a 400, a 5xx or a 429 (a locked try is not counted).
     - A 200, including `{ twoFactorRedirect: true }`, resets both keys: the row is deleted.
   - `/reset-password`: on success, clear the account key of the account whose token it was. In the before hook, read `auth_verification` for `reset-password:<token>` to get the user and its email; in the after hook, delete that account key. Never refuse this path.
   - `SIGN_IN_LOCKED_MESSAGE` is plain and says nothing about the account, for example: "Too many tries. Sign-in is paused for a few minutes. Try again later."
6. **Audit.**
   - Record a lock start and the Owner's clear, never each failure: `audit_event` is append-only and an attacker controls the volume.
   - `rooftec_auth` cannot write `audit_event`. Add a security-definer function, for example `auth_sign_in_lock_audit(p_email text, p_kind text, p_until timestamptz, p_locks int)`, owned like `auth_owner_company_id` (migration 130), executable by `rooftec_auth` only and listed in `AUTH_GRANTS`.
   - It picks the company:
     - the Owner company of the user with that email;
     - else that user's first company;
     - else, when exactly one company exists (the private app), that company;
     - else it writes nothing.
   - The row: `action 'update'`, `table_name 'auth_sign_in_lock'`, `record_id` the user id or `'address'`, `actor_user_id` null, `after` `{ kind, lockedUntil, lockNumber }`. No raw address and no password material.
   - Check how row-level security on `audit_event` treats a definer function, and make the insert work.
7. **The Owner's page.**
   - `app/routes/settings.tsx` gets a second link below the board, beside the "Two-factor sign-in" link and in the same style. It is hidden during View as, as that one is.
   - The link goes to the new route `/account/sign-in-locks` (registered in app/routes.ts, built like `routes/account-two-factor.tsx`).
   - The page shows:
     - whether the Owner's own email is locked, and until when;
     - how many other emails and addresses are locked now;
     - a "Clear sign-in locks" button.
   - API: `GET /api/account/sign-in-locks` and `POST /api/account/sign-in-locks/clear`, under a new Owner/Admin-only action in `server/authorize.ts`, following its pattern.
   - The clear deletes every row through the sign-in pool after authorization, as `revokeSessions` does. It writes one audit row with the Owner as actor (`record_id` `'all'`, `before` the counts).
   - The pixel gate must stay at 0 different pixels: change no generated board or sample file.
8. **CLI recovery.**
   - `node server/cli.js clear-sign-in-locks [--email …]` clears that email's account key, plus every address key, or everything without `--email`.
   - Model it on `two-factor-off` in `server/cli.js`, and add it to `COMMANDS` and the header comment.
   - Add a runbook line in `infra/aws/README.md` beside the two-factor-off step.
9. **Client.**
   - `app/paper/signin-live.ts`: a 429 with `body.code === "SIGN_IN_LOCKED"` returns `{ kind: "locked" }`; any other 429 stays `limited`.
   - `app/paper/signin.ts`: add `"locked"` to `SignInResult` and `WORDS.locked`, the same sentence as the server's message. The page shows it and holds the button for `HOLD_MS`. The message may stay until the next try.
   - The sample client and the generated board do not change.
   - Run `npm run words:check`.
10. **Constants.**
    - Add a section "Sign-in lockout (owner 9, Carson 2026-12-14)" with rows LCK-1 to LCK-5: status "Provisional: recommended default, Carson may change it", signed by Carson.
    - Add a dated note in the style of the PHO-6 and IDX-1 notes: "Carson, 2026-12-14: build with the recommended option; he may change it later."
    - Add the machine-readable lines `"LCK-1": { "failures": "5" }`, `"LCK-2": { "failures": "10" }`, `"LCK-3": { "seconds": "60" }`, `"LCK-4": { "seconds": "900" }` and `"LCK-5": { "hours": "24" }`.
    - Run `npm run constants`, and move the hash pins in `tests/unit/a1a-records.test.ts` and `tests/unit/access.test.ts`. The version stays 0.6.

## Context pointers
- `server/auth.ts` (the hooks and `revokeSessions`), `server/api.ts:110-125` (the auth mount and `OPEN_AUTH_PATHS`), `server/db-logins.ts:301` (`AUTH_GRANTS`).
- `db/migrations/130_owner_only.sql` and `131_two_factor.sql` (the definer-function and grant pattern).
- `server/cli.js` (`two-factor-off`), `app/routes/settings.tsx` and `app/routes/account-two-factor.tsx`, `app/paper/two-factor-live.ts`.
- Tests: `tests/integration/a24-sign-in.test.ts`, `two-factor.test.ts`, `table-guard.test.ts`, `f12-db-logins*.test.ts`, `tests/integration/helpers.ts` (`createWorld`, `request`).
- End-to-end: `tests/e2e/addresses.ts` (each spec owns its own address block; add the new spec to `SPECS`) and an existing sign-in spec such as `tests/e2e/a50b-settings-live.spec.ts`.

## Constraints
- No new dependency.
- No change to two-factor, reset-password or owner-only behaviour except as written above.
- Legal clocks, money and invariants are untouched.
- Synthetic data only.
- Commits name no AI model.

## Acceptance checks
- [ ] `npm run typecheck` is clean. `npm test` passes, with new unit tests for the schedule (doubling, cap, forget, thresholds) and for the `signin-live` mapping (`SIGN_IN_LOCKED` → `locked`, a plain 429 → `limited`).
- [ ] `npm run constants:check`, `npm run words:check`, `npm run secrets:check` and `npm run licenses:check` pass.
- [ ] `TEST_DATABASE_URL=… npx vitest run --config vitest.integration.config.ts` passes the new `tests/integration/owner9-sign-in-lock.test.ts`, plus `table-guard`, the db-logins tests, `a24-sign-in`, `two-factor`, `owner-only` and `t4-auth-audit-tenancy`. The new file covers:
  - 5 wrong passwords, then the right password, get 429 `SIGN_IN_LOCKED`;
  - an unknown email gets a byte-identical answer after its 5 tries;
  - a try while locked is not counted;
  - after the lock ends (move `locked_until` into the past) the right password signs in and resets the counts;
  - the second lock is twice the first, and the cap holds;
  - 10 failures from one address across different emails lock that address, and another address is unaffected;
  - a two-factor account: a right password while locked is refused; after the lock ends it gets `twoFactorRedirect`, and the code step is not limited by this lock;
  - `reset-password` clears the account lock;
  - a lock start writes exactly one `audit_event` row for the Owner's company;
  - the Owner's GET and clear work, write the clear audit row, and refuse with no session;
  - the CLI `clear-sign-in-locks` works, or its core function is tested.
- [ ] Playwright: `tests/e2e/owner9-sign-in-lockout.spec.ts` uses an unknown synthetic email and its own address block. After the lock, the sign-in page shows the lock sentence. It must not lock any shared account or address that other specs use.

## Open questions (recorded for Carson, not blocking)
- Anyone who knows the Owner's email can keep that account locked: at most 15 minutes at a time, but repeatable. The 15-minute cap keeps that short. Live sessions are not ended, `reset-password` and the CLI clear it, and he may change LCK-1 to LCK-5.
