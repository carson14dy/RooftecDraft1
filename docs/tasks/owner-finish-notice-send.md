# Task record: Owner finish, the stored notice of cancellation sent on its own

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | The Owner sends the stored door-to-door notice of cancellation on its own from the Agreement tab, through the delivery engine at $0, on an executed agreement. |
| Tier | L (a legal notice; the delivery engine). Plan gate passed 2026-12-14. |
| Approved | Carson DeYoung, 2026-12-14 (owner-only direction), through the coordinator. |
| Branch | `claude/owner-finish-notice-send`, from main at `58dfee88`. |
| Goal and files | See the [brief](../briefs/owner-finish-notice-send.md) and the [change note](../changes/2026-12-14-owner-finish-notice-send.md). |
| Effort, provider wait, user wait | Not measured |
| Wall clock | Not measured |
| Cost | $0: no paid service, no package added. |

## Checks and defects

| Check | Result |
|---|---|
| `npm run typecheck` | exit 0 |
| `npm run port:check` | 109 generated files match |
| `npm run words:check` | ok: 7853 keys in each language |
| `npm run secrets:check` | no credentials found |
| `npm test` | 326 files passed, 1 skipped; 6144 tests passed, 1 expected fail, 5 skipped, 1 todo |
| Integration (local PostgreSQL 16 + PostGIS; CI uses 18): `owner-finish-notice-send` (10 tests, new), `t13-*`, `t14-delivery-sql`, `t15-delivery-sql`, `a38a-link-kinds`, `table-guard`, `a33b3`, `a38-link-page`, `a16b`, `a14-roles` | 23 files, 260 tests passed |
| Integration, wider: `t14*`, `t15*`, `a29*`, `a31b*`, `a34a*`, `a45*`, `owner-reach*`, `a33*`, `a60*`, `f12*` | 66 files passed, 1 failed: `t14-work-day` (table grants list includes the local `postgres` superuser; a local-cluster effect on a table this task does not touch; CI's database is the evidence of record) |
| Pixel gate | Not run: it runs the sample build, which shares nothing with the live Agreement page (`app/sample/agreement-design.ts` and the generated board are unchanged) |
| End-to-end | Not run locally (no browser database); CI runs it |

Defects found while building: the version-issue branch of the hand-off and the outcome would have issued an approved version on a notice delivery had the version been approved (guarded by `isNoticePurpose`); the customer link page told a notice-only link to "print, sign and return" (no line now).

## Exit lines
None of the rev 17 exit lines is touched: no clock, deadline or notice wording changes.
