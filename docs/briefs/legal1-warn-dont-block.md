# Brief: legal 1, warn don't block (Montana jobs sign and move on)

Project: Rooftec
Tier: L (the agreement gate, the cancellation clocks, a migration)
Skill stack: Feature build

## Goal
A job whose paperwork rule set is unknown (today every Montana job, and a job with no area in a company with areas) can be prepared, signed, executed and moved on to the deposit, orders, work and closeout. Wherever the hold used to stop things, the screens show a plain warning instead, and they show the federal 3-business-day cancellation reminder (FTC Cooling-Off Rule, 16 CFR 429) with its date labelled "federal rule only".

## Why
Carson, 2026-12-16: "We don't need legal rules. It's just a personal use private app". Asked to choose the scope, he chose "Warn, don't block (Recommended): Missoula jobs (real and sample) can be signed and move on. Where a Montana value isn't set, the app shows a warning instead of stopping, and shows the federal 3-day cancellation reminder that applies everywhere. Nothing invents Montana values."

## Scope
- In:
  - Lift `requireRuleSet` (server/agreements.ts:123, called at :1113 preview, :1140 prepare, :1531 execute).
  - Freeze the rule set on the agreement at prepare (new column), so later reads and the database guards branch on the frozen value. Execute refuses `409 rule_set_changed` when the frozen value differs from the job's current rule set (void and prepare again), like `rules_pack_changed`.
  - Execution of an unknown-rule-set agreement writes the same three clock rows: `sd_signing` UNKNOWN (due_at null, a fixed reason: the state window is not set), `ftc` KNOWN from the federal pack lines CLK-4 and CLK-5 (company zone, CLK-1, as `deadline_clock_guard` requires; decided in A60c/251), `hold` UNKNOWN with a fixed reason.
  - The storm notice (SDCL 37-24-51, South Dakota's) is never required on an unknown-rule-set agreement, whatever the storm and insurance answers; no storm clock and no storm paper for it.
  - The hold: computed release stays unknown; the Owner override is allowed on an unknown-rule-set agreement once the federal window has ended (today it waits for both windows, and the state window never ends because it is unknown). Oral-notice and acknowledgment checks stay as they are.
  - Screens: the agreement tab, the executed card (clocks), the hold card/override, and any status line that showed the held reason, show the warning and the federal reminder, English and Spanish, through the agreement word files.
  - The sample job's agreement step and its live words stop reading "stops at the agreement" (smallest change; see Constraints).
- Out:
  - Montana values MTR-1..MTR-5 (stay Unset, optional now). The Montana paper wording (the contract still prints the South Dakota/federal paper's lines: the void-rebate paragraph, the excise line; listed as an open item).
  - CLK-1 / time-zone work (the federal date counts on Central time, CLK-1; listed).
  - Anything that sends (nothing sends that did not before).

## Context pointers
- Gate: `server/agreements.ts:110-127`, read route `:995-1095` (`ruleSet` in the body), preview `:1110`, prepare `:1132`, execute `:1500-1700` (computeAgreementClocks at ~:1607, clock insert ~:1677), release `:1707-1730`, cancel `:1769-1820`; `holdOf` `:561`, `orderGate` `:605`; notice kinds `:386-387`, `:713`, `:1818`.
- Clocks: `server/clocks.ts:90-172` (`computeAgreementClocks`); domain `packages/domain/src/clocks.ts` (`holdReleaseAtMs`, `classifyCancellationNotice` ~:282 — an unknown window already treats a notice as a cancellation: keep, it protects the customer).
- Rule set: `packages/domain/src/rule-sets.ts`; storm requirement `packages/domain/src/agreement-gate.ts:97` (`noticesRequired`).
- DB (latest definitions): `deadline_clock_guard` 013_agreements.sql:996 (sd check :1044, hold check :1058-1080), `agreement_commit_check` 013:1106, `order_hold_allows` 013:1179, `agreement_guard` 251_job_zone_guards.sql:742 (hold_release :894-931, `windows_open` :924). Redefine in a new migration `db/migrations/340_rule_set_warn.sql`, copying each function from its latest definition and changing only what this brief needs.
- UI: `app/pages/project/agreement/rule-set.ts`, `bag.ts:285-290`, `data.ts:30`, `Agreement.tsx`, `executed.ts`, `words.ts` and the agreement word files (en, es); `app/paper/sample-job-live.ts:66`.
- Sample: `server/sample-job.ts:374-420`.
- Tests to rewrite (not delete): `tests/integration/a60c-area-clocks.test.ts:100-150` (the 409 cases become the new behaviour; "a Sioux Falls job works as before" untouched), `tests/e2e/a60c-area-clocks.spec.ts`, sample tests that assert `rule_set_unknown` (`tests/integration/sample-job.test.ts`, `sample-walk.test.ts`, `tests/e2e/sample-walk-front.spec.ts`): flip only the flipped assertions.
- Patterns: e2e helpers `approvedProject`, `prepareByApi`, `executedProject` and the override at `tests/e2e/a33d-agreement.spec.ts:65-245`; integration helpers `tests/integration/agreement-helpers.ts`.

## Constraints
- South Dakota jobs unchanged: same clocks, notices, gate, paper bytes and document hashes (the golden and PDF tests prove it).
- Never use South Dakota's state rule on an unknown-rule-set job (no 72-hour clock, no storm notice); never invent a Montana value; an unset value reads "not set", never a number.
- Accepted and executed versions stay immutable; the new agreement column is written at insert and never changes.
- The database guard for `sd_signing` keeps the 72-hour check for an SD agreement; an unknown row is allowed only on an agreement frozen unknown, and an agreement frozen unknown can never carry a known `sd_signing` row. An agreement on a job pinned SD can never be frozen unknown.
- Migrations only in 340-349. Do not touch 311-319 or the sample lane's seeding; PR #300 overlaps on the sample tests.
- New word keys in alphabetical place in each word file. No model names anywhere.

## Acceptance checks
- [ ] `npm run typecheck` exits 0; `npm test` passes.
- [ ] `npm run test:integration` (a60c, t13-*, a33*, sample-*, a15-sweeps) passes: an unknown-rule-set job previews, prepares, executes with three clocks (`sd_signing` unknown, `ftc` known with its federal last day, `hold` unknown), takes a payment, and the Owner override succeeds after the federal window; a pinned-SD job's clocks and hold are as before; a storm "yes" answer on a Montana job gives no storm notice; a draft frozen SD on a job now pinned unknown is refused `rule_set_changed`.
- [ ] `npm run test:e2e -- tests/e2e/a60c-area-clocks.spec.ts`: a Missoula job goes from the agreement through execution to a recorded deposit, with the warning and the "federal rule only" reminder showing on the agreement tab.
- [ ] `npm run constants:check`, `npm run secrets:check`, `npm run licenses:check` pass.
- [ ] Docs: `docs/plan/open-items.md`, `docs/spec/constants.md` (the Montana paragraph at :241), the gate/clock rule in docs/spec, `docs/changes/2026-12-16-legal1-warn-dont-block.md`, `docs/tasks/legal1-warn-dont-block.md` record Carson's words and choice.

## Open items (for Carson, none blocking)
- MTR-1..MTR-5 and counsel: optional now.
- The federal date counts on Central time (CLK-1, the company zone of record); Missoula is an hour behind.
- The contract paper on a Montana job still prints the South Dakota/federal paper's wording.
