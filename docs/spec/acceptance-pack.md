# Acceptance pack

Approved by Carson DeYoung on 2026-11-06 (drafted in session 1).

- **Sources:** plan §19 (FX01–FX16, setup item 5, milestones), §8 (the 25-square case), §22 ("Arithmetic re-checked") and the register rows named below.
- **Exit lines served:** C.1, plus the lines listed with each fixture.

## Rules

- These are implementation requirements, not results.
- Amounts Carson has not recorded are synthetic test data, never defaults. No fixture sets overhead, margin, tax or billing policy.
- **Golden fixture set (setup item 5):** the 25-square case, pitch boundaries, mixed and unknown sections, a two-company tenant set, a 3 GB synthetic photo set, and FX01–FX16. All synthetic.
- **Where the files are built.** T3 builds FX03–FX05. Later tasks build the rest, as the milestone column below says.
- **Changes.** Changing an expected value needs Carson's sign-off on a dated line in [CHANGELOG.md](../../CHANGELOG.md) (N18-3).

## Values confirmed by Carson (2026-11-06, session 1)

| Case | Expected | Data |
|---|---|---|
| Labor, 25.00 net squares at 7.00/12 | $3,000.00 (25 × $100 + 25 × $20) | Recorded rates |
| Labor, 25.00 net squares at 6.99/12 | $2,500.00 | Recorded rates |
| Labor from 7.01/12 to 12/12 while the first band's upper bound is unset | Unknown, with a warning | Recorded rates |
| 15 squares at 6/12 + 10 at 7/12 | $2,700.00 ($1,500 + $1,200) | Recorded rates |
| 10 squares below 7/12 + 5 at 7/12 | $1,600.00 ($1,000 + $600) | Recorded rates |
| 15 squares at 6/12 + 10 at an unknown pitch | $1,500.00 known; total incomplete | Recorded rates |
| 25.00 net squares + 10% waste | 27.5 material squares; labor and billable squares stay 25.00 | Synthetic waste |
| Duration bundles for that case | 2,750 ÷ 32.8 = 83.84, so 84 | Duration coverage |
| A synthetic recipe declaring 3 bundles per square | 27.5 × 3 = 82.5, so 83. The Duration recipe never returns 83 | Synthetic recipe |
| Direct-rate, 25 billable squares | $9,250 cash; $10,500 insurance (before extras, unset customer pitch add-ons and tax) | Recorded rates |
| Cost-derived: D = $10,000, h = 10%, m = 20% | S = $10,000 × 1.10 ÷ 0.80 = $13,750 | Synthetic |
| Supplier invoice $4,000 less a $200 credit | $3,800 cost; the customer contract is unchanged | Synthetic |
| $10,000 contract; a settled $3,000 less a $500 refund | $2,500 net; $7,500 outstanding | Synthetic |
| The same deposit with the recommended cap on (10%, at most $1,000) | The $3,000 deposit is refused | Synthetic test setting |
| $10,000 + an accepted $1,200 change; settled $3,000 and $4,000, less a $500 refund | $11,200 contract; $6,500 collected; $4,700 remaining, which is not a receivable until invoiced | Synthetic |

## The 25-square case (§8)

This case must pass before anything else ships.

- **Labor.** At 7/12: $2,500 base plus the $500 pitch add-on, $3,000 in all. At 6.99/12 it stays $2,500. From 7.01/12 to 12/12 it stays unknown until the first band's upper bound is set (A1).
- **Customer price.** $9,250 cash at $370 and $10,500 insurance at $420, before any customer pitch add-on (those amounts are unset).
- **Materials.** 2,750 sq ft with 10% waste ÷ Duration's 32.8 sq ft per bundle = 83.84, rounded up to 84 bundles. A "3 bundles per square" shortcut gives 83, so the test catches the wrong coverage.
- **Customer exports** never include internal cost, overhead or profit.

## FX01–FX16

