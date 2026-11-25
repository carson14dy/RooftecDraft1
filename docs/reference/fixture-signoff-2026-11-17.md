# Fixture sign-off of 2026-11-17: the ten T11 to T14 files, and the rehearsal decision

This file holds the advisor's review of the ten fixture files that question E6 left open, the ten dated lines as they would go into `CHANGELOG.md`, and the decision on question 28 (the rehearsal server). Nothing in the repository was changed by this review. The repository was read only.

## 1. Authority

- Carson was asked on 2026-11-16 whether the advisor may sign the ten earlier fixture files (question E6, item 8 of the list sent to him). His answer names the advisor; the decision register quotes it as he wrote it (`docs/decisions/decision-register.md`, part A, the answers of 2026-11-17, item 8).
- Carson was asked about the rehearsal server (question 28 of the plan, item 15 of the list sent to him). His answer names the advisor; the decision register quotes it as he wrote it (part A, the answers of 2026-11-17, item 15).
- The rule being served is N18-3 in `docs/spec/acceptance-pack.md`: a golden expected value needs Carson's sign-off on a dated line in `CHANGELOG.md`. These ten lines are that sign-off, given by the advisor under Carson's delegation. They are not counsel's, the CPA's or the roofing reviewer's signature, and those three are still due where the constants page names them.

## 2. What was read and how each value was checked

- **State read.** Branch `main` at commit `4fd481d`, equal to `origin/main`. The working copies of `fixtures/` and `docs/spec/` match that commit.
- **The ten files.** They are the ten files in `fixtures/golden/` whose `status` line says they await Carson's sign-off: `fx06-warning-only`, `hip-dormer`, `two-mode` and `stale-price` (T11); `fx06-finalized` and `fx07-version-chain` (T12); `s31-holiday-clocks` and `fx15-communications` (T13, with one T14 case in the second); `fx09-installments` and `t14-named-cases` (T14). The other four files in the folder hold the values Carson confirmed on 2026-11-06.
- **Rules read.** `docs/spec/constants.md` (version 0.5 and rules pack 0.1), `acceptance-pack.md`, `c-asphalt.md`, `invariants.md`, and the task records T11 to T14 for the implementer's decisions.
- **Recomputation.** I worked the headline values by hand first, then recomputed every numeric and date value in all ten files with a separate script that shares no code with the app: exact decimal arithmetic at 60 digits for areas and money, the time-zone database for America/Chicago, and a holiday list derived from the text of 5 U.S.C. 6103 and not from the rules pack. The script made 357 comparisons and found 0 differences.
- **Not done.** I did not run the repository's own test suite. The repository is read only for this step and has no installed packages. The task records report those tests as passing; I did not re-prove that.

## 3. The standard I used

- A file is signed only if every expected value in it follows from a recorded rule: a constants line, an acceptance-pack line, an invariant, or rules pack 0.1.
- Where a recorded rule leaves a small choice open and the file states its choice in plain words, I checked that the choice contradicts no recorded rule, and I name it below as a reading that is part of the sign-off. Carson can change any such reading later with a new dated line.
- A value that contradicted a rule, or arithmetic that was wrong, would be listed as a defect and the file left unsigned. I found none.
- A synthetic test input in a file (a waste percent, a stale threshold, a deposit cap, a mail grace, a price) stays a test input. Signing a file sets no rate, threshold or policy. Every unset line in the constants page stays unset.

**Result: all ten files are signed. No defect was found. No expected value was changed.**

## 4. The ten lines for CHANGELOG.md, each with my check

### 4.1 `fixtures/golden/fx06-warning-only.json` (T11)

> 2026-11-17, signed by the advisor Carson named as Carson delegated: `fixtures/golden/fx06-warning-only.json` (FX06 on draft quotes) is golden with its expected values unchanged: labor known $1,500.00 and incomplete, cash base known part $9,250.00, insurance base known part $10,500.00, the direct-rate total unknown, shingles unknown while QTY-3 is unset, and no acknowledgment key anywhere. Stamped constants 0.5.

