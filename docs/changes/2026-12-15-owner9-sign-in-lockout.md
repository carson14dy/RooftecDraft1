## 2026-12-15: Owner 9, sign-in lockout for the Owner's private app

Task record: [docs/tasks/owner9-sign-in-lockout.md](../tasks/owner9-sign-in-lockout.md). Branch `claude/owner9-sign-in-lockout`, pull request 268. Brief: [docs/briefs/owner9-sign-in-lockout.md](../briefs/owner9-sign-in-lockout.md).

A24 (2026-12-09) found that `server/auth.ts` had no failed sign-in limit. The app is on the public internet, and only Carson's sign-in works (Carson, 2026-12-14). Better Auth's own rate limit (3 tries per address per 10 seconds, production only) slows guessing but never stops it.

### What changed
- **Migration 270.**
  - `auth_sign_in_lock` is a global table like `auth_two_factor`. Its key is a SHA-256 of the email or of the client address, so neither is stored raw.
  - It is granted to the sign-in login only (`AUTH_GRANTS`, the table guard).
  - `auth_sign_in_lock_audit()` (security definer, sign-in login only) writes one audit row when a lock starts.
  - `audit_event_actor()` now accepts a row with no acting user only from the table owner's own role, which is that function's role. Request SQL still cannot write such a row; this is tested.
- **The limit**, in `packages/domain/src/sign-in-lock.ts`, reading LCK-1 to LCK-5 in [constants.md](../spec/constants.md):
  - 5 straight wrong passwords for one email, or 10 from one client address, start a pause.
  - The first pause is 1 minute. Each new one doubles, up to 15 minutes.
  - A right password resets the counts, including one that goes on to the two-factor step.
  - The counts are forgotten after 24 hours with no failed try. Stale rows are pruned on write.
- **The server** (`server/sign-in-lock.ts`, hooks in `server/auth.ts`):
  - Each try on `/api/auth/sign-in/email` is counted before the password check, in one short transaction. A burst of parallel tries therefore gets at most 5 password checks before the pause.
  - A paused email or address is answered 429 `SIGN_IN_LOCKED` with `retryAfterSeconds` and `Retry-After`, without counting the try.
  - An unknown email gets exactly the same answer, so the pause never tells anyone whether an account exists.
  - A try that is not a wrong password, such as Access ended or a server error, gives its count back.
  - The address is the first `X-Forwarded-For` value, which Caddy sets. IPv6 is counted per /64.
- **Recovery.**
  - A used set-password token clears that account's pause. Those hooks log and carry on if the lock store errs, so a reset is never refused.
  - `node server/cli.js clear-sign-in-locks [--email …]` clears locks on the server (runbook: `infra/aws/README.md`).
  - Two-factor codes keep the plugin's own limit and are never refused by this one.
- **The Owner's page.**
  - "Sign-in locks" is a link below Settings, beside "Two-factor sign-in", and is hidden during View as. It opens `/account/sign-in-locks`.
  - The page shows whether the Owner's own email is paused and until when, how many other emails and addresses are paused, and "Clear sign-in locks".
  - It is backed by `GET /api/account/sign-in-locks` and `POST /api/account/sign-in-locks/clear` under the new Owner/Admin action `signin.locks` (permissions.md). The clear is audited, with the Owner as actor.
- **The sign-in page.** A paused sign-in shows "Too many tries. Sign-in is paused for a few minutes. Try again later." Better Auth's short limit keeps its own "Wait a few seconds".

### Backup and trade-offs
- `auth_sign_in_lock` is an ordinary table, so the nightly `pg_dump` covers it. It is global auth state, not company records, so the company record export leaves it out, as it does `auth_two_factor`.
- A try is counted before the password check. Right-password sign-ins for one email that are in flight at the same moment count against each other until the first succeeds. With one person signing in this does not happen in practice, and the end-to-end specs each sign in as their own Owner.

### Choices made for Carson
Each choice is "Carson, 2026-12-14: build with the recommended option; he may change it later" (also in [open-items.md](../plan/open-items.md), "Owner 9: sign-in lockout"):
1. The values: 5 tries per email, 10 per address, 1 minute doubling to 15 minutes, forgotten after 24 hours. They are recommended defaults in constants.md, marked Provisional.
2. Unknown emails are paused the same way as real ones, so nothing reveals an account.
3. The audit history records each lock start and each clear, never each failed try. It holds no address and no password.
4. The Owner clears locks from the page, the server command line or a set-password token.

### Unchanged
- Two-factor, set-password, owner-only mode and Better Auth's own rate limit.
- No generated board, design file, sample file or pixel reference. The page link sits outside the board, like the two-factor link.
- Legal clocks, money and invariants.
- The constants version stays 0.6. The hash pins in `tests/unit/a1a-records.test.ts` and `tests/unit/access.test.ts` moved with the new lines.

### Checks
See the task record. In short:
- Unit tests: the schedule, and the sign-in mapping of `SIGN_IN_LOCKED` to the lock sentence.
- Integration, `owner9-sign-in-lock`, 20 tests. They cover the lock, the same answer for an unknown email, uncounted tries while paused, expiry, doubling and the cap, the address limit, two-factor, set-password, the parallel burst, the given-back try, the audit rows, the Owner's page API and the CLI clear's core function.
- End-to-end: `owner9-sign-in-lockout` uses an unknown email and its own address block.

### Open items for Carson
- Someone who knows his email can keep his account paused, 15 minutes at a time. Signed-in devices stay signed in, and the command line or a set-password token gets him back in. He may change LCK-1 to LCK-5.
- A pause on an unknown email or on an address is audited only when the installation has exactly one company (the private app).
- The new page is English only.
