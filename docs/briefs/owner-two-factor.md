# Brief: Owner two-factor sign-in (G11 stronger Owner verification)

Project: Rooftec
Tier guess: L (auth, migration)
Skill stack: Feature build

## Goal
The Owner can turn on a second sign-in step with an authenticator-app code (TOTP), and use one-time backup codes when the phone is away. A lost phone is recovered from the server. Nothing changes for an account that has not turned it on.

## Why
G11 asks for stronger verification for Owner/Admin. Carson, 2026-12-14: finish blocked features with the recommended choice. The recommended choice is Better Auth's own `twoFactor` plugin (TOTP plus backup codes): it is built in and free, with no SMS or email provider. It is opt-in, because with one user a forced second step and a lost phone would lock him out. Server recovery covers that case.

## Scope
- In:
  - **Migration `db/migrations/131_two_factor.sql`** (block 130-134).
    - `alter table auth_user add column "twoFactorEnabled" boolean not null default false`.
    - Table `auth_two_factor`: `"id"` text primary key, `"secret"` text not null, `"backupCodes"` text not null, `"userId"` text not null references `auth_user ("id")` on delete cascade, `"verified"` boolean not null default true, `"failedVerificationCount"` integer not null default 0, `"lockedUntil"` timestamptz. Add indexes on `"userId"` and `"secret"`. Quoted camelCase, matching `node_modules/better-auth/dist/plugins/two-factor/schema.mjs` and migration 001's `auth_*` tables.
    - Grants to `rooftec_auth` exactly as the other `auth_*` tables get theirs; find them in migration 010 and `server/db-logins.ts`. Then update `AUTH_GRANTS`, the table guard (`tests/integration/table-guard.test.ts`) and the count in `tests/unit/db-logins.test.ts`.
    - Check every test that lists tables or migrations, for example a backup or restore table list, or `docs/spec/data-model.md` if a test reads it. Add the new table wherever an exhaustive list requires it, and record the backup coverage.
  - **Plugin.** `server/auth.ts` adds `plugins: [twoFactor({ issuer: "Rooftec", schema: { twoFactor: { modelName: "auth_two_factor" } } })]`. Keep the defaults otherwise: 10 backup codes, `trustDeviceMaxAge` 30 days.
  - **Sign-in.** When sign-in answers `twoFactorRedirect: true`, `app/paper/signin-live.ts` goes to a new page `/sign-in/code`, keeping `next`.
  - **The `/sign-in/code` page.** It is new, in the `_paper` layout, beside `routes/sign-in.tsx` in `app/routes.ts`.
    - One code field. A "Use a backup code" switch sends `/api/auth/two-factor/verify-backup-code` instead of `/api/auth/two-factor/verify-totp`. A "Trust this device for 30 days" checkbox is off by default.
    - Plain errors: wrong code, too many tries (429 or locked), and expired (no two-factor cookie; offer "Back to sign in").
    - On success it reads `/api/me`, as `signin-live.ts` does, and lands the person. `ended` or `owner_only` shows the sign-in page's ended view.
  - **The enrollment page `/account/two-factor`.** It is new and Owner/Admin only; others are sent to `/`.
    - When off: password, then "Turn on" calls `/api/auth/two-factor/enable` (`{ password }`).
    - Then it shows the setup key in readable groups (the `secret` from `totpURI`), the `otpauth://` link, and the backup codes, with "Save these codes; each works once".
    - Then the first code calls `/two-factor/verify-totp` to finish turning it on. Check how 1.7.18 handles `verified` when `skipVerificationOnEnable` is false.
    - When on: "Turn off" with password calls `/two-factor/disable`, and "New backup codes" calls `/two-factor/generate-backup-codes`.
    - No QR library; no new dependency.
  - **Reachability.** Link the enrollment page from the Owner's Settings live page, in the live route wrapper, outside the generated board, so the sample build's pictures stay the same. If no such place exists without changing a pixel case, link it from `/sign-in/code`'s footer and the runbook only, and report that.
  - **Words.** Follow the repo's words rules (`npm run words:check`) for the new pages' text: English plus Spanish rows if the check requires them. Edit only the rows you add.
  - **Recovery CLI.** `node server/cli.js two-factor-off --email …` deletes the account's `auth_two_factor` rows, sets `"twoFactorEnabled"` false and prints a confirmation. An unknown email is refused. Implement it in `server/app.ts` like `resetPassword`. It is its own branch before the bootstrap `else`, it is in `COMMANDS`, and the top comment has a usage line.
  - **Owner-only mode** (already merged on this branch's base) keeps working with two-factor. The session is created at verify time, so the owner-only hook applies there. Sign-in exempt paths: add `/auth/two-factor/*` to `OPEN_AUTH_PATHS` in `server/api.ts` only if the owner-only middleware would otherwise wrongly block them. It should not, because there is no session yet.
- Out: forcing two-factor on, SMS or email codes, passkeys, any role other than Owner/Admin.

## Constraints
- Nothing paid, no new dependency (`@better-auth/utils` is already a dependency of better-auth; use it in tests only if it resolves), and no pixel change to existing references.
- Do not touch migrations 180-189 (A60a) or the tables they tag.
- The SignIn generated board stays unchanged.

## Acceptance checks
- [ ] `npm run typecheck`; `npm test`; `npm run words:check`; `npm run secrets:check`; `npm run licenses:check`; `npm run constants:check` pass
- [ ] `tests/integration/two-factor.test.ts` passes. It covers:
  - the Owner enables, then verifies with a real TOTP code computed from the secret;
  - sign-in then answers `twoFactorRedirect` and no session;
  - a wrong code is refused;
  - the right code gives a session and `/api/me` 200;
  - a backup code works once and not twice;
  - `two-factor-off` restores the plain sign-in;
  - an account without two-factor signs in exactly as before;
  - in owner-only mode a non-Owner still gets 403 `OWNER_ONLY`.
- [ ] Existing integration suites touched (`owner-only`, `a24-sign-in`, `table-guard`, `f12-db-logins`) pass