| Fixture | Milestone gate | Exit lines |
|---|---|---|
| FX01 Identity | P01 (nonvisual parts), P02 (stale responses) | B1.1, B1.2 |
| FX02 Tenant isolation | P01 (Owner and Crew); Stage C (Estimator and authorized PM) | B1.3, B1.5, F.3 |
| FX03 Quantities | P01 (T3 golden tests); P03 through the app | C.1 |
| FX04 Pitch | P01 (T3); P03 | C.1 |
| FX05 Pricing | P01 (T3); P03 | C.1 |
| FX06 Warning-only | P03 (draft quotes), P04 (finalized), P05 (material orders) | C.7 |
| FX07 Version chain | P04 (quote and document hash), P05 (work order and v2 impact list) | C.1, F.2 |
| FX08 Supplier exceptions | P05 | C.1, C.6 |
| FX09 Installments and refunds | P04 | C.3, C.4, C.5 |
| FX10 Change and receivable | P05 | C.4 |
| FX11 Crew and readiness | P05 | C.6 |
| FX12 Field recovery | P02 | B1.4, F.1 |
| FX13 Export and restore | P01 (isolated restore of records), P02 (full) | B1.3, B1.6, F.5, F.6 |
| FX14 Rights and provenance | B2a (T16) | B2.1, B2.3, B2.4 |
| FX15 Communications | P04 | C.3, C.4 |
| FX16 Specialist (later) | P08 | None from A–F; later stages |

- **FX01 Identity.**
  - One synthetic property holds a house and a detached garage as two Structures, each with its own RoofSections, and two repeat Projects.
  - Selecting a new property never shows a late response from the previous one.
  - A double tap, retry or second tab makes one Project.
  - A manual pin works with the geocoder off.
- **FX02 Tenant isolation.**
  - Owner and Crew requests across two companies cannot read or change each other's records, blobs, jobs, exports or signed links. Estimator and authorized-PM requests join from Stage C (Dec. 1).
  - A spoofed `company_id` and a cross-company foreign key are rejected.
  - A pooled connection never carries the previous request's company.
  - A role change applies at the next authenticated action.
  - Crew sees no price through the UI, API, attachments or cache.
- **FX03 Quantities.**
  - 25.00 net squares with 10% waste give 27.5 material squares, while labor and billable squares stay 25.00.
  - Duration at 32.8 sq ft per bundle: 2,750 ÷ 32.8 = 83.84, so 84 bundles.
  - A synthetic recipe declaring 3 bundles per square: 82.5, so 83. The Duration recipe never returns 83.
- **FX04 Pitch.**
  - 6.99/12 adds nothing; 7.00/12 adds $20 per square; 7.01/12 to 12/12 shows unknown with a warning.
  - 25 squares at 7.00/12: $3,000 labor.
  - 15 at 6/12 plus 10 at 7/12: $2,700. 10 below plus 5 at 7/12: $1,600.
  - 15 at 6/12 plus 10 unknown: $1,500 known, total incomplete.
  - A measured range that crosses the threshold, or an imported "7/12" read as [6.5, 7.5), never becomes an exact pitch.
- **FX05 Pricing.**
  - Direct-rate on 25 billable squares: $9,250 at $370 and $10,500 at $420, before extras, customer pitch add-ons (unset) and tax.
  - Cost-derived, synthetic: D = $10,000, h = 10% and m = 20% give S = $13,750.
  - The two modes never stack.
  - An unknown cost shows "floor not checked".
- **FX06 Warning-only.**
  - Omit the garage measurement and leave one pitch uncertain.
  - The warnings persist on the draft and finalized quote, the material order and allowed exports.
  - Finalizing needs no acknowledgment; approval and permissions still apply.
  - Approving a version whose total is unknown warns with Acknowledge for the Owner (Carson, 2026-12-16: "Nothing for the owner should be blocked"); the total stays unknown and the customer document prints "Total: not set". The signed fixture is unchanged: its `approveError` (`total_unknown`) is now the rule the warning names (`quote.approve_total_unknown`), and the answer is `409 acknowledge_required` until the Owner acknowledges.
  - The material-order half (FX06-m1) is signed 2026-11-16 by the advisor Carson named, as Carson delegated, and golden since A11 (`fixtures/golden/fx06-material-order.json`): the order carries the version's sixteen warning codes unchanged and has no acknowledge key.