My check:
- Section A is 1,500 sq ft at 6.00/12, so 15.00 squares at $100 (LAB-1) is $1,500.00. Section B is 1,000 sq ft with a pitch range of 6.50 to 7.50 that crosses 7.00 (LAB-2), so its labor is unknown (QTY-5). The garage has no area. Labor is therefore $1,500.00 known and incomplete.
- The known base is 25.00 squares: 25 × $370 = $9,250.00 (PRC-1) and 25 × $420 = $10,500.00 (PRC-2). The total is unknown because B's customer pitch add-on cannot be decided and the garage is unmeasured. This matches invariant 6.
- The variant with B's pitch not recorded gives the same totals with a pitch-unknown warning.
- It proves the FX06 acceptance line for draft quotes: the garage measurement is omitted, one pitch is uncertain, the warnings persist and nothing asks for an acknowledgment.
- File SHA-256 as read: `fcb6904b28f2fde292c231bfe9494f5c289ae458ba5c88cac0843c1f12df7f6d`.

### 4.2 `fixtures/golden/hip-dormer.json` (T11)

> 2026-11-17, signed by the advisor Carson named as Carson delegated: `fixtures/golden/hip-dormer.json` (hip plus dormer, S30) is golden with its expected values unchanged: priced sections A, B, C and G with the low-slope porch listed as work not included; squares 21.46, 0.96, 1.40 and 5.56; slope factors 1.1180, 1.2500, 1.0308 and 1.0541; labor known $2,842.00 and incomplete because the 9/12 dormer waits on LAB-4; billable 29.38 squares; cash base known part $10,870.60 and insurance base known part $12,339.60 with the total unknown while PRC-3 is unset. Part of this sign-off: a footprint area times its slope factor is cut to the whole square foot and never rounded up (QTY-1), and the 3.00/12 slope factor is 1.0308.

My check:
- Slope factors are the square root of 1 + (rise/12)²: 6/12 gives 1.118034, 9/12 gives 1.25 exactly, 3/12 gives 1.030776 and 4/12 gives 1.054093. The file's four values are these, rounded to four places. The file's note is right that 1.0607 belongs to no pitch here.
- A: 1,920.00 × 1.118034 = 2,146.63 sq ft, which is 21.46 squares when cut to the whole square foot. G: 528.00 × 1.054093 = 556.56 sq ft, which is 5.56 squares. B and C were measured on the roof: 0.96 and 1.40 squares.
- Labor: A 21.46 × $100 = $2,146.00; C 1.40 × $100 = $140.00; G 5.56 × $100 = $556.00; the sum is $2,842.00. B is at 9.00/12, above 7.00/12, and LAB-4 is unset, so B is unknown (LAB-6).
- Billable squares: 21.46 + 0.96 + 1.40 + 5.56 = 29.38. Then 29.38 × $370 = $10,870.60 and 29.38 × $420 = $12,339.60. The total stays unknown because B is at or above 7/12 and the add-on amount is unset (PRC-3).
- The sections follow QTY-7: four hip planes sharing pitch, stories, layers and system are one section; each dormer has its own pitch; the porch is another system; the garage is another Structure.
- The reading named in the line: QTY-1 says "Net squares, 2 decimals, no round-up". Ordinary rounding would give 21.47 and 5.57, which rounds up, so the file's 21.46 and 5.56 are what the rule says. The difference is at most one square foot per footprint section.
- File SHA-256 as read: `b83c1ed2f95d3f7b9411b57e98b2b0f775166100b6c7ae18eb950b4d2ad58e34`.

### 4.3 `fixtures/golden/two-mode.json` (T11)

> 2026-11-17, signed by the advisor Carson named as Carson delegated: `fixtures/golden/two-mode.json` (two-mode entry, S29) is golden with its expected values unchanged: 1,240 sq ft on the roof against a 1,136.00 sq ft footprint at 5.00/12 gives 1,230.67 sq ft from the footprint, a 9.33 sq ft (0.75%) difference and agreement unknown while QTY-6 is unset; the two boundary cases give 13.00 sq ft (1.00%) and -37.00 sq ft (2.96%). Part of this sign-off: the tolerances in the file are test inputs and QTY-6 stays unset; a difference exactly at a tolerance agrees; the percent is taken of the area measured on the roof.

