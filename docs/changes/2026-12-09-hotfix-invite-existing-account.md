## 2026-12-09: Hotfix, no set-password token for an email that already has an account

- **The hole (pre-existing, from A13):** `inviteUser` (`server/auth.ts`) found an existing user by email and still minted a `reset-password:` token. POST /members returned that token. So an Owner or an Admin of one company could invite another company's user by email, set that person's password and take over the account. `bootstrapOwner` (`server/app.ts`, run by `server/cli.js bootstrap`) had the same path. It was found in the A46 review on 2026-12-09. Nothing had been deployed, so no live account was exposed.
- **The fix:** for an email that already has an account, the invite and the bootstrap create the membership and issue no token (`setPasswordToken: null`, `existingAccount: true`). The person signs in with their own password. A new email still gets its one-time token. `cli.js` prints "This email already has an account: sign in with its existing password."
- **Checked and not a path:**
  - Better Auth's `/request-password-reset` (disabled, because `sendResetPassword` is unset; a test asserts it gives no token);
  - `/forget-password` (not in this version);
  - `/send-verification-email` (no sender);
  - `/change-password` (needs the current password and a session);
  - no admin plugin.
- **Tests:** `tests/integration/hotfix-invite-existing-account.test.ts`, which covers:
  - company A's Owner inviting company B's user, with an upper-case email: no token, no new `reset-password:` row, the old password still signs in, and a guessed token fails;
  - a new email still getting a working token;
  - bootstrap with an existing email returning no token;
  - the password-reset request route issuing none.

  All 5 failed without the fix. Results:
  - integration: 8 files and 126 tests passed;
  - `npm test`: 3,154 passed;
  - typecheck clean.
- **2026-12-09 (coordinator):** split out of A46a as its own hotfix, ahead of the queue. The first AWS deploy is held until it merges.

### Open items for Carson
- **No consent step:** an existing account is added to the inviting company without the person accepting. The invite answer also shows that the email already has an account (`existingAccount`), and the company then sees that person's name.
- **Squatting:** an Admin could invite an email that has no account yet, use the token to set a password they know, and keep that account. If another company later invites the same email, it attaches to that account with no token. Closing this needs the token to go only to the invitee (email delivery) or an email check. That is Carson's decision; Rooftec is single-user for now (2026-12-09).
- **No resend:** an invite token that expires unused can't be reissued, because a re-invite finds the account and returns no token. This was already true before the fix.
- **At the first deploy:** no deploy has run, so no token minted before this fix exists outside tests. If one ever did, delete `auth_verification` rows `like 'reset-password:%'` for users who already have a credential.
