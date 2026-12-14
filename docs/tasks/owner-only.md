# Task record: Owner-only mode and Owner password recovery

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | Owner lane 1: make the app private to its Owner. Brief: [docs/briefs/owner-only-mode.md](../briefs/owner-only-mode.md). |
| Approved | Carson DeYoung, 2026-12-14: "for now lets just focus on making the app a private app for just me as the owner with the ability to access and do everything ... dont focus on other roles." The coordinator started this lane the same day. |
| Tier | L (auth). It ran through the mission skill, with the advisor's plan gate and done gate. No strike gate was needed. |
| Goal | Only the company's Owner signs in or keeps a session; adding people and companies is refused; View as stays; free Owner recovery. |
| Branch | `claude/owner-only-mode`, from main `7758b3b2`; pull request 237. |
| Files | `server/auth.ts`, `server/api.ts`, `server/people.ts`, `server/viewer.ts`, `server/app.ts`, `server/cli.js`, `server/db-logins.ts`, `db/migrations/130_owner_only.sql` (new), `app/paper/signin-live.ts`, `playwright.config.ts`, `deploy/docker-compose.yml`, `deploy/.env.example`. Tests: `tests/integration/owner-only.test.ts` (new), `tests/unit/owner-only-env.test.ts` (new), `tests/integration/helpers.ts`, `tests/integration/table-guard.test.ts`, `tests/unit/db-logins.test.ts`. Docs: constants.md, permissions.md, CURRENT_STATE.md, open-items.md, `infra/aws/README.md`, change note. |
| Migration | 130 (block 130-134): `auth_owner_company_id(text)`, `auth_owns_company(text, uuid)`. |
| Effort | Not measured |
| Wall clock | Not measured |
| Provider wait, user wait | Not measured |
| Cost | $0 new spend. CI billed minutes: not measured. |

## Checks and defects
- **Local, on PostgreSQL 16 with PostGIS 3.4:**
  - `npm run typecheck`: clean.
  - Integration: `owner-only` (9 tests), `a24-sign-in`, `a13-people`, `a16b-view-as`, `a14-roles`, `table-guard` and `f12-db-logins` pass.
  - `secrets:check`: pass.
- **First build defect.** Migration 130's grants were not in `AUTH_GRANTS`, so the server refused to start ("sign-in holds more than sign-in needs"). Fixed in `server/db-logins.ts` and the table guard.
- **Sign-in refusal, observed.** 403 `{"code":"OWNER_ONLY","message":"Rooftec is private to its Owner for now. Only the Owner signs in."}`, with no `Set-Cookie` header and no `auth_session` row.
- **Reviewer.** Pass. One SHOULD-FIX: a non-Owner session from before the mode stayed usable on Better Auth's own routes. Fixed: the session is deleted at its next request. Two tests cover it.
- **Full local runs.** `npm test`: 6,095 tests passed. Integration: 199 of 201 files passed.
  - The two owner-only tests failed only in a run that overlapped the session fix, and pass on reruns.
  - `t14-work-day` fails only locally, because the superuser appears in its grant list.
- **Production smoke (local build).** The refusals, the "Access ended" page, the Owner landing on `/`, and the `reset-password` CLI from the built bundle all behave as written. Details are in the change note.
- **CI on `99c806b6`.** Every pull-request job passed: Node 26 checks, Playwright, sample smoke, integration 3 of 3 on PostgreSQL 18, pixel gate, canvas checks and OpenTofu.

## Exit lines
- G11 (revocable sessions; a revoked session is denied at its next connection): passed for the owner-only refusal. MFA is not built here.
- F.8 ($0 new spend): passed.

## Decisions
Each decision below is "Carson, 2026-12-14: build with the recommended option; he may change it later". They are recorded in [open-items.md](../plan/open-items.md), "Owner-only mode".
- **Mode.** An environment flag, on unless `off`, so it fails closed.
- **Who signs in.** Only the Owner. Other members see "Access ended".
- **Refused.** Adding people, adding companies, and switching to a company he does not own.
- **Recovery.** A CLI token valid 24 hours. A new token cancels earlier ones, and using it signs out every device.
