# Task record: A31b engine, withdraw, compare, signed copy and valid-until at approval on the server

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | A31b of the app plan (`docs/plan/rooftec-app-plan.md`, "A31b · Project: quote, compare, withdraw, signed copy, valid-until"), engine only, tier L (money, clock, a migration): withdraw by the preparer, compare two stored versions, a signed copy of a sent version, and valid-until typed at approval (question 4). The screen waits for A28 |
| Approved | The coordinator's queue, 2026-12-10, under Carson DeYoung's standing approval of working through the plan's tasks in order (2026-11-06). Brief `docs/briefs/a31b-quote-engine.md` (plan gate passed 2026-12-10). Migration 059, the lane's spare in its 050–059 block |
| Goal | The brief's acceptance checks: typecheck; unit and database suites pass with the golden fixtures unchanged; `tests/integration/a31b-quote-engine.test.ts` passes; secret, licence and constants checks pass |
| Branch | `claude/a31b-quote-engine` (from main `4b3c511`) |
| Effort | Not measured |
| Wall clock | Not measured |
| Provider wait, user wait | Not measured |
| Cost | $0: no paid service, purchase or package. Model usage is Carson's own |
| Exit lines | F.8 ($0 new spend): passed. W11 (a new valid-until on an approved version is a new version): passed (`a31b-quote-engine`, the approved date never changes). Invariant 2 (accepted versions stay as they are): passed (signed copy and withdraw refused on an accepted version; the guard keeps every frozen column). Invariant 6 (unknown is not zero): passed (`quote-compare` unit tests). B1.5 (unauthorized access is denied server-side): passed for the new routes (`a15-sweeps` reaches them with real ids; `a31b-quote-engine` role tests). No other rev 17 exit line is touched |
| Golden fixtures | FX05, FX06, FX07, `25-square`, `two-mode`, `stale-price` unchanged: no file under `fixtures/` or `docs/spec/acceptance-pack.md` changed |

## What was built

- **Migration 059** `db/migrations/059_quote_withdraw_signed_copy.sql`: `estimate_version.withdrawn` (a withdrawal is `draft -> returned` with the flag, only by the version's preparer, `app_user_id() = prepared_by`, only on a quote version); the approve branch of `estimate_version_guard()` accepts a typed `valid_until` on or after the approval's local day (null only while hold days is unset), never changed after; `valid_until_needs_hold` replaced by `valid_until_needs_approval`; `quote_signed_copy` (append-only, RLS, grants and triggers like `change_order_return_file`). Schema-only dumps are identical whether 059 is applied in name order or after 060–080, as a deployed database applies it.
- **Approval** `server/quotes.ts`: optional `validUntil` on approve, for quotes and change orders; with no typed date the default is computed in SQL as before, so the stored document is the same; a date before the approval day is 400; the stored document prints the typed date.
- **Withdraw** `POST /quote-versions/:id/withdraw` (`estimate.prepare`): the preparer, while draft, quote versions only; reason typed or "Withdrawn by the preparer"; no "returned" notice; the detail and list show withdrawn.
- **Compare** `packages/domain/src/quote-compare.ts` and `GET /quote-versions/:a/compare/:b` (`estimate.read`, job scope): stored customer views only, never a re-price; state, pricing mode, sections, base, extras, total, work not included, valid-until; amounts are structured fields, withheld by `stripAmounts` (`server/job-scope.ts`, the `compare` key) for the General contractor and Sales on another rep's job.
- **Signed copy** `POST` and `GET /quote-versions/:id/signed-copy` (`delivery.handover` to attach, `estimate.read` to download): while approved or issued, by the Owner, an Admin or the member who handed the version over; download for the Owner, an Admin and the uploader, byte-identical; the route answers 403 or 409 before the guard. In the export (CSV, `signed-copies/`, manifest) and `docs/spec/data-model.md`.

## Checks (2026-12-10)

| Check | Result |
|---|---|
| `npm run typecheck` | Passed |
| `npm test` | 208 files passed (1 skipped); 3,614 tests passed, 5 skipped, 1 to do |
| `npm run secrets:check`, `licenses:check`, `constants:check` | Passed (1,941 files; 182 production packages, no copyleft; constants v0.6) |
| Integration (builder, steps 3–5) | 32 files, 551 tests passed: `a31b-quote-engine` (28), `a15-sweeps`, `a15-job-scope`, `t12-*`, `t9-export-restore`, `a31a-quote-engine`, `a12b-roundtrip`, `t15*` |
| Full `npm run test:integration`, local (head 26885b2) | 140 of 143 files, 1,957 of 1,963 tests. Four failures were the review-fix tests running against code loaded before that fix landed mid-run (they pass in the fixer's run, 49 of 49); `a53-backups.test.ts:86` fails on main too (local `rooftec_auth` password, an environment issue); `a20b-search.test.ts:151` passed in CI on the merged head |
| Review fixes (head 2fd8b3f) | Compare answers 404 for another project's version; a blank withdraw reason takes the default; a signed-copy replay with the same key returns the stored copy before the state check; the download sends `x-rooftec-file-sha256`. `a31b-quote-engine` and `a15-sweeps`: 49 tests passed |
| After merging main `78eb919` (head 3f20dfb) | `npm run typecheck` clean; `npm test` 3,755 passed, 5 skipped, 1 to do; CI on 3f20dfb: 16 jobs passed, 2 skipped (Node 26 checks, end-to-end, the three integration shards on PostgreSQL 18, pixel gate, canvas checks). No migration above 059 touches the guard, valid-until or the state enum |
| Upgrade check (done gate) | A database migrated by main to 121 and seeded with 12 versions (draft 1, returned 1, approved 2, issued 1, accepted 4, declined 1, voided 2; change-order versions approved and accepted) took 059 from this branch: only 059 applied; state counts and every `valid_until` unchanged; `withdrawn` false on all rows; all 54 `estimate_version` constraints validated (1,498 in the schema, 0 not); its schema-only dump equals a fresh name-order install's (27,461 lines each) |
| Local full run on the merged head (3f20dfb) | 149 of 150 files, 2,027 of 2,033 tests; the 6 failures are `t9-backups.test.ts`, which needs the backup tools (age, rclone) CI installs and this container lacks; it passed in CI. `a20b-search` passed |
| Review | Steps 1–2: no finding beyond nits (no upper bound on a typed date; route pre-check, done in step 5). Steps 3–5: pass, nits only; four fixed (above), two recorded as open items (free text on compare; no upper bound) |

## Ours, for Carson to overrule

- A withdrawal is a returned version marked withdrawn, and it uses up its version number; the design says "version N is a draft again".
- `t12-schema.test.ts`: its case "approval day + hold days + 1 is refused" became "a date before the approval day is refused", because question 4 makes a typed date valid. No golden value changed.
