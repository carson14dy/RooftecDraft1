# Spec packet

The build contract for Rooftec, drafted in Claude Code session 1 (task T1) on 2026-11-06 from [plan revision 19](../plan/rooftec-plan-rev19.md).

**Status: approved by Carson DeYoung on 2026-11-06**, together with [CLAUDE.md](../../CLAUDE.md). Changing a product rule or a golden fixture value needs Carson's approval.

## How to use it

- A task reads CLAUDE.md, then the files its stage needs (table below), then the plan sections those files cite.
- A spec states only what the plan states. Each line carries the plan's register ID (A1, S28, CG3, LP2 …) so it traces back to the plan. Whatever the plan leaves open sits in the file's **Open items** list, with the task that settles it. A task settles an open item with Carson, never by picking a value.
- Values live in one place: [constants.md](constants.md). Test cases live in one place: [acceptance-pack.md](acceptance-pack.md). Other files cite their IDs.
- Revision 19 is the plan of record. On 2026-11-06 Carson chose not to add the earlier reference documents (revision 17 and its companions), so revision 19's wording governs, its "Recorded" rows included. Carson's later decisions are dated in [CHANGELOG.md](../../CHANGELOG.md).

## Files

| File | Holds | Read it for |
|---|---|---|
| [data-model.md](data-model.md) | Entities, keys and data rules | T4 onward; every migration |
| [acknowledge.md](acknowledge.md) | Warnings that never stop an action: the Acknowledge button, its 409 and its record | Any task that would refuse an action |
| [permissions.md](permissions.md) | The starting role matrix and when each role arrives | T4, T5; Estimator and PM work in P03–P05 |
| [invariants.md](invariants.md) | The ten invariants every task tests | Every task |
| [b1-slice.md](b1-slice.md) | Stage B1: T4–T10 | Milestones P01 and P02 |
| [c-asphalt.md](c-asphalt.md) | Stage C: T11–T15, and pilot instrumentation (T17) | Milestones P03–P05, then before P06 |
| [photo-contract.md](photo-contract.md) | Photo capture, durability and the offline matrix | T8, T10 |
| [backup-restore.md](backup-restore.md) | Backups, the restore drill, export and its manifest | T9, T10 |
| [acceptance-pack.md](acceptance-pack.md) | FX01–FX16 and the other named test cases | Every task with tests |
| [permits-lead-source.md](permits-lead-source.md) | City Building Permits data as a lead source (LP1–LP5) | T7 (LP1), T16 (LP2) |
| [constants.md](constants.md) | Every rate, threshold, clock and setting, with its status and signer | T3 onward; every migration |

## Stage exit lines (rev 17 §7)

Every task cites the exit lines it touches and records each one as passed, failed or not run. Revision 17 does not number them and will not be added. These IDs, which session 1 assigned in the order revision 19 §19 lists the lines, are the reference.

**A**
- A.1 An actual current-state record.
- A.2 The selected stack and tenant/authorization design.
- A.3 Required inputs with owners.
- A.4 The source-rights and cost ledger.
- A.5 A bounded B1/C task spec.

**B1**
- B1.1 The correct property survives navigation and reload, with no stale previous-property responses.
- B1.2 Repeated creation is idempotent.
- B1.3 Records, blobs and exports are company-scoped.
- B1.4 Offline interruption preserves evidence.
- B1.5 Unauthorized access is denied server-side.
- B1.6 A restore drill passes before real customer records.

**B2 (and B2a)**
- B2.1 The source/use matrix reproduces.
- B2.2 Raw IDs and dates are preserved.
- B2.3 Missing or contradictory inputs never become facts.
- B2.4 Attribution and export behavior is verified.
- B2.5 No private contact data appears on a public map.

**C**
- C.1 Deterministic fixtures for units, mixed sections and pitches, waste and package rounding, unknown vs zero, stale prices, margin vs direct-rate separation and accepted-version immutability.
- C.2 Customer exports omit internal costs.
- C.3 No duplicate messages or events.
- C.4 Signatures and payments need matching evidence.
- C.5 Restart and no-payment branches work.
- C.6 Readiness and closeout are traceable.
- C.7 Missing measurements warn without blocking.

**F**
- F.1 No lost job, photo or payment records.
- F.2 No unresolved customer-visible pricing or version error.
- F.3 Correct tenant and role access.
- F.4 Recoverable retries and restarts.
- F.5 Exports reopen independently.
- F.6 Backup restoration is demonstrated.
- F.7 Discrepancies are logged.
- F.8 $0 new spend.

## Words used across the packet

- **Status of a value** (constants.md):
  - *recorded*: Carson's decision, as revision 19 records it;
  - *confirmed*: Carson confirmed it on a stated date;
  - *provisional*: a plan default waiting for signature;
  - *unset*: no value yet, and the app shows "unknown".
- **Data labels** (plan §5): *draft*, *inferred*, *measured*, *illustrative*. Only *measured* (or entered) values set a price, waste or order quantity, or print on a customer document.
- **Evidence modes** (invariant 10): *simulated*, *manual*, *live*. Only manual or live evidence satisfies a gate.
- **Stages**: Pilot; Pilot if a condition holds; Post-pilot; Later.
- **Owners** (plan §21): C Carson, I implementer, L counsel, T CPA, R roofing reviewer, FT field tester.
