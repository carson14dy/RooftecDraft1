## 2026-12-14: Owner reach, your name and password in Settings

Brief: [docs/briefs/owner-reach-profile.md](../briefs/owner-reach-profile.md). Branch `claude/owner-reach-profile`.

### Scope
- `app/pages/settings/profile.ts` (request bodies and checks), `ProfileBlock.tsx` (the two blocks, kit markup beside the generated board), `SettingsPage.tsx` (draws it under the profile pane), `words.ts`; the "no route" wording in `values.ts` is gone.
- The name is `auth_user.name` (what `company_member_names()` and `GET /api/me` read), changed with Better Auth's `POST /api/auth/update-user` `{ name }`; the password with `POST /api/auth/change-password` `{ currentPassword, newPassword, revokeOtherSessions: true }`. No server change, no new dependency.
- The controls are off while offline or viewing as; the server refuses both while viewing as either way.
- Words: 16 rows in English and Spanish.

### Decisions
- Carson, 2026-12-14: build with the recommended option; he may change it later. Name and password change through Better Auth's own routes; phone and sign-in email change stay off (no mail service at $0).

### Checks
- `npm run typecheck`: exit 0. `npm run port:check`: 109 generated files match. `npm run words:check`: ok.
- `npm test` in the builder's worktree: 6094 passed, 2 timed out under full-suite load (`visual-gate`, `words.test.ts`), both pass alone.
- `tests/integration/profile-sign-in.test.ts` (name change, wrong current password, new password works, old fails, other session ended): not run locally (no database); CI's database job runs it.