My check:
- The 5.00/12 slope factor is 13/12 = 1.083333, shown as 1.0833.
- Case 1: 1,136 × 13/12 = 1,230.6667, shown as 1,230.67; alone it would price as 12.30 squares (cut, as in 4.2). The difference is 9.3333 sq ft, which is 0.7527% of 1,240, shown as 0.75. With a 1% tolerance (12.40 sq ft) it agrees; with 0.5% (6.20 sq ft) it does not; with 9.34 sq ft it agrees; with 9.33 sq ft it does not, because the exact 9.3333 is larger than 9.33.
- Case 2: 1,188 × 13/12 = 1,287 exactly. Against 1,300 the difference is 13.00 sq ft, exactly 1.00%. It agrees at 1% and at 13 sq ft, and disagrees at 0.99% and at 12.99 sq ft.
- Case 3: against 1,250 the footprint gives 37 sq ft more, and 37 ÷ 1,250 = 2.96% exactly. It agrees at 2.96% and 37 sq ft, and disagrees at 2.95% and 36.99 sq ft.
- The readings named in the line contradict no rule. `c-asphalt.md` says both entries "agree within the tolerance", and T11's decision D3 makes the area measured on the roof the one that prices. When the roofing reviewer sets QTY-6, its shape may differ; that would be a new dated line.
- File SHA-256 as read: `db66cde579445b10a8b0002941f1e31e57c06c7292ec720dd50119f6a4172a15`.

### 4.4 `fixtures/golden/stale-price.json` (T11)

> 2026-11-17, signed by the advisor Carson named as Carson delegated: `fixtures/golden/stale-price.json` (a stale price is flagged; a missing price is unknown) is golden with its ten scenarios unchanged: current at 719 and 720 hours and stale at 721 hours against a test threshold of 720 hours; freshness unknown, never current, while MAT-7 is unset; a hand mark makes a price stale until a newer price is entered; an older price never clears a newer mark; a failed refresh changes only the attempt time; an unavailable or missing price leaves the extended cost unknown, never $0. Part of this sign-off: the 720-hour threshold and the $50.00, $51.00 and $52.00 prices are test inputs, MAT-7 stays unset, and a price is stale when its age is greater than the threshold.

My check:
- The extended costs are three units times the last good price: 3 × $50.00 = $150.00, 3 × $51.00 = $153.00 and 3 × $52.00 = $156.00.
- Each age is the read time minus the time of the last good price: 719, 720, 721, 1, 2, 1 (re-entered at hour 3, read at hour 4), 2 (last good price at hour 1, read at hour 3) and 6.
- The start time 1767225600000 is 2026-01-01 00:00 UTC.
- The failed-refresh scenario matches the FX08 acceptance line: the attempt time changes and the last good price keeps its time.
- The unknown results match invariant 6. No recorded rule fixes whether a price exactly at the threshold is stale; "greater than" is the plain reading of a threshold and the file states it.
- File SHA-256 as read: `6ae32f7ce900d3300ad4e98c58b34dc321a81a331ae2eb74f828fc246e368c26`.

### 4.5 `fixtures/golden/fx06-finalized.json` (T12)

> 2026-11-17, signed by the advisor Carson named as Carson delegated: `fixtures/golden/fx06-finalized.json` (FX06 on finalized quotes) is golden with its expected values unchanged: on the roof of `fx06-warning-only.json` a direct-rate version is prepared with its total unknown and cannot be approved (409, total_unknown); a typed final price of $12,500.00 (PRC-11) is approved with no acknowledgment; each version keeps the draft's ten warning codes plus its own; the customer document prints no warning text. Part of this sign-off: the $12,500.00 is a test input.

My check:
- The roof is the one in 4.1, whose direct-rate total is unknown. An unknown total cannot go to a customer (invariant 6 and the rule that only measured or entered values reach a customer document), so refusing approval follows.
- PRC-11 lets an authorized role type the final price, with Owner/Admin approval and, per FX06, no acknowledgment.
- I traced each of the ten draft codes to its cause in this roof and in constants 0.5: the garage area is missing; B's pitch range crosses 7/12 and is also recorded as a range; QTY-3 is unset; there are no products; the garage has no edges or counts; the recipe has no qualified takeoff yet; PRC-5, PRC-6 and PRC-7 are unset.
- I traced the version's own codes to CLK-10, CLK-11, PRC-10 and MNY-4 being unset, to no tax line being added, and, for the typed version, to PRC-11.
- I checked in the domain source that no other warning applies to this roof: the store warning needs at least one price and the two-mode warning needs both entries.
- File SHA-256 as read: `fd5ea053b74a53f873cc8cd2cb56b830edad51d63c92684d102befd71ec19ce1`.

### 4.6 `fixtures/golden/fx07-version-chain.json` (T12)

