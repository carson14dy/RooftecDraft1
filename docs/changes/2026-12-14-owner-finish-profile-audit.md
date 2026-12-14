## 2026-12-14: Owner finish, name limits and an audit row for name and password changes

Branch `claude/owner-finish-profile-audit`. Follows [owner-reach-profile](2026-12-14-owner-reach-profile.md) (open-items "Owner reach: your name and password in Settings", items 4 and 5).

### Scope
- `server/auth.ts`: `databaseHooks.user.update.before` refuses a name that is empty after trimming or over 100 characters (400, `NAME_INVALID`, a plain sentence) and stores the trimmed name, whoever calls `update-user`. Better Auth `hooks.before`/`hooks.after` (matching `/update-user` and `/change-password`) write the audit row after a successful change.
- `server/runtime.ts`: passes the request pool to `createAuth` as `auditPool`, because Better Auth's own login (`rooftec_auth`) may touch only the four auth_* tables. The CLI builds Auth without it and writes no audit row.
- Audit row: `action` `update`, `table_name` `auth_user`, `record_id` the user's id (text), `company_id` the session's active company, `actor_user_id` the user, written in the tenant transaction before the response returns. Name: before and after `{name}`. Password: before null, after `{"password":"changed","otherSessionsEnded":true}`. No hash, text or length. A refused change writes none. No migration.
- View as already refuses both routes before Better Auth runs (`server/view-as.ts`); unchanged.

### Decisions
- Carson, 2026-12-14: build with the recommended option; he may change it later. A name or password change writes an audit row with no password material; the server checks the name's limits.

### Checks
- `tests/integration/owner-finish-profile-audit.test.ts` (new, 3 tests), `profile-sign-in`, `table-guard`, `a16b-view-as`: pass on local PostgreSQL 16 + PostGIS.
