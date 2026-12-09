# Brief: A46, People

Project: Rooftec
Tier guess: L (roles, permissions, sessions; every role task is tier L)
Skill stack (DYT Brain, Skill stacks): Feature build

## Goal
The Team Hub People page (`TeamHub-People`) is live at `/team/people`. The Owner or an Admin can invite a person with a role and a language, change a role, make or remove an Admin (the Owner only), switch the three named grants, add or remove a permission from the store, and end someone's access. Every person sees their own row. Sales see their own Commission section, with no payment amounts.

## Why
Plan A46, question 2 (Carson, 2026-11-16) and E10/E11 (2026-11-17). An Admin is a second person in the Owner/Admin role and does everything the Owner does, except make another Admin or change the Owner's role (plan line 89). Allen is the Project manager by default. Today the server has `/members` (`server/api.ts:234-272`) and `/permissions` (`server/permissions.ts`), but no page renders People, and the Owner-only rules are not enforced.

## Scope
- In (server):
  - **Owner-only rules.** The Owner is the one live `membership.is_owner` row (migration 036, a unique index). Migration 037's trigger already refuses these:
    - anyone but the Owner making or removing an Admin, or revoking or restoring one;
    - any change to the Owner's role or revocation, the Owner's own included.

    A46 checks the API answers each of these with a reason (403, not a database error 500), and adds one rule: nobody changes their own role. That is enforced in the API, and in migration 047's trigger if 037 does not already cover it. Taking an Admin's access away counts as removing an Admin: only the Owner may do it. Because the Owner is unique and cannot be changed or removed, there is no separate last-Owner case.
  - **Invite.** `POST /members` takes `language` (en|es) and stores it on the membership. The role list offers Admin (Owner only), Project manager, Sales, General contractor and Crew. The one-time link is shown once.
  - **Remove access.** Ends every live session of that member, through one named function shared with A24's "access ended" screen. Check the name with the screens lane through the coordinator before building it.
  - **Devices and last active.** From `auth_session`: one row per live session (a device label from the user agent, last seen). "Last active" is the latest session update. The Owner or an Admin sees everyone's; a person sees only their own.
  - **The commission section.** For a Sales person's page, seen by the Owner, an Admin and that person only: per job, the lead type, the rate, the count of lines and the amount. No payment amount and no clearing date for anyone. A projection over `server/commission.ts`; do not change its existing routes.
  - **Readiness.** The "May sign readiness" switch stays as it is (`readinessGrant`). A General contractor's row shows no switch, and reads that he signs readiness on his assigned jobs. An expired crew document blocks readiness: if it is not already enforced (A11 or T15), add that check and its test. Otherwise cite where it lives.
  - **Audit.** Every role change, Admin change, grant change, added or removed permission, invite and removal writes an audit row naming who and when. Check the existing audit trigger covers `membership` and `member_permission`, and add coverage where it does not.
- In (screen):
  - `app/pages/team/people/` and the route `/team/people`, ported from the generated `app/ui/generated/TeamHub-People.tsx` and live through `app/shell/people.ts` actions. Words come through the word files (A39a), English and Español.
- Out:
  - Role rights in Settings (A49).
  - Chat (A44).
  - Changing the permission store's rules or the fixed locks (A14).
  - Email delivery of the invite: the link is shown, not sent.
  - Peddler licences, if already in T15.

## Context pointers
- `server/api.ts:234-272` (members), `server/permissions.ts:29-100`, `server/authorize.ts:78,156-160,205-212`, `server/auth.ts:132-149` (`inviteUser`, sessions).
- `server/crew-records.ts:137-186` (the rate view), `server/commission.ts:125,428,461`, `server/readiness.ts:280`.
- `db/migrations/038_permission_store.sql` (mirrored by `STORE_RULES` in `packages/domain/src/access.ts`; `tests/unit/access.test.ts` compares the two).
- The design: `app/ui/generated/TeamHub-People.tsx`. Visual cases `tests/visual/cases-a7d.ts:42,54-55` (`teamhub-people-*`, route `/team/people`).
- Tests to extend: `tests/integration/a13-people.test.ts`, `a14-roles.test.ts`, `a15b-commission.test.ts`, `a15-sweeps.test.ts`.