- **FX07 Version chain.**
  - Approve and accept v1, then change a quantity, the pricebook and a manual measurement. v1, its document hash and its work and order instructions do not change.
  - An approved and accepted change v2 produces its impact list (CG10).
  - A replayed or late acceptance cannot pick another option or version.
  - An edit made against an old revision returns a conflict.
  - The work-order and impact-list half (FX07-W) is signed 2026-11-16 by the advisor Carson named, as Carson delegated, and golden since A9 (`fixtures/golden/fx07-work-order-impact.json`); its 10% waste is a test input, not the company's waste factor.
- **FX08 Supplier exceptions.**
  - These events all keep the original order and the accepted customer price: a wrong store, an expired price, a failed refresh, 70 of 84 bundles delivered, an accepted substitution, a return and a supplier credit.
  - On a failed refresh, the attempt time changes and the last good price keeps its time.
  - Readiness stays false while 14 bundles are outstanding. The 14 stay open on the original order, and a reorder covers only units the supplier cancelled or shorted, never fulfilled units.
  - A $4,000 supplier invoice less a $200 credit gives $3,800 cost and no change to the customer contract (synthetic).
  - An unknown price never becomes $0.
  - Signed 2026-11-16 by the advisor Carson named, as Carson delegated, and golden since A11 (`fixtures/golden/fx08-supplier-exceptions.json`, FX08-0 to FX08-5, eight cases), expected values unchanged.
- **FX09 Installments and refunds (synthetic).**
  - With the deposit cap off: a $10,000 contract at $3,000, $3,000 and $4,000. A settled $3,000 less a $500 refund leaves $2,500 net and $7,500 outstanding.
  - A duplicate webhook adds nothing, and pending or failed never settles.
  - A reversal changes the ledger and any readiness that depended on it.
  - With the recommended cap on (10%, at most $1,000), the same $3,000 deposit is refused.
- **FX10 Change and receivable (synthetic).**
  - $10,000 plus an accepted $1,200 change is $11,200.
  - Settled $3,000 and $4,000, less a $500 refund, is $6,500 collected.
  - The $4,700 remaining is not a receivable until invoiced.
  - Replaying the $4,000 event changes nothing, and a supplier credit changes cost only.
  - Signed 2026-11-16 by the advisor Carson named, as Carson delegated, and golden since A9 (`fixtures/golden/fx10-change-order.json`, FX10-c1 to c4): the final installment absorbs a change, and acceptance is refused in the order the fixture gives.
- **FX11 Crew and readiness.**
  - A tentative schedule, a crew decline, a reassignment, a partial delivery and a changed accepted scope each update readiness evidence and next actions.
  - Each clears only the facts it affects.
  - Confirmation needs evidence, not a calendar color.
  - Signed 2026-11-16 by the advisor Carson named, as Carson delegated, and golden since A11 (`fixtures/golden/fx11-readiness.json`, thirteen cases), expected values unchanged. FX11-3 stands as written: a crew reassignment clears the crew and crew-documents lines only, and the database matches it (`schedule_run`, migration 031); a parity test holds the rule code and `readiness_blockers` to each case.
- **FX12 Field recovery.**
  - Capture 20 photos offline, cut the network, restart the browser and the phone, reconnect and retry: one original and one evidence record each.
  - Corrupt, oversized or mismatched uploads are rejected with a recovery path, and the queued and failed states show.
  - Photos queued when a crew member's access ends are kept for recovery.
  - Run it on both real pilot phones, including at low storage.
