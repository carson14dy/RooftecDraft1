# Brief: A24, Sign in, set a password, access ended

Project: Rooftec
Tier: L (authentication: sign-in, invites, revoked access)
Skill stack: Feature build (first production screen from a generated board)

## Goal
Sign in, Set a password and Access ended in production are the generated `SignIn` board (A8a's 0-pixel parity board), on real data, inside the paper layout. The old `sign-in.tsx`, `set-password.tsx` and `home.tsx` screens are retired.

## Why
Plan 4.1, A24 (`docs/plan/rooftec-app-plan.md:1564`). It is the front door, and the first production page that renders a generated board, so it sets the pattern later screen tasks copy.

## Scope
- In: the SignIn board's states (sign in, invite or set password, used or expired link, access ended, errors); landing by role; the index page's loading panel; retiring the three old screens; the stack job's "Home page renders" step; words in both files; re-pointed tests.
- Out: any other screen; a password-reset email (none exists, and none is added); new roles.

## Context pointers
- Routes: `app/routes.ts:13` (index, `home.tsx`), `:33` (`_paper.tsx`, empty), `:34-39` (sign-in, set-password under `old-screens-public`).
- Old logic to keep: `app/routes/sign-in.tsx:31-41` (sign-in call, `?next=`, landing: crew to /crew, estimator to /map, others to /pipeline); `app/routes/set-password.tsx:28-47` (token, mismatch, used or expired); `app/routes/home.tsx:16-26`.
- Board: `app/ui/generated/SignIn.tsx` (states at :98, :113, :182-197); design logic `app/ui/legacy/SignIn.logic.ts` (7,347 bytes; fixture people, a 600 ms delay, a lockout after 5 tries).
- Pattern: `app/shell/bag.ts:75` `shellBag`, fed by production (`app/shell/popups/live.ts:117`) and the sample build (`app/sample/office.tsx:368`).
- Server: `server/auth.ts` (invite TTL 24 h :22, `disableSignUp` :54, `resolveActor` :84 drops revoked memberships, `inviteUser` :132); `server/people.ts:130` (`GET /me` is 401 with no person).
- Sample build: `app/sample/screen.tsx:21`, `:144-146` (loads legacy logic per board); port tool `tools/port/port.mjs:316` (`app/ui/legacy` is an owned directory).
- CI: `.github/workflows/ci.yml:387-390` (GET `/` must hold `<h1>Opening Rooftec</h1>`); main-only stack job.
- Tests today: `tests/e2e/design-cream-1.spec.ts:173-264`, `tests/integration/a13-people.test.ts`, `t4-auth-audit-tenancy.test.ts`, `tests/unit/client-bundle.test.ts:300-460`, `tests/unit/paper-layout.test.ts`.

## Spike result (2026-12-09)
Rendering `SignIn.tsx` from the production `sign-in` route builds, and `draft:check:prod` passes. The client-bundle test fails: the generated file imports the `./_shell` barrel, and the bundler puts the shared blocks the page uses (Popups, Kit, Sheets) in one chunk with the office-only Header and Rail, so `routes/sign-in` carries the search field, the view-as bar and the rail. A chunking rule in `vite.config.ts` made it worse (every phone and public page then loaded the office chunk). Fix in the port tool, not the config: generated boards import each block from its own file.

## Constraints
- Generated files are never hand-edited; the port tool changes and `npm run port` regenerates.
- No sample data in production: the fixture client lives in `app/sample/` only.
- `/api/me` stays 401 when signed out or revoked (the shell, the office layout, the stack job and A13's tests rely on it); a revoked member is told only after a correct password.
- The five-try lockout is enforced on the server or held back with an open-items line, never as a client-only counter.
- Landing goes to the old screens ("Links during the build"), whatever the board's "Opening the Dashboard…" text says.
- No migration expected; if one is needed, the coordinator gives the number.

## Acceptance checks
- [ ] `npm run port:check` passes; `app/ui/legacy/SignIn.logic.ts` is gone and the port check fails if it comes back (legacy bytes 7,347 to 0).
- [ ] `npx vitest run tests/unit/client-bundle.test.ts` passes with `routes/sign-in` and `routes/set-password` rendering the generated board.
- [ ] The pixel gate passes the A8a `signin-*` and `set-password-*` cases against the committed pictures (pinned image), and the canvas gate passes SignIn.
- [ ] `npm run test:integration`: an invite link works once and within 24 hours, and not after; a revoked member who types the right password is shown "Access ended"; a wrong password says nothing about membership; no password-reset email route exists.
- [ ] `npm run test:e2e`: the re-pointed sign-in and set-password tests pass on the new screen; the Cream-look tests of the retired screens are deleted.
- [ ] After sign-in: Crew lands on /crew, Sales on /map, everyone else on /pipeline, and `?next=` is kept.
- [ ] `npm run stack`, then `curl /` holds the new loading panel's heading, whose wording lives in one constant that the CI step and a unit test both read.
- [ ] `npm run words:check` passes with every new fixed word in English and Spanish.
- [ ] `npm run typecheck`, `npm test`, `npm run build`, `npm run draft:check:prod`, `npm run secrets:check`, `npm run licenses:check` pass.

## Open questions
- None blocking. The lockout's server-side home (Better Auth's rate limit or an open-items line) is decided in ticket T3.
