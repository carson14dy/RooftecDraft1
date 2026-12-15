## 2026-12-15: owner6, a late cancellation notice is a request the Owner decides (Carson's answer 2)

Scope: Carson's answer of 2026-12-15 to "Does a cancellation notice the customer sends after both cancellation windows still count as a cancellation?": "2. research what other companies would do". Brief: [docs/briefs/owner6-late-cancellation.md](../briefs/owner6-late-cancellation.md); task record: [docs/tasks/owner6-late-cancellation.md](../tasks/owner6-late-cancellation.md). Migration 230 (block 230–239). **LAWYER: confirm with counsel.**

What other companies do (coordinator research, 2026-12-15; FTC Cooling-Off Rule, 16 CFR 429; SDCL 37-24-51):

- A notice mailed or sent inside the window counts even if it arrives later: the sent or postmark date controls.
- A notice sent after the windows is not a legal cancellation; contractors treat it as a request to cancel and either hold the customer to the contract or agree to release them, often keeping documented costs (materials already ordered) under the contract's own terms.
- If the notice of the right to cancel was never properly given, the window never started, so the cancellation counts.
- SDCL 37-24-51: the section number and its title ("Cancellation of storm damage roofing repair contract") were confirmed on the official table of contents (sdlegislature.gov) on 2026-12-15; its body was read only as a summary, so nothing here states its refund period or cost rules as fact. The summary gives the storm right **two** triggers: 72 hours from signing, or 72 hours from the customer being told the insurer denied the claim in whole or in part. The app stores the first (`sd_signing`, CLK-3) and no record of the second.

Decisions (recommended options, taken for Carson):

- **Inside a window, or not provably late: a cancellation exactly as today.** The cancellation route, its writes, the refund clock (CLK-8) and every guard are unchanged for it (the shared write is `cancelExecuted`, `server/agreements.ts`).
- **Provably late: a "late cancellation request".** Late only when all hold (`classifyCancellationNotice`, `packages/domain/src/clocks.ts`): a mailed notice's postmark is readable; the sent time is stated; the `sd_signing` and `ftc` windows both have a known end and the notice was sent after both; the notice of the right to cancel was given (the oral notice before execution and every signer's acknowledgment; execution already requires both, so this holds for every executed agreement today and is kept as a guard); and, on a job whose storm notice is required (storm or insurance yes, or either unanswered), the Owner states the insurer gave no denial in the 72 hours before the notice was sent. Anything else (an unknown window, an unreadable postmark, a storm job without that statement, a stated denial) is a cancellation.
- **The agreement stays executed** while a request is open or held: no new agreement state, so order holds, refunds, deliveries, the dashboard and the CPA export keep reading `cancelled` as final.
- **The Owner decides** on the Agreement page (new hand-written panel `app/pages/project/agreement/LateCancellation.tsx`): **Release the customer** (the agreement is cancelled through the same writes as a cancellation, with the request's own times, and the CLK-8 refund clock from the received time; the documented costs he keeps are recorded in exact cents, empty = not stated, never 0) or **Hold to the contract** (the agreement stays executed; a held request can be released later). A second request is refused while one is undecided.
- **The kept costs are a record only:** the refund owed stays as the ledger computes it (`refundObligation`: unknown, pending counsel, while the restocking and emergency-repair amounts are unset).
- **History:** `cancellation_request` and `cancellation_decision` are append-only (no update, delete or truncate), row-level security by company, `audit_row`; both are in the company export and in the job's History tab (the decision as a money row, since it may carry the costs kept). A second hold on a held request is refused (`already_held`).
- **The insurer question:** the generated cancellation sheet cannot ask it, so on a storm-notice job whose windows have both passed the panel asks first ("No denial in those 72 hours" / "Denied, or not known", the default); only the first sends `insurerDenial: "none_within_72_hours"`.
- **Not changed:** any clock value, CLK constant, notice wording, template, stored document or golden fixture; already-cancelled agreements are not revisited.

Open:

- A request still open when an in-window cancellation is later recorded stays in history with no decision (the agreement is cancelled, so it takes none).

Open for counsel:

- The whole late-request rule, and whether a release must follow the statutory refund day: the refund day runs from the received time, so a release decided long after receipt can show a refund day already past.
- The Owner's insurer-denial statement as the only way a storm or insurance job's late notice becomes a request.
- The SDCL 37-24-51 summary also names a 10-day return of payments and a restocking-fee and emergency-repair allowance; the storm refund constant stays unset until Carson signs it.
- The panel's Spanish rows are unreviewed by a Spanish speaker.

Checks:

- `npm run typecheck`: pass.
- `npx vitest run packages/domain/test/owner6-late-cancellation.test.ts tests/unit/owner6-late-cancellation-panel.test.ts tests/unit/a33c-agreement-bag.test.ts tests/unit/a33d-agreement-save.test.ts`: 4 files, 73 passed.
- `npm test`: 329 files passed, 1 skipped.
- `tests/integration/owner6-late-cancellation.test.ts` (9 tests, including the job History holding the request and decisions with no kept-costs figure, and no money row for Sales) and the export list in `tests/integration/t9-export-restore.test.ts`: passed in CI (PostgreSQL 18 + PostGIS). The "notice not properly given" case is covered by unit tests only: the execute gate refuses such an agreement, so the API cannot build one.
- Defects found and fixed: the review found the truncate case would fail (truncating the request table alone is refused first by its foreign key; the test now truncates both); CI found the route sweep (`tests/integration/a15-sweeps.test.ts`) could not fill the decision route's `:requestId`, so it now maps it and seeds one request row; the end-to-end build found the panel vanished after a release, so the request and its decisions now stay on the page, read only.
- `tests/e2e/owner6-late-cancellation.spec.ts`: the page flow on a storm-unknown job: the insurer question, "No denial", the cancellation sheet, the late request (agreement still executed), hold, release with $1,250.00 kept, the agreement cancelled and the history still shown.