## Constraints
- Migrations 047 to 049 only.
- No new dependency.
- A sweep test proves no People route leaks a payment amount, a cost, or another person's sessions.
- The screen keeps the `teamhub-people-*` reference pictures passing on the sample seed. If the live page needs a new picture, add the case only; the coordinator makes the picture.

## Acceptance checks
- [ ] Integration tests (new `tests/integration/a46-people.test.ts`):
  - the invite returns a one-time link once, and carries a role and a language;
  - removing access ends that person's sessions (a request with an old cookie gets 401);
  - only the Owner makes or removes an Admin, and an Admin is refused;
  - nobody changes the Owner's role;
  - nobody changes their own role;
  - nobody changes the Owner's role or access, the Owner included; an Admin taking an Admin's access is refused with a reason (not a 500);
  - the Owner or an Admin changes a role and adds a permission, and Sales, the PM, the GC and Crew are refused;
  - a fixed lock is refused with its reason;
  - an added permission shows who and when, and can be removed;
  - on a crew record the GC changes the pay rate, and pay-to and terms are refused;
  - the commission section has no payment amount or clearing date, and is refused to anyone except the Owner, an Admin and that person;
  - devices and last active are your own only, unless you are the Owner or an Admin;
  - every change above has an audit row.
- [ ] The same refusals hold through direct SQL as a member, where the database guards them.
- [ ] `npm run typecheck`, `npm test`, `npm run test:integration`, `npm run words:check`, `npm run secrets:check` and `npm run licenses:check` pass.
- [ ] The `teamhub-people-*` pixel cases still pass, or a new case is added for the coordinator.

## Decisions from the plan gate (2026-12-09)
- **Devices:** a device label from the user agent, plus the last-seen time. Never the IP address.
- **Commission projection:** its keys must not match the A16a company-total detector (`*Total*`). It is one person's per-job list.
- **Words:** every new string gets its English and Español rows.
- **Ending sessions:** A46 calls the existing `revokeSessions(auth, userId, companyId)` (`server/auth.ts:149`) directly and adds no wrapper (the coordinator and the A24 lane, 2026-12-09).
- **A15b's `GET /commission` is not changed here.** It gives Sales `payment_cents`; asked of the coordinator, since A15b's row allows "the installment".

## Tickets
- **T1, server rules and audit.** Owns `server/api.ts` (members), migration `047_people.sql` if needed, and `tests/integration/a46-people.test.ts` (rules part). Check: `npx vitest run --config vitest.integration.config.ts tests/integration/a46-people.test.ts tests/integration/a14-roles.test.ts tests/integration/a13-people.test.ts`.
- **T2, sessions, devices and invite language.** Owns `server/auth.ts`, `server/people.ts` and the tests it adds to a46-people. Depends on T1 (the same test file and member routes), so it runs after T1.
- **T3, commission projection.** A new read in `server/people.ts` or a new `server/people-commission.ts`, with its tests and the sweep. Depends on T2 (the same file), so it runs after T2.
- **T4, the screen.** Owns `app/pages/team/people/`, `app/routes.ts`, `app/shell/people.ts`, the word rows and any visual case. Depends on T1 to T3. Before building, find how an earlier port (for example A16a's or A39a's live pages) went live without changing the sample build's reference pictures, and follow that pattern.

## Open questions
- The name of the shared "end every session" function with A24 (screens lane). Ask through the coordinator.
- Whether the expired-crew-document block on readiness already exists. T1 checks; if it is missing, it is added and tested in T1.

## Parked 2026-12-09
Carson decided on 2026-12-09 that Rooftec is a private, single-user app for now. A46a is parked on this branch with no pull request.

Done:
- T1 to T3 are built;
- the review findings are fixed;
- three clean integration runs (123 of 123).

The invite security hole was split out as its own hotfix (PR 87).

Open when it resumes:
- **The per-job commission amount** is floored at 0.00. Should it instead equal the sum of A15b's netted `payable` for that job? `netLines` carries negatives forward, so the two differ: 100.00 against 0.00 for a payment, reversal and adjustment; 164.00 against 159.00 in the test. A decision for the A15b owner.
- **Merge main**, and run the sweeps again with View as (A16b).
- **Add** the task record, the change note and the done gate.
