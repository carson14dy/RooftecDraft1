# Brief: gates 2, documents and money never stop the Owner

Project: Rooftec
Tier guess: L (money)
Skill stack (DYT Brain, Skill stacks): Feature build

## Goal
On quotes, approvals, change orders, payments, commissions, the price book and sending customer documents, the Owner is never stopped by a rule. The screen shows a warning that names the rule and what is missing, with Acknowledge; the acknowledgement is recorded in the job's history; the action then goes through.

## Why
Carson DeYoung, 2026-12-16: "For legal things I want an acknowledge button but nevers stops you. Only warns with acknowledge" and "I want that for the entire rooftec app as well. Nothing for the owner should be blocked". Rooftec is private to its Owner (2026-12-14), so a stop protects no one but slows Carson.

## Scope
- In: every W, V and X row of [docs/tasks/gates2-documents-money.md](../tasks/gates2-documents-money.md); customer documents printing "unknown" and "estimate, not measured"; the spec rule text each change touches; tests per converted block.
- Out: legal gates (legal 1: consent, cancellation, notice, executed copy, Spanish wording, agreement execution); closeout and every non-money area (gates 3); sign-in security; CURRENT_STATE.md until the last PR.

## Context pointers
- Inventory and plan: `docs/tasks/gates2-documents-money.md`.
- Existing nonblocking warnings: `packages/domain/src/warnings.ts` (they never need an acknowledgment and never change a total; the new block is for rule stops, not these).
- Shared "warn + Acknowledge" block: built by legal 1 (migration 340-349). Use it; build no second one.
- Pattern for a one-step path: `server/quotes.ts` change-order prepare (`changeOrder` in the prepare body).

## Constraints
- Money code in `packages/domain` keeps its results: unknown stays unknown, never zero, never a made-up number.
- Accepted and executed versions stay immutable (invariant 2); the new-version path is one step.
- The audit trail and sample-job labels stay.
- Existing pixel references stay at 0 different pixels, or the PR lists the case.
- Changing an expected golden value or a test that asserted a refusal needs Carson's dated line in that PR's change note; the 2026-12-16 quotes are that line for the refusals named in the inventory.

## Acceptance checks
For each converted block:
- [ ] the action succeeds after Acknowledge (integration test);
- [ ] the acknowledgement is in the job's history (integration test);
- [ ] without Acknowledge the response is the warning, naming the rule and what is missing, and nothing is written;
- [ ] the money result is unchanged (unit or golden test).
- [ ] `npm run typecheck`, `npm test`, `npm run test:integration` (the touched files) and `npm run secrets:check` pass.

## Open questions
Listed in [docs/plan/open-items.md](../plan/open-items.md), "Gates 2, documents and money (2026-12-16)".
