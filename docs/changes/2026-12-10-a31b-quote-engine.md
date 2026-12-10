## 2026-12-10: A31b engine, withdraw, compare, signed copy and valid-until at approval on the server

- **Scope:** the server side of A31b only. Migration 059 (`estimate_version.withdrawn`, the guard's withdraw and valid-until rules, `quote_signed_copy`), `server/quotes.ts` (approve with `validUntil`, withdraw, compare, signed copy), `packages/domain/src/quote-compare.ts`, `server/job-scope.ts` (the `compare` key), the export and `docs/spec/data-model.md`. No screen, no golden value, no new action. Task record: [A31b-engine](../tasks/A31b-engine.md).
- **Carson, 2026-11-16 (question 4):** "It can be typed when a quote is approved." 2026-11-17: price-hold days (CLK-10) is 30; the Approve sheet starts the date at the approval day plus 30 and whoever approves can change it; a new date on an approved version is a new version (W11). The same field serves a change-order version at its approval (question 6, D1).
- **Ours (A31a lane, 2026-12-10, recommended option), for Carson to overrule:**
  - A withdrawal is written as the `returned` state with `withdrawn = true` (plan: "withdraw returns the version to its preparer"), so no new state value: only the version's preparer may write it, only while the version waits for approval, only on a quote version (a change-order version is returned or voided by the Owner or an Admin). It is terminal, so it uses up its version number; the preparer prepares a new version from the live draft. The design says "version N is a draft again".
  - With hold days unset and no typed date, approval keeps a null valid-until (today's path); question 4's "the Approve step asks for it" is the screen's job. A typed date has no upper bound (CLK-11 unset).
  - A signed copy may be attached while the version is approved or issued by the Owner, an Admin or the member who handed it over; it is downloaded by the Owner, an Admin or its uploader. Acceptance is still recorded by the Owner or an Admin.
  - Compare reads the stored customer view only: no cost, and no amount for a role whose customer amounts are withheld. The stored view has no discount or warranty line, so compare has none.
  - `t12-schema.test.ts`: "approval day + hold days + 1 is refused" became "a date before the approval day is refused" (question 4 makes a typed date valid). No golden value changed.
- **Held back:** the screen (after A28); Sales "submit for approval with a note" (prepare is submit today); the agreement's signed copy (A32b).
- **Open items:** under "A31b" in `docs/plan/open-items.md`.
- **Checks:** see the task record.
