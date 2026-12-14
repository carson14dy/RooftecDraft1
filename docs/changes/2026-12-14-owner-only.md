## 2026-12-14: Owner-only mode and Owner password recovery

Task record: [docs/tasks/owner-only.md](../tasks/owner-only.md). Branch `claude/owner-only-mode`, pull request 237. Brief: [docs/briefs/owner-only-mode.md](../briefs/owner-only-mode.md).

Carson, 2026-12-14: "for now lets just focus on making the app a private app for just me as the owner with the ability to access and do everything ... dont focus on other roles."

### What changed
- **The flag.** `ROOFTEC_OWNER_ONLY` is read by `authOptionsFromEnv` (`server/auth.ts`):
  - `on` or unset turns the mode on, so it fails closed;
  - `off` turns it off;
  - any other value stops the start.

  `deploy/docker-compose.yml` passes it with the default `on`. Test runtimes build their own options and stay off, and `playwright.config.ts` sets `off` because the screen tests sign in as every role.
- **Session creation.** Under the mode a session acts for the company the person owns (`auth_owner_company_id`, migration 130). Anyone else gets no session. Sign-in answers 403 `{ code: "OWNER_ONLY" }`, and the sign-in page shows its existing "Access ended" view (`app/paper/signin-live.ts`). No new drawn state, words row or pixel change.
- **Every request.** `resolveActor` returns no actor unless the real member is the Owner. The test runs before the View as narrowing, so View as keeps working. `readViewer` (the office layout) is gated the same way.
- **Sessions from before the mode.** A non-Owner session that existed before the mode was turned on is deleted at its next request, and answered 401 `owner_only`. This covers the app's routes and Better Auth's own routes (get-session, change-password, update-user, list-sessions). Sign-in, sign-out and reset-password are exempt.
- **Refused under the mode.**
  - `POST /api/members` (adding people): 403 `owner_only`.
  - `POST /api/companies` (adding a company): 403 `owner_only`.
  - Switching to a company where the person is not the Owner (`auth_owns_company`, migration 130): refused.

  Changing or removing an existing member still works for the Owner.
- **Recovery.** `node server/cli.js reset-password --email …` prints a one-time set-password token, valid 24 hours (`INVITE_TTL_MS`). An unknown email is refused. Earlier reset tokens of that account are deleted. Using the token ends every session of the account (`revokeSessionsOnPasswordReset`). The runbook has a "Forgot the Owner password" section (`infra/aws/README.md`, step 11).
- **Migration 130.** Two security-definer functions for the sign-in login, in the pattern of migration 070. They are listed in `AUTH_GRANTS` (`server/db-logins.ts`) and in the table guard.
- **Docs.** constants.md (a dated note, with no row, machine-readable line or version change), permissions.md (Authentication), CURRENT_STATE.md (decisions table) and open-items.md ("Owner-only mode").

### Choices made for Carson
Each choice is "Carson, 2026-12-14: build with the recommended option; he may change it later":
1. The mode is an environment flag, on unless `off`, recorded as a dated note in constants.md rather than as a machine-readable line.
2. Only the Owner signs in or keeps a session. Other members see "Access ended", and their existing sessions end at their next request.
3. Adding people and adding companies are refused, as is switching to a company he does not own. The multi-role code stays for when the flag is `off`.
4. Recovery is a free server command with a 24-hour one-time token. A new token cancels older ones, and using it signs out every device (the more protective option).

### Unchanged
Legal clocks, cancellation rights, the agreement gate, invariants and the customer link (it never resolves a session). Sign-up stays off. The multi-role code paths stay.

### Checks
- `npm run typecheck`: clean.
- Integration on local PostgreSQL 16 with PostGIS: `owner-only` (9 tests), `a24-sign-in`, `a13-people`, `a16b-view-as`, `a14-roles`, `table-guard` and `f12-db-logins` pass.
- `secrets:check`: pass.
- CI on `ab9edfa5`: every job passed, the three integration shards on PostgreSQL 18 included. The one-command stack is skipped (main only).
- Reviewer: pass. Its one SHOULD-FIX (end pre-existing non-Owner sessions, Better Auth routes included) is fixed and tested.

### Open items for Carson
- With adding people off, View as previews only members who already exist in the company.
- The company switcher still lists companies he belongs to but does not own; choosing one is refused.
- Stronger Owner sign-in (G11, two-factor) follows in its own pull request.
