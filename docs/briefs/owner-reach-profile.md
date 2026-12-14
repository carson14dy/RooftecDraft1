# Brief: Owner reach, your name and password in Settings

Project: Rooftec
Tier guess: L (authentication)
Skill stack: Feature build

## Goal
In Settings, Your profile, Carson changes the name the app shows for him and changes his own password (typing the current one), without a reset email.

## Why
Carson, 2026-12-14: a private app for just him as the Owner, with the ability to do everything; only his sign-in works. Today the profile pane says name and password "have no route" (`app/pages/settings/values.ts:631-635`, `hasProfileContact: false`). Better Auth already serves both writes at $0: `/api/auth/update-user` and `/api/auth/change-password` (Better Auth mounted at `server/api.ts:113`, `server/auth.ts:53-54`, email and password on, sign-up off).

## Choice made for Carson (recommended)
- Name: Better Auth's `update-user` with `{ name }`, if the name the app shows (`company_member_names()`, `server/people.ts:56`, and `GET /api/me`) is read from Better Auth's user record; if it is read from another table, a small route that updates that record instead (no migration). Empty or over 100 characters refused.
- Password: Better Auth's `change-password` with `{ currentPassword, newPassword, revokeOtherSessions: true }`, so a stolen session on another device ends. The new password follows Better Auth's configured length rule (read `server/auth.ts`); the form asks for it twice and checks the two match before sending.
- Phone and sign-in email change stay off (an email change needs a verification email, which needs a paid or configured mail service): listed.
- While viewing as another role (A16b view-as), both writes stay refused, as `tests/integration/a16b-view-as.test.ts:126-133` requires for Better Auth changes.

## Scope
- In:
  - The live Settings page, profile pane (`app/pages/settings/`: values.ts, the page component, its writes module, words). The generated Settings board draws no such controls and must not be hand-edited, so draw a small block of kit markup in the page component next to the profile pane (the precedent for hand-written kit markup beside a generated board is `app/pages/project/measure/Measure.tsx:352` and `:556-572`): "Your name" with a field and Save, "Change password" with current, new, new again and Save. Shown to every signed-in member on their own profile (it is their own account), not only the Owner: this is no new role feature, it is each person's own sign-in.
  - Success and refusal lines: the server's sentence on a refusal (Better Auth's error `message`), "Saved." on success; after a name change the frame shows the new name on the next page load (or refresh the viewer the way the language switch does, if that is simple).
  - Words: English and Spanish rows for every new fixed text.
  - Tests: unit tests for the request bodies and the match check; an integration test (`tests/integration/`) that a member changes their own name and password through `/api/auth/*`, that the old password then fails sign-in, and that both are refused while viewing as (extend the a16b test if that is where it belongs).
- Out: invites, other members' accounts, sign-up, email or phone change, password reset by email, server/auth.ts configuration changes (unless strictly needed, and then say why), generated files, migrations.

## Context pointers
- `app/pages/settings/values.ts:625-640`, the Settings page component and writes (`grep -rln "setLanguage" app/pages/settings`), `server/auth.ts`, `server/api.ts:100-130`, `server/people.ts:1-70,140-170`, `tests/integration/a16b-view-as.test.ts`
- `app/routes/set-password.tsx` (how the app already calls Better Auth from a page)

## Constraints
- No new dependency (no Better Auth client package: plain `fetch` with `credentials: "same-origin"` and the origin header the server expects), no migration, no generated-file edit.

## Acceptance checks
- [ ] `npm run typecheck`, `npm test`, `npm run port:check` exit 0
- [ ] `npm run test:integration` passes the new tests when `TEST_DATABASE_URL` is set (CI's database job runs them)
- [ ] The profile pane no longer says name and password have no route

## Open questions
- None; Carson's standing rule: pick the recommended option and note it.