> 2026-11-17, signed by the advisor Carson named as Carson delegated: `fixtures/golden/fx07-version-chain.json` (FX07 for the quote and its document hash) is golden with its expected values unchanged: version 1 is direct-rate cash on 25.00 squares, $9,250.00 ($10,500.00 on the insurance basis); after an area correction, an eave correction, a new shingle price and a pitch change the live draft is 26.00 squares, $9,620.00 cash and $10,920.00 insurance, while version 1 stays $9,250.00. Part of this sign-off: the 30 price-hold days, the 72-hour stale threshold, the 10% waste and the $71.37, $73.19 and $99.47 prices are test inputs under the settings name synthetic-fx07; CLK-10, MAT-7 and QTY-3 stay unset.

My check:
- Version 1: 1,500 + 1,000 sq ft is 25.00 squares; 25 × $370 = $9,250.00 and 25 × $420 = $10,500.00. Both pitches are below 7/12, so no add-on applies and the total is known.
- After the changes: A is 1,600 sq ft, so 26.00 squares; 26 × $370 = $9,620.00 and 26 × $420 = $10,920.00. B at 5.50/12 is still below 7/12. The eave and the shingle price change costs only, never a direct-rate customer price (PRC-4).
- Version 1 staying at $9,250.00 is invariant 2.
- The work-order and impact-list half of FX07 is in another file, signed on 2026-11-16 with the T15 set.
- File SHA-256 as read: `d3aa9225e407591d3c925f197495b1ec956cea83b2670d1b43f6f8c16e5eb93f`.

### 4.7 `fixtures/golden/s31-holiday-clocks.json` (T13)

> 2026-11-17, signed by the advisor Carson named as Carson delegated: `fixtures/golden/s31-holiday-clocks.json` (holiday clocks, S31) is golden with its expected values unchanged, on constants 0.5 and rules pack 0.1 (SHA-256 642e0854…9484): the primary vector S31-V1, signed Friday 2027-05-28 at 5:00 p.m. CDT before Memorial Day, gives the SD window ending 2027-05-31T22:00:00Z and the FTC window ending 2027-06-03T05:00:00Z, with the hold unknown while CLK-6 is unset; also S31-N1, S31-V2 to S31-V13, S31-M1 and the refund vector S31-R1 (received 2027-06-01, due by 2027-06-12). The acceptance-pack "Holiday clocks" row may now name S31-V1. Part of this sign-off: this is Carson's sign-off of the arithmetic under rules pack 0.1; counsel still confirms the rules and signs a pack before any clock is used with a customer, and the 48-hour mail grace is a test input, so CLK-6 stays unset.

My check:
- **Holidays.** I derived the eleven holidays of 5 U.S.C. 6103 for 2026 to 2028 from the statute's rules. The 33 dates and the 6 observed weekdays equal the lists on the constants page.
- **Pack hash.** I rebuilt the pack's canonical text from the constants page and its SHA-256 equals the one stamped in the file.
- **SD window (CLK-3).** For every vector, the execution instant plus 72 hours equals the file's instant and its local wording. This includes the two daylight-saving cases, where the local end reads 4:00 p.m. CST and 6:00 p.m. CDT.
- **FTC window (CLK-4, CLK-5).** For every vector I walked the days from the local transaction day, counting Saturdays and skipping Sundays, holidays and observed days. For S31-V1 the walk is Saturday 5/29 (day 1), Sunday skipped, Memorial Day skipped, Tuesday 6/1 (day 2), Wednesday 6/2 (day 3), so the window ends at 12:00 a.m. CDT on Thursday 6/3, which is 05:00 UTC. The other vectors match the same way.
- **Controls.** With Memorial Day removed, the end comes one day earlier (S31-N1). Starting from the UTC day instead of the local day gives the wrong end the file lists (S31-V8). A walk that reaches 2029-01-01 is unknown, never assumed (S31-V11). The two "actual only" alternatives for counsel are also correct.
- **Hold (CLK-7).** It is unknown with CLK-6 unset. With the test grace of 48 hours it releases 48 hours after the later of the two windows, as the file says.
- **Refund (CLK-8).** Ten business days after Tuesday 2027-06-01 on the CLK-4 calendar end on Saturday 2027-06-12. The two alternatives for counsel are right too: Monday to Friday gives 2027-06-15 and ten calendar days give 2027-06-11.
- **The four local-midnight values** are correct, including the three on daylight-saving weekends.
- **Law read for this check** (sources in section 8). 16 CFR 429.0(f) defines a business day as any calendar day except Sunday or a federal holiday, and 429.1(a) sets the end at midnight of the third business day after the transaction; rules pack 0.1 matches both. SDCL 37-24-51 gives seventy-two hours after entering the contract, or after notice that the insurer denied the claim; CLK-3 matches.
- **Two points for counsel, neither a defect in the file.** First, the body of SDCL 37-24-51 says the contractor returns payments "within ten days" after cancellation, while the notice form in the same section and 16 CFR 429.1(g) say ten business days. CLK-8 records ten business days and the file lists the ten-calendar-day date beside it. Second, 5 U.S.C. 6103 itself names the Friday before a Saturday holiday; the Monday after a Sunday holiday comes from an executive order. Whether an observed day is a "federal holiday" under the FTC rule is counsel's decision; pack 0.1 counts it, which gives the customer the later end.
- File SHA-256 as read: `1468b4d5c64f29a6eb39f82b5804bdb1494a5c280649b863af2709c56d0cd30f`.

