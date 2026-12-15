## 2026-12-14: Owner two-factor sign-in (opt-in)

Task record: [docs/tasks/owner-two-factor.md](../tasks/owner-two-factor.md). Branch `claude/owner-only-two-factor`, pull request 249, stacked on pull request 237 (owner-only mode). Brief: [docs/briefs/owner-two-factor.md](../briefs/owner-two-factor.md).

G11 asks for stronger Owner/Admin verification. Carson, 2026-12-14: finish blocked features with the recommended choice.

### What changed
- **Migration 131.**
  - `auth_two_factor` (Better Auth's `twoFactor` schema: `secret` and `backupCodes`, stored encrypted by Better Auth; `userId`, `verified`, `failedVerificationCount`, `lockedUntil`), plus `auth_user."twoFactorEnabled"`.
  - Granted to the sign-in login only (`AUTH_GRANTS`, the table guard).
  - It is an ordinary table, so the nightly `pg_dump` covers it.
- **`server/auth.ts`.** `twoFactor({ issuer: "Rooftec", schema: { twoFactor: { modelName: "auth_two_factor" } } })` with the plugin's defaults: 10 backup codes, and 30 days for a trusted device.
- **Sign-in.** For an account with two-factor on, `POST /api/auth/sign-in/email` answers `{ twoFactorRedirect: true }` and makes no session.
  - `app/paper/signin-live.ts` goes to `/sign-in/code`, which is new, in the paper layout. It takes the authenticator code, or a backup code with "Use a backup code".
  - "Trust this device for 30 days" is off by default.
  - Plain messages for a wrong code, too many tries, a locked account and an expired challenge.
  - Under owner-only mode a non-Owner still sees "Access ended".
- **`/account/two-factor`.** It is new; the Owner/Admin reaches it from the "Two-factor sign-in" link below Settings, and it is not shown during View as.
  - Turn on with the password. The page shows the setup key, the `otpauth://` link and the ten backup codes.
  - It is on only after a first code is verified.
  - Turn off, or make new backup codes, with the password.
  - No QR library and no new dependency.
- **Recovery.** `node server/cli.js two-factor-off --email …` removes the second step in one transaction. It also forgets the account's trusted devices (`trust-device-*` rows, which the plugin's own disable leaves) and ends every session, the lost phone's included. An unknown email is refused. Runbook: `infra/aws/README.md` step 11.
- **Docs.** permissions.md (Authentication), open-items.md ("Owner two-factor sign-in"), CURRENT_STATE.md (decisions table).

### Choices made for Carson
Each choice is "Carson, 2026-12-14: build with the recommended option; he may change it later":
1. Better Auth's built-in TOTP with backup codes. It is free, with no SMS or email.
2. Opt-in, not required. With one user, a required step and a lost phone would lock him out.
3. "Trust this device for 30 days" is offered and off by default.

### Unchanged
An account without two-factor signs in exactly as before. No generated board, design file, sample file or shared style changed. The Settings link is in the live route wrapper, below the board, which the sample build never loads.

### Checks
- **Static checks.** `npm run typecheck` is clean. `npm test`: 6,106 tests passed. `words:check`, `secrets:check`, `licenses:check` and `constants:check` pass.
- **Integration, local PostgreSQL 16:** 88 tests in 8 files pass: `two-factor` (7), `owner-only`, `a24-sign-in`, `table-guard`, `f12-db-logins`, `t12-schema`, `t4-auth-audit-tenancy` and `hotfix-invite-existing-account`.
- **Reviewer.** Pass. Its NITs are fixed: a nested landmark, a rate-limit message that ended the challenge, `two-factor-off` in one transaction, the owner-only answer at the code step, and a stale comment.
- **Production smoke, local** (built bundle, owner-only mode on, a browser):
  - The Owner's Settings shows the "Two-factor sign-in" link.
  - Turning it on shows the setup key and ten backup codes, and a first code finishes it.
  - The next sign-in goes to `/sign-in/code`. A wrong code shows "That code is not right." The right code lands on `/`.
  - `two-factor-off` from the bundle exits 1 for an unknown email, and for the Owner removes the record and clears the flag.
- **CI on `5668ae41`** (before the last main merge and the `two-factor-off` hardening): every pull-request job passed, including the pixel gate (2 of 2), canvas checks (4 of 4), Playwright, the sample smoke and integration 3 of 3 on PostgreSQL 18. The final head's run is on the pull request.
- **Done gate.** `two-factor-off` now also clears trusted devices and sessions; this is tested. `codeFailure` has a unit test (`tests/unit/two-factor-failure.test.ts`).

### Open items for Carson
- Whether to require the second step for the Owner, and which actions count as sensitive (permissions.md open item 2).
- The two new pages are English only.
