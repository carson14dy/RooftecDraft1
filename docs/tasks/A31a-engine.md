# Task record: A31a engine, the quote version's changed-price list and approval rules on the server

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | A31a of the app plan (`docs/plan/rooftec-app-plan.md`, "A31a · Project: quote, the version life on the new screen"), engine only, tier L (money): the Approve sheet's changed-price list (plan 1.4c part 7) on the quote version detail, and tests of the approval rules. The screen (`app/pages/project/quote/`) waits for A28 |
| Approved | The coordinator, 2026-12-10, under Carson DeYoung's standing approval of working through the plan's tasks in order (2026-11-06). Brief `docs/briefs/a31a-quote-engine.md`. No migration (059 stays spare in the 050–059 block) |
| Goal | The brief's acceptance checks: typecheck clean; `tests/unit/quote-changes.test.ts` and `tests/integration/a31a-quote-engine.test.ts` pass; the unit suite and the database suite pass with the golden fixtures unchanged; secret, licence and constants checks pass |
| Branch | `claude/a31a-quote-engine` (main at `04ebe51` merged in) |
| Effort | Not measured |
| Wall clock | Not measured |
| Provider wait, user wait | Not measured |
| Cost | $0: no paid service, purchase or package. Model usage is Carson's own |
| Exit lines | F.8 ($0 new spend): passed. Invariant 2 (accepted versions stay as they are): passed (`a31a-quote-engine` test 5). Invariant 3 and R8 (only measured values reach the customer): not touched; the list is internal and never printed. Invariant 6 (unknown is not zero): passed (`quote-changes` unit tests: an unset default reads unknown with its reason). B1.5 (unauthorized access is denied server-side): passed for this route's new field (`a15-sweeps`, `a15-job-scope`, `a31a-quote-engine` test 7 and the withheld-amounts test). No other rev 17 exit line is touched. The plan's "re-pointed `t12`" test line: not run (it belongs to the screen half, after A28) |
| Golden fixtures | FX05, FX06, FX07, `25-square`, `two-mode`, `stale-price` unchanged: no file under `fixtures/` or `docs/spec/acceptance-pack.md` changed |

## What was built

- **Domain** `packages/domain/src/quote-changes.ts`: `changedPrices()` lists every price used on a version that differs from its default (PRC-1 on a cash direct-rate quote, PRC-2 on an insurance one, LAB-1 to LAB-4 when a section is in scope, and the version's own choices LAB-6, LAB-7, PRC-8, PRC-11 and PRC-4), with the default by its ID, the price used, who and when; an unset default reads unknown with its reason. `withoutCostAmounts()` keeps a changed cost's line, who and when for a role without `cost.read` and drops its amounts; `withoutAmounts()` does the same for every line when customer amounts are withheld. `sectionScope()` is extracted from `draft.ts` unchanged and exported.
- **Settings** `server/settings.ts`: `defaultsAsOf(c, versionId)` reads the company defaults as of the version's preparation (constants.md plus the company list `setting_value` at or before the version's `created_at`, compared in SQL), with no custom price; `seamDefaultsAsOf` returns the synthetic base under the test seam (`server/api.ts`).
- **Detail** `server/quotes.ts` `detail()`: adds `changedPrices` (custom-price origins from `custom_rate_visible`, the latest row at or before preparation and only when its value matches the version's; the preparer for the version's own choices). Costs are stripped without `cost.read`; `server/job-scope.ts` `stripAmounts` withholds every amount on the list when the route withholds customer amounts (General contractor, Sales on another rep's job).
- **Comments** `server/authorize.ts:63-64`: `estimate.approve` is Owner/Admin and the Project manager (the access table, `packages/domain/src/access.ts:172`); `estimate.accept` is Owner/Admin.

## Checks (2026-12-10)

| Check | Result |
|---|---|
| `npm run typecheck` | Passed |
| `npx vitest run tests/unit/quote-changes.test.ts` | 9 passed |
| `npm test` | 199 files passed (1 skipped); 3,377 tests passed, 5 skipped, 1 to do |
| `npm run secrets:check`, `licenses:check`, `constants:check` | Passed (1,836 files; 182 production packages, no copyleft; four generated files match constants.md v0.6) |
| Integration, first full run (head 36c44f3, PostgreSQL 16 + PostGIS 3.4 locally) | 133 of 135 files, 1,783 of 1,787 tests: `a15-job-scope.test.ts:76` and `a15-sweeps.test.ts:364, :471, :542` failed (both pass on main): `changedPrices[].value` reached a role whose customer amounts are withheld. Fixed in cf8fbcd |
| Integration after the fix (head cf8fbcd) | `a15-job-scope`, `a15-sweeps`, `a31a-quote-engine`, `t12-quote-api`: 4 files, 76 tests passed. Full suite `npm run test:integration` on a fresh database: 135 files, 1,788 tests passed (1,219 s) |
| After merging main `e5cb610` (A29) | `npm run typecheck` clean; `npm test` 3,377 passed, 5 skipped, 1 to do; integration `a15-sweeps`, `a15-job-scope`, `a31a-quote-engine`, `t12-quote-api`, `a29-lead-engine`, `a47-purge`, `t9-export-restore`: 7 files, 190 tests passed |
| Done gate round (head 634754f) | Real defaults path tested without the seam (a custom PRC-1 reads the constants default, an unset LAB-4 default reads unknown, never a 500); LAB-2 and LAB-4 origins name who and when; the preview test pins its two differing lines (approval date, valid-until) and every amount. `npm run typecheck` clean; `npm test` 3,377 passed; integration `a31a-quote-engine` and `a15-sweeps`: 2 files, 30 tests passed |
| After merging main `9c185e0` (A49, A32b, CI sharding) | `npm run typecheck` clean; `npm test` 3,512 passed, 5 skipped, 1 to do; integration `a31a-quote-engine`, `a15-sweeps`, `a15-job-scope`, `t12-quote-api`, `a18-settings`, `migrations`: 6 files, 93 tests passed |
| After merging main `6119d7a` (A27a) | `npm run typecheck` clean; `npm test` 3,596 passed, 5 skipped, 1 to do; integration `a31a-quote-engine`, `a15-sweeps`, `t12-quote-api`: 3 files, 58 tests passed. The non-seam test now derives the constants.md defaults from `settingsFromConstants()` instead of typing them |
| Review | Two reviews. First (no blocker; one should-fix for these records, three nits): the SQL cutoff and the role-refusal assertion fixed, the concurrent-write limit recorded as an open item. Second, of the fix commit cf8fbcd: pass, one nit (free text on the list) recorded as an open item |

## Ours, for Carson to overrule

- The plan's "preview equals stored PDF lines": the approved preview equals the stored PDF text; a draft preview differs only in the approval-dated lines (the date and valid-until line), which approval fills in.
- Supplier prices are not listed (the pricebook is the company list); defaults are read as of preparation for the company list and custom prices only. See the change note.

## Defects

- The changed-price list first leaked customer amounts to roles whose amounts are withheld; the brief's dated reading that it added no exposure was wrong (the route's `stripAmounts` removes keys by name). Caught by the existing amount sweeps, fixed at the shared withholding step.
- CI on b6bbddb failed once in A29's `a29-lead-engine.test.ts:302` (shard 2, no A31a file): the test's `lead()` drew a random street number, and a repeated address reuses that property's open job, which may carry an earlier opt-out. Fixed in the test: a counter gives each lead its own address, and the opt-out point query filters `kind = 'phone'` with an order. 29 of 29 passed twice locally after the change.