### 4.8 `fixtures/golden/fx15-communications.json` (T13, case e5 from T14)

> 2026-11-17, signed by the advisor Carson named as Carson delegated: `fixtures/golden/fx15-communications.json` (FX15, cases a1 to a5, b1 to b4, c1 to c3, d1, d2, e1 to e5 and f1 to f6) is golden with its expected outcomes unchanged: a send is suppressed when approval is revoked after queueing; a duplicate completion counts once; a simulated message is labelled, carries no link and satisfies no gate; a reminder stays a draft until Owner/Admin review; opted-out recipients and reminders for cancelled or paid items are suppressed; an expired, revoked, wrong-audience or closed link is denied. Part of this sign-off: the in-person channel in case e5 is a test input and fixes no rule about how money documents may be sent.

My check:
- The file holds outcomes, not arithmetic. I matched every case to its line in the acceptance pack's FX15 list and to invariants 4, 9 and 10. The six lines of FX15 are all covered: a1 to a5; b1 to b4; c1 to c3; d1 and d2; e1 to e5; f1 to f6.
- No case contradicts a rule. A voided, superseded or declined version, a voided agreement and an inactive approver each suppress the send (invariant 9). A simulated signature never executes (invariant 10). The consent cases follow N18-7.
- The contacts are 555-01xx numbers and example.test addresses, and the hashes are repeated digits. Nothing in the file is a real person's data.
- Carson's answer of 2026-11-16 to item 10 asks for payments and invoices in the app, with documents sent by email and by phone number. That is future work with its own cases. It does not change an expected outcome here, and the parts of it that cost money still need his yes (section 6).
- File SHA-256 as read: `9715793a3fff99071c98ed98db322a63d3520167c7a20f5d235cf72d0656b848`.

### 4.9 `fixtures/golden/fx09-installments.json` (T14)

> 2026-11-17, signed by the advisor Carson named as Carson delegated: `fixtures/golden/fx09-installments.json` (FX09-a1 to a4, b1, c1, c2, d1 to d3, e1, f1, f2 and g1, and FX10-m1 and m2) is golden with its expected values unchanged: a plan of $3,000 + $3,000 + $4,000 is accepted on a $10,000 contract and plans one cent under or over are refused; $3,000 settled less a $500 refund is $2,500 net with $7,500 outstanding; a replay adds nothing; pending, failed, simulated and mortgage-held rows never count as collected; a full reversal returns collected to $0; with the test cap on, the cap is $1,000 and a $3,000 deposit is refused; $11,200 less $6,500 collected leaves $4,700, which is not a receivable until invoiced. Case FX09-e2 is recorded as not run in this file. Part of this sign-off: the deposit rules are test inputs and MNY-7 stays unset; "10%, at most $1,000" is read as the lesser of the two; a reversal takes back all that remains of a payment, and a partial return is entered as a refund.

