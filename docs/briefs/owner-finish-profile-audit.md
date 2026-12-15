# Brief: Owner finish, name limits and an audit row for name and password changes

Project: Rooftec
Tier: L (authentication, audit)
Skill stack: Feature build

## Goal
The server checks a display name's limits whoever calls `update-user`, and a name or password change from Settings, Your profile writes one audit row with no password material. Closes items 4 and 5 of "Owner reach: your name and password in Settings" in `docs/plan/open-items.md`.

## Scope
- In: `server/auth.ts` (name check in the user update hook; Better Auth before/after hooks for `/update-user` and `/change-password`), `server/runtime.ts` (passes the request pool as `auditPool`), tests, change note, task record.
- Out: migrations, the command-line (writes no audit row), recovery or reset routes, view-as (already refused before Better Auth runs).

## Rules
- Name: 1 to 100 characters after trimming; the trimmed name is stored; refusal is a 400 with a plain sentence.
- Audit row: `update` on `auth_user`, record id the user's id, company the session's active company; name before/after; password `{"password":"changed","otherSessionsEnded":bool}`. No hash, text or length.
- A session with no active company is refused (403) rather than changed unaudited.

## Checks
- `npm run typecheck`
- `TEST_DATABASE_URL=... npx vitest run --config vitest.integration.config.ts tests/integration/owner-finish-profile-audit.test.ts tests/integration/profile-sign-in.test.ts tests/integration/a16b-view-as.test.ts`

## Decision
Carson, 2026-12-14: build with the recommended option; he may change it later.
