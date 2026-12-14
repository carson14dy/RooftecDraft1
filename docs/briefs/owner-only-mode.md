# Brief: Owner-only mode and Owner password recovery

Project: Rooftec
Tier guess: L (auth)
Skill stack: Feature build

## Goal
Rooftec runs as a private app for its Owner. Only the company's Owner can sign in or keep a session; every other member is refused with the plain "Access ended" view. The Owner keeps every screen, View as included, and can recover his own password from the server with a free CLI command.

## Why
Carson, 2026-12-14: "for now lets just focus on making the app a private app for just me as the owner with the ability to access and do everything ... dont focus on other roles." He chose: only his sign-in works (no other users, invites or sign-ups; role views stay only as the Owner's View as previews). The multi-role code stays so the mode can be turned off later.

## Scope
- In:
  - `ROOFTEC_OWNER_ONLY` (`on` | `off`): read by `authOptionsFromEnv`; unset means on (fails closed). `createAuth` takes `ownerOnly` in its options; when the option is absent it is off, so test runtimes that pass their own options keep the multi-role behaviour.
  - Migration `db/migrations/130_owner_only.sql`: `auth_owner_company_id(p_user_id text) returns uuid`, the user's oldest company where they hold the active Owner membership (`is_owner` and `revoked_at is null`), security definer, granted to `rooftec_auth` only (the pattern of migration 070).
  - Session creation (`databaseHooks.session.create.before`): in owner-only mode, the session acts for `auth_owner_company_id`. When it is null, no session is made and sign-in answers 403 with code `OWNER_ONLY`. Check what Better Auth 1.7.18 actually answers when the hook throws.
  - `resolveActor`: in owner-only mode, null unless the real member `isOwner`. The test comes before the View as narrowing, so View as keeps working.
  - Bypasses: `readViewer` (`server/viewer.ts`) gets the same gate. Check the `getSession` users in `server/view-as.ts` and `server/people.ts`.
  - The `route` wrapper (`server/api.ts:132`): a refused non-Owner session answers 401 `{ reason: "owner_only" }` with a plain message.
  - `POST /members` and `POST /companies` answer 403 `owner_only` in owner-only mode. The company switch refuses a company where the person is not the Owner, so the Owner can never lock himself out by switching.
  - `app/paper/signin-live.ts`: a 403 with code `OWNER_ONLY` from sign-in, or `/api/me` 401 with reason `owner_only`, shows the existing "ended" view. No new drawn state, words or pixels.
  - CLI `node server/cli.js reset-password --email …` prints a one-time set-password token (24 h, `INVITE_TTL_MS`).
    - Its own branch before the final bootstrap `else`.
    - The account must exist.
    - Earlier outstanding reset tokens of that user are deleted.
    - `emailAndPassword.revokeSessionsOnPasswordReset: true`, so using the token ends that user's sessions.
  - Turned off explicitly where every role signs in: `playwright.config.ts` (`process.env.ROOFTEC_OWNER_ONLY ??= "off"`), the dev seed path if needed.
  - Turned on explicitly in `deploy/docker-compose.yml`, which also passes it through. It is documented in `deploy/.env.example`.
- Out: two-factor (its own PR), new sign-in drawn states, any Sales, PM, General contractor or Crew feature, deleting the multi-role code.

## Context pointers
- `server/auth.ts`: `createAuth` :47, hook :71, `resolveActor` :106, `inviteUser` :190, and `hasEndedAccess` :92 (pattern for the sign-in pool function call).
- `server/api.ts`: wrapper :132, members :284.
- `server/people.ts`: companies :178, `sessionIdOf` :124, `setActiveCompany`.
- `server/viewer.ts:16`.
- `server/app.ts`: `bootstrapOwner` :111.
- `server/cli.js`: `COMMANDS` :32, the final else :131.
- `server/runtime.ts:24`.
- `tests/integration/helpers.ts`: `createWorld` :128, `runtimeOn` :243, `signIn` :292.
- `tests/integration/a24-sign-in.test.ts`, `a16b-view-as.test.ts`, `a13-people.test.ts`.
- `db/migrations/070_auth_has_ended_access.sql`, `037_role_checks.sql`.

## Constraints
- No new dependency, nothing paid, no change to legal clocks, invariants or the machine-readable block of constants.md.
- Migration block 130-134 only. Do not touch tables migrations 180-189 (A60a) tag with area_id.
- The SignIn board, words files and pixel references stay unchanged.

## Acceptance checks
- [ ] `npm run typecheck` exits 0
- [ ] `npm test` passes, with a unit test for the env parsing
- [ ] `npx vitest run --config vitest.integration.config.ts tests/integration/owner-only.test.ts` passes, covering:
  - the Owner signs in, reads, writes, manages a member, changes a setting and uses View as;
  - PM, Sales, General contractor and Crew sign-in each get 403 `OWNER_ONLY` and no cookie;
  - an existing non-Owner session gets 401 `owner_only`;
  - `POST /members` and `POST /companies` get 403;
  - switching to a company where the person is not the Owner is refused;
  - the reset-password function gives a token that sets a new password and ends old sessions, and an unknown email is refused;
  - a customer link still works.
- [ ] The existing integration suites still pass (mode off in tests).
- [ ] `npm run secrets:check`, `npm run constants:check` and `npm run licenses:check` pass.

## Open questions
- With `POST /members` refused, View as previews only members that already exist (Carson).