My check:
- Plans: 300,000 + 300,000 + 400,000 = 1,000,000 cents. The two refused plans sum to 999,999 and 1,000,001.
- Refund: 300,000 − 50,000 = 250,000 collected and 1,000,000 − 250,000 = 750,000 outstanding. This is the acceptance pack's FX09 line.
- Reversal steps: 300,000, then 250,000 after the refund with the deposit no longer fully paid, then 0 after the 250,000 reversal. A 200,000 reversal is refused as not full, and a second reversal or a later refund is refused as already reversed.
- Cap: 10% of 1,000,000 is 100,000 cents and the dollar cap is 100,000 cents, so the cap is $1,000. A $3,000 deposit is over it and a $1,000 deposit is at it and passes. The plan 100,000 + 500,000 + 400,000 also sums to the contract.
- FX10 money: 300,000 + 400,000 + 420,000 = 1,120,000; 300,000 + 400,000 − 50,000 = 650,000 collected; 1,120,000 − 650,000 = 470,000 remaining; receivable 0 with nothing invoiced. This is the acceptance pack's FX10 line.
- Mortgage hold (CG11): held 400,000 and collected 0; after release, held 0 and collected 0; after settlement, collected 400,000.
- The replay cases match invariant 9: the same hash is a duplicate and a different hash is a conflict for reconciliation.
- One observation that changes no value: case g1 names the $3,000 progress installment for a $4,000 hold. The expected totals do not depend on the installment named. The input can be tidied at the next dated change to this file.
- File SHA-256 as read: `44f4c3a485b32a8ac75f1467f6ed2e14c983fd0f6c73a808f4bd2c2c2710cee3`.

### 4.10 `fixtures/golden/t14-named-cases.json` (T14)

> 2026-11-17, signed by the advisor Carson named as Carson delegated: `fixtures/golden/t14-named-cases.json` is golden with its expected values unchanged: T14-LIEN-1, a last contractor work day of 2027-06-03 plus 120 days is 2027-10-01, and the deadline is unknown while CLK-9 is unset in the machine-readable block or when the date falls past the holiday table; T14-PROG-1, a $9,250.00 contract at 10% and 40% cumulative splits into $925.00, $2,775.00 and $5,550.00, with $2,775.00 due after the $925.00 deposit. Case T14-CPA-1 is recorded as not run in this file. Part of this sign-off: the cumulative-percent split is a test input and MNY-7 stays unset.

My check:
- Lien: w3 corrects w2, so the last work day is 2027-06-03. Counting on, 27 days reach June 30, 58 reach July 31, 89 reach August 31, 119 reach September 30, and day 120 is Friday 2027-10-01, which is not a holiday. This is the acceptance pack's "Lien deadline" row. With a table that ends 2027-09-30 the deadline is unknown, which follows the rule that a day outside the table is never assumed.
- Progress: 10% of 925,000 cents is 92,500; 40% is 370,000; 370,000 − 92,500 = 277,500 due now; 925,000 − 370,000 = 555,000 for the final. The three parts sum to the contract. This is the acceptance pack's "Progress invoice" row. The rounding check is right: 10% of 999,999 cents is 99,999.9, which rounds half-up to 100,000 (MNY-3).
- Law read for this check (source in section 8): SDCL 44-9-15 ends the lien 120 days after the last work, or after furnishing the last item of material, unless a statement is filed within that period. CLK-9's 120 days match.
- Carson's answer of 2026-11-16 to item 21 says the deadline runs from the last day of work or of material delivery, and stays unknown until a real project has those dates. This file's case uses work days only. A material-delivery case is new work with its own dated line; it does not change this value.
- File SHA-256 as read: `69c22e67bdf1227b84a472fd534a1e7d5354355c559a9dd9452020ee43f0db18`.

## 5. What this sign-off does not cover

- **Counsel.** CLK-1 to CLK-11 and rules pack 0.1 are still pending counsel. No clock, notice or deadline is used with a customer until counsel signs a pack.
- **The CPA.** MNY-1 to MNY-5 are still unsigned by the CPA.
- **The roofing reviewer.** LAB-2, QTY-2, QTY-4 to QTY-7 and MAT-2 are still unsigned, and the qualified takeoff for the recipe does not exist yet.
- **Unset constants.** QTY-3, QTY-6, MAT-7, MNY-7, CLK-6, CLK-10, LAB-4, PRC-3 and PRC-5 to PRC-7 stay unset. No test input in these files becomes a setting.
- **Cases marked not run.** FX09-e2 (readiness reacting to a reversal) and T14-CPA-1 (the CPA export) prove nothing yet. The acceptance lines they stand for stay open until their tasks run.
- **The repository's own tests.** I did not run them (section 2).

## 6. What needs Carson's yes before it is planned, because it costs money

Nothing in this sign-off spends money. These items came up while reading and are listed so they are not taken as approved:

- Card or bank payment processing in the app (item 10 of his answers; MNY-8 keeps live payment links off until he approves the fees).
- Texts or email sent by the app itself (item 10; the $0 path today is the person's own phone or mailbox).
- Counsel and CPA review, which the T13 record prices at about $1,000 to $2,000 and calls the first non-$0 spend.
- Any rehearsal cost above the ceiling in section 9.

## 7. For the session that lands these lines

- Add the ten lines of section 4 to `CHANGELOG.md` under one entry dated 2026-11-17, and change each file's `status` line to say it is signed. No expected value changes, so each file's bytes change only in that line.
- Name S31-V1 in the acceptance pack's "Holiday clocks" row and close open item 16 in `c-asphalt.md`. The changelog entry of 2026-11-07 says that row names S31-V1 only after this sign-off.
- Close the matching open items in the task records: T11 items 8 and 14; T12 item 18; T13 item 2; and T14's fixture item.
- Keep the readings named in the lines visible in `CURRENT_STATE.md`, so Carson can change one later with a new dated line.

## 8. Sources for the legal facts above

All five were read on 2026-11-17.

- 16 CFR 429.0(f), the definition of a business day: `https://www.law.cornell.edu/cfr/text/16/429.0`
- 16 CFR 429.1(a) and (g), the cancellation deadline and the ten-business-day refund: `https://www.law.cornell.edu/cfr/text/16/429.1`
- 5 U.S.C. 6103, the eleven legal public holidays: `https://www.law.cornell.edu/uscode/text/5/6103`
- SDCL 37-24-51, the seventy-two-hour cancellation right for a storm-damage roofing contract and the return of payments: `https://sdlegislature.gov/api/Statutes/37-24-51.html?all=true`
- SDCL 44-9-15, the 120-day lien statement period: `https://sdlegislature.gov/api/Statutes/44-9-15.html?all=true`

I read these to check that the recorded rules say what the law's text says. This is not legal advice, and counsel's review is still due.

## 9. Decision on question 28: the rehearsal server (task A53b)

**Decision: yes. Run the rehearsal once, for at most two days, with a ceiling of $3.00.**

Carson left this to the advisor (his words are quoted as he wrote them in the decision register, part A, the answers of 2026-11-17, item 15), and he approved the monthly setup it uses in his answer to item 12 (question 8).

**Reason.**
- Two things about the chosen server have never been tried: the arm64 processor and 2 GB of memory. The free arm64 CI run in task A1c proves only that the images start on arm64. It says nothing about whether the image build and the database fit in 2 GB.
- Without the rehearsal, the first test of both is go-live day, with the first real job (1601 S Discovery Ave) waiting. A failure then costs days. A failure in a rehearsal costs nothing but the fix.
- The rehearsal also proves, on the real server size, the three steps that protect real data later: a backup, the restore drill and a rollback to the previous image.
- The cost is small and bounded. The plan prices the recommended setup at about $0.74 a day, so two days is about $1.50, roughly 7% of one month of the hosting he already approved.

**Conditions.**
1. **Order.** It runs after tasks A52 and A53 are merged and after the A1c arm64 run is green. If that free run fails, it is fixed first and no money is spent until it passes.
2. **Who does what.** Carson sets the budget alert, creates the stack from the template and deletes it himself, as plan section 3.4 says. A session creates, changes and deletes nothing in the AWS account. A session only presses "Run workflow" from main and reads the results.
3. **Data.** A throwaway company with synthetic data only. No customer record, no real price, no real photo.
4. **Ceiling.** At most two days and $3.00 on the AWS bill for the rehearsal. The expected cost is about $1.50; the rest of the ceiling is room for tax and a part-day. Anything above $3.00, or a third day, needs a new yes from Carson.
5. **Tear-down the same sitting it ends.** The server, the disk the template keeps on purpose, its snapshots, the public address, the backup bucket with its kept versions, and the deploy package are all deleted with the runbook's tear-down list. A disk left behind costs $3.20 a month and an unattached address $3.65 a month. One or two days later Carson checks that the bill shows no line still running.
6. **Record.** The measured build time, peak memory, disk use and restore time go into `docs/tasks/A53b.md`.
7. **Stop rule.** If the build or the app runs out of memory at 2 GB, the session records what it measured and stops. The choice between swap, the 4 GB server and an x86 server changes the monthly price, so it goes back to Carson and is not made by a session.

**If the rehearsal cannot run** (for example the account is not ready), task A54 becomes the first real test and that risk is listed in `CURRENT_STATE.md`, as the plan already says.
