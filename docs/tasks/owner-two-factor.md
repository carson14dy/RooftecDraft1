# Task record: Owner two-factor sign-in (opt-in)

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | Owner lane 1, part (c): the stronger Owner sign-in of G11, built only because it is free and built into Better Auth. Brief: [docs/briefs/owner-two-factor.md](../briefs/owner-two-factor.md). |
| Approved | Carson DeYoung, 2026-12-14 (the owner-only direction: finish blocked features with the recommended choice). The coordinator started this lane the same day. |
| Tier | L (auth and a migration). It ran through the mission skill: builder, reviewer, fixer round and the advisor's gates. |
| Goal | An opt-in authenticator-app code with backup codes for the Owner, and a server way back for a lost phone. |
| Branch | `claude/owner-only-two-factor`, on top of `claude/owner-only-mode`; pull request 249, stacked on 237. |
| Files | `tests/unit/two-factor-failure.test.ts` (new), `docs/brain-inbox/2026-12-14-owner-only-and-two-factor.md` (new), `db/migrations/131_two_factor.sql` (new), `server/auth.ts`, `server/app.ts`, `server/cli.js`, `server/db-logins.ts`, `app/paper/signin-live.ts`, `app/paper/two-factor-live.ts` (new), `app/paper/TwoFactorCodePage.tsx` (new), `app/pages/account/TwoFactorPage.tsx` (new), `app/routes/sign-in-code.tsx` (new), `app/routes/account-two-factor.tsx` (new), `app/routes.ts`, `app/routes/settings.tsx`. Tests: `tests/integration/two-factor.test.ts` (new), `table-guard`, `db-logins`, `paper-layout`, `client-bundle`. Docs: permissions.md, open-items.md, CURRENT_STATE.md, `infra/aws/README.md`, change note. |
| Migration | 131 (block 130-134). |
| Effort | Not measured |
| Wall clock | Not measured |
| Provider wait, user wait | Not measured |
| Cost | $0 new spend. CI billed minutes: not measured. |

## Checks and defects
- **Local, PostgreSQL 16 with PostGIS 3.4.**
  - `npm run typecheck`: clean. `npm test`: 6,106 tests passed (before the NIT round).
  - `words:check`, `secrets:check`, `licenses:check` and `constants:check`: pass.
  - Integration: 88 tests in 8 files pass.
  - After the NIT round: `two-factor` (7 tests), `paper-layout`, `client-bundle` and `db-logins` pass.
- **Real Better Auth 1.7.18 answers**, as observed in the tests:
  - sign-in for an account with two-factor gives 200 `{twoFactorRedirect:true, twoFactorMethods:["totp"]}` and no session;
  - `two-factor/enable` stores `verified=false`;
  - the first `verify-totp` turns it on.
- **Defects found.**
  - The secret scan flagged two synthetic wrong passwords in the test. They are marked as allowed.
  - Two exact route-list tests (`paper-layout`, `client-bundle`) needed the new paper route.
- **Reviewer.** Pass, with five NITs, all fixed.
- **Production smoke (local build, browser).** Enrolling from Settings, the code step, a wrong code, the right code and `two-factor-off` from the bundle behave as written (change note).
- **CI on `5668ae41`.** After 237 merged and main was merged in, every pull-request job passed: Node 26 checks, Playwright, sample smoke, integration 3 of 3, pixel gate 2 of 2, canvas checks 4 of 4 and OpenTofu.
- **After that run.** Main was merged again (a route-table conflict, both routes kept), and `npm test` gave 6,127 passed.
- **Done-gate fix.** `two-factor-off` also clears trusted devices and ends sessions. `two-factor` integration: 7 tests pass. New unit test `two-factor-failure`: 3 tests pass.

## Exit lines
- G11 (stronger Owner/Admin verification): built as opt-in. Required or optional is still Carson's call (open item 2).
- F.8 ($0 new spend): passed.

## Decisions
Each decision is "Carson, 2026-12-14: build with the recommended option; he may change it later". They are recorded in [open-items.md](../plan/open-items.md), "Owner two-factor sign-in".
- TOTP with backup codes, from Better Auth's built-in plugin.
- Opt-in.
- "Trust this device for 30 days" is offered and off by default.