- **FX13 Export and restore.**
  - Export a readable PDF, CSV and the permitted photos with original IDs, units, versions and a manifest: counts, sizes, SHA-256 hashes and the attachments left out.
  - Reopen it without Rooftec.
  - Restore the database and photos into an isolated environment. Reconcile counts, hashes and relationships, and prove tenant access afterward.
  - A hash proves bytes, not a signature.
- **FX14 Rights and provenance.**
  - A denied measurement or export right blocks that source use, while private entry and quote finalization still work.
  - A map or public-history outage shows "unavailable".
  - An illustrative Blender value cannot fill a measured field.
  - Imported text cannot run tools or expand permissions.
  - A read route that gives a City owner name to the General contractor or Crew, or an owner's mailing address or a contractor name to anyone but Owner/Admin, fails in CI.
- **FX15 Communications.**
  - Approval revoked after queueing suppresses the send.
  - A duplicate completion event sends once.
  - A simulated message is labeled and cannot satisfy a real gate.
  - A reminder stays a draft until Owner/Admin review.
  - Opted-out recipients, and reminders for paid or cancelled items, are suppressed.
  - An expired, revoked or wrong-audience link is denied.
- **FX16 Specialist (later).**
  - Stale radar, a cancelled warning, incompatible units, incomplete history and a point report near a property all keep their source distinctions.
  - Held-out phone and drone tests record attempted, rejected and usable outputs, errors and recovery effort.
  - No accuracy number or damage probability is invented.

## Other named test cases

These come from the plan. Where Carson has not confirmed a value, it is marked "plan value".

| Case | Expected | Source | Task | Status |
|---|---|---|---|---|
| Lidar reprojection | A synthetic 7/12 plane reads 7/12 whether the input arrives in EPSG:3857 or EPSG:6343, never 5.08/12 | F3 | T16 | Plan value |
| Lien deadline | Last work June 3, 2027 shows October 1, 2027 | C11 | T14 | Plan value |
| Progress invoice | After a $925 deposit (10% of $9,250), 40% progress shows $2,775 due | A7 register row | T14 | Plan value |
| Holiday clocks | A Friday 5 p.m. signing before a Monday holiday yields the correct SD and FTC deadlines: S31-V1, signed Friday 2027-05-28 at 5:00 p.m. CDT before Memorial Day, gives the SD window ending 2027-05-31T22:00:00Z and the FTC window ending 2027-06-03T05:00:00Z, with the hold unknown while CLK-6 is unset | S31 | T13 | Signed 2026-11-17 by the advisor Carson named, as Carson delegated (`fixtures/golden/s31-holiday-clocks.json`); counsel still confirms the rules |
| Hidden conditions | 4 deck sheets post at the contract price with photos; one over the cap needs change-order evidence | C14 | T12, T15 | Plan value |
| Double waste | Applying waste twice warns | P10 | T3, T11 | Plan value |
| Hip plus dormer | Yields the sections the crew prices | S30 | T11 | Plan value |
| Crew 1099 | A crew paid $3,000 shows as 1099-reportable with a W-9 on file | A16 register row | T15 | Plan value |
| City Hall geocode | Stores the Census point and the City source ID, and prints neither | F1 | T6 | Plan value |
| Margin limit | A margin of 100% or more is rejected | A5, T12 | T12 | Plan value |
| CPA export | The month-1 CSV reconciles to the manual books | S47 | T14 | Plan value |
| Error queue | A planted failed upload appears with its owner and recovery step | CG16 | T17 | Plan value |
| Report totals | Totals recomputed from the independent export match the report | CG15 | T17 | Plan value |
| Numbering | No number is reused across a restore | S46 | T9 | Plan value |
| Secret scan | The pre-commit hook blocks a planted fake key | N18-20 | T2 | Plan value |
| Permit epochs | Both kinds of epoch (exact 00:00 UTC date-only, and other values in UTC−6) display correctly | §6 dates rule | T16 | Plan value |
