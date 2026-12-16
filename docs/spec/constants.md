# Constants page

**Constants version 0.6 (first approved 2026-11-06 as 0.2; the machine-readable block below carries the version of record, stamped on every golden fixture).** Carson approved this page with the spec packet on 2026-11-06 and confirmed the lines marked Confirmed. Lines marked Provisional or Unset still wait for their signer.

The one versioned table of rates, thresholds, clocks and settings (B8). Every migration imports it, and every quote stores the constants version it used. Code reads values from here and never invents one. An unset line stays unset, and the app shows "unknown".

**Lines added in the app plan's first task.** The Commission, Permits, Language and Storm map sections, the CLK-10 value and the MNY-8 note come from Carson's answers of 2026-11-17 and 2026-11-18. The machine-readable block and the constants version are unchanged by them.

**Lien deadline, dated note (A10, 2026-11-29).** 2026-11-17, Carson: "Must be within 120 days of last day of work or material delivery. So it will be unknown until a real project is made." The lien deadline shown is 120 days after the later of the last day of work and the last material delivery recorded on the job, counting only days up to physical completion. With neither recorded it reads "unknown". This replaces the contractor-work-days reading of 2026-11-16. The date stays provisional until counsel confirms what counts as last work and last material. The named case (2027-06-03 to 2027-10-01) is unchanged. A callback, a warranty visit, a return, a credit and a pick-up never move it; with only one of the two dates recorded the reader counts from that one. 2026-11-17, Carson: "recommended on everything" (question 52): he took the plan's reading of his words. The 120 days is a stored setting that the Owner accepts once in Settings; until it is accepted the deadline reads "unknown" on every job. This note does not type the 120 days for him. What counts as last work and last material, and whose, is for an attorney (question 44). The CLK-9 row below, the machine-readable block and the constants version are unchanged by this note.

**Approval, dated note (A14, 2026-11-30).** 2026-11-16, Carson: "any quote or estimate needs to be approved by owner, admin, or project manager before salesman can give them that estimate or / proposal." The Owner, an Admin or a Project manager approves every quote version before it is shown, handed or sent to a customer. The Owner or an Admin approves every change-order version before it is sent. Sales may hand an approved quote or agreement to the customer from their own phone. Accepted versions and executed documents stay as they are; a change makes a new version. This note covers the sentences in this file that say a version needs Owner/Admin approval. Who types a final price is unchanged (PRC-11). The machine-readable block, the constants version and the PRC-11 row are unchanged by it.

**Typed values, dated note (A18, 2026-12-08).** 2026-11-16, Carson: "The app can save values typed in settings". Values typed in the app are stored in the database with their history. This file stays the signed list. A signed line always wins over a typed value. A typed value can fill only a line this file leaves unset.

**Prices, dated note (A18, 2026-12-08).** 2026-11-16, Carson: "yes, keep those as a default with every role having the ability to change them and add custom pricing or import pricing from somewhere else both for labor pricing and supplier pricing." For the customer base rates, the labor lines that are prices (LAB-1, LAB-3 and LAB-5) and supplier prices, the value in this file is the default. A custom or imported price is stored in the database with its history and is used in place of the default until it is removed. A person changes only a price their role can see. A version keeps the prices it was made with. LAB-2, LAB-4 and MAT-2 are not prices. Only the Owner or an Admin sets a custom value for LAB-2 or LAB-4 (2026-11-17, Carson: "recommended on everything", on the recommended answer to the pitch-step question), and MAT-2 takes no custom value: it stays fixed per product. For every other line a signed line still wins over a typed value. The machine-readable block, every row and the constants version are unchanged by this note and the one above.

**Restore window, dated note (A47, 2026-12-09).** 2026-11-17, Carson: "Yes." Deleted jobs can be restored for 90 days, and the 90 days is a setting. A47 adds the IDX-1 row below and its machine-readable line `"IDX-1": { "restoreWindowDays": "90" }` from that answer, so the server reads a number from CONSTANTS. No other value and no version change (the version stays 0.6); the block's hash pins in `tests/unit/a1a-records.test.ts` and `tests/unit/access.test.ts` move with this line, as they did for PHO-5 and for COM-3 and COM-4.

**Backup disk warning, dated note (A50a, 2026-12-10).** A50a adds the PHO-6 row below and its machine-readable line `"PHO-6": { "warnAbovePercent": "80" }`. The row records the 80 percent line that plan G23 already holds (the bell raises the backup disk's fullness above 80 percent; the Carson-approved plan), so the server reads a number from CONSTANTS. No other value and no version change (the version stays 0.6); the block's hash pins in `tests/unit/a1a-records.test.ts` and `tests/unit/access.test.ts` move with this line, as they did for IDX-1.

**Canvass storm walk list, dated note (A42a-2, 2026-12-10).** A42a-2 adds the CNV-1 to CNV-10 rows below and their machine-readable lines. They are Storm Atlas's numbers (Carson's own app, storm_leads.py), marked Provisional for Carson to confirm; the score code reads them from CONSTANTS. No other value and no version change (the version stays 0.6); the block's hash pins in `tests/unit/a1a-records.test.ts` and `tests/unit/access.test.ts` move with these lines, as they did for PHO-6.

**Sign-in lockout, dated note (owner 9, 2026-12-14).** Carson, 2026-12-14: build with the recommended option; he may change it later. Owner 9 adds the LCK-1 to LCK-5 rows below and their machine-readable lines (`"LCK-1": { "failures": "5" }`, `"LCK-2": { "failures": "10" }`, `"LCK-3": { "seconds": "60" }`, `"LCK-4": { "seconds": "900" }`, `"LCK-5": { "hours": "24" }`), so the server reads the lock schedule from CONSTANTS. No other value and no version change (the version stays 0.6); the block's hash pins in `tests/unit/a1a-records.test.ts` and `tests/unit/access.test.ts` move with these lines, as they did for PHO-6.

**Owner-only mode, dated note (2026-12-14).** 2026-12-14, Carson: "for now lets just focus on making the app a private app for just me as the owner with the ability to access and do everything ... dont focus on other roles." This is a deployment setting, not a rate. It lives in the server's environment as `ROOFTEC_OWNER_ONLY`:
- `on`, or unset: only the company's Owner signs in or keeps a session. The mode fails closed.
- `off`: every member signs in as before.
- Any other value stops the server at start.

Under the mode, adding people and adding companies are refused, and View as stays the Owner's preview of the roles. Carson, 2026-12-14: build with the recommended option; he may change it later. No row, machine-readable line or version change comes with this note: the version stays 0.6, and the hash pins do not move.

## Statuses

| Status | Meaning |
|---|---|
| Recorded | Carson's decision, as revision 19 records it (revision 19 is the plan of record) |
| Confirmed | Carson confirmed it on the stated date |
| Provisional | A plan default or rule waiting for its signature |
| Unset | No value yet |

## Signing (setup item 4)

The page is signed before migration 001.

| Signer | Signs | Signed |
|---|---|---|
| Carson DeYoung | Every line, including §2 rows 3–7 | Page approved 2026-11-06; row 5 confirmed; rows 3, 4, 6 and 7 not yet signed |
| CPA | Money: MNY-1 to MNY-5 (S27, G10) | Not yet |
| Roofing reviewer | Pitch and sections: LAB-2, QTY-2, QTY-4 to QTY-7, MAT-2 (S28–S30, A3) | Not yet |
| Counsel | Clocks: CLK-1 to CLK-11 (S31) | Not yet |

## Labor and pitch (§8, Dec. 12, A1)

| ID | Constant | Value | Status | Signs | Source |
|---|---|---|---|---|---|
| LAB-1 | Labor, one-layer tear-off, install and cleanup | $100 per square | Recorded | Carson | Dec. 12 |
| LAB-2 | First pitch threshold | Rise ≥ 7.00 per 12 (7/12 inclusive) | Recorded | Carson; roofing reviewer | Dec. 12, S28 |
| LAB-3 | Labor add-on from the first threshold | +$20 per square ($120 per square at that step) | Recorded | Carson | Dec. 12 |
| LAB-4 | First band's upper bound | — | Unset | Carson | A1 |
| LAB-5 | Later labor tiers; stories, layers, access, repair and disposal rates | — | Unset | Carson | A1 |
| LAB-6 | Labor from 7.01/12 to 12/12 while LAB-4 is unset | Shows unknown with a nonblocking warning and a per-job manual override; never an unflagged $120 | Provisional | Carson | §2 row 3 |
| LAB-7 | Steep add-ons | Editable dollar add-ons on the affected section's area; no universal $120 steep schedule | Recorded | Carson | Dec. 12 |

## Selling price and margin (§8, Dec. 14, A5)

| ID | Constant | Value | Status | Signs | Source |
|---|---|---|---|---|---|
| PRC-1 | Customer base, cash | $370 per billable square, materials and labor included; editable | Recorded | Carson | Dec. 14 |
| PRC-2 | Customer base, insurance | $420 per billable square, materials and labor included; editable | Recorded | Carson | Dec. 14 |
| PRC-3 | Customer pitch add-ons | Start at 7/12 (recorded); amounts unset | Recorded / Unset | Carson | Dec. 14 |
| PRC-4 | Pricing modes | Direct-rate: (base + pitch add-on) × billable squares per section, summed, plus selected extras and taxes. Cost-derived: S = D(1+h)/(1−m). Alternatives, never cumulative | Recorded | Carson | Dec. 14, §8 |
| PRC-5 | Overhead h, as a % of direct costs | — | Unset | Carson; CPA | §2 row 7, A5 |
| PRC-6 | Margin m | — | Unset | Carson | §2 row 7, A5 |
| PRC-7 | Margin floor (a nonblocking warning at approval) | — | Unset | Carson | §2 row 7, A5 |
| PRC-8 | Company maximum for a per-job overhead override | — | Unset | Carson | A5 |
| PRC-9 | Margin limit | A margin of 100% or more is rejected | Provisional | Carson | A5, T12 |
| PRC-10 | Hidden-condition unit prices (for example decking per sheet) and the pre-authorized cap | — | Unset | Carson; counsel for wording | C14, §2 row 13 |
| PRC-11 | Typed final selling price | An authorized role may type the final customer selling price directly. Like every version, it needs Owner/Admin approval. Who may type it, and how it shows against costs and the margin floor, are settled in T12 | Confirmed 2026-11-06 | Carson | Revision 16 check (Dec. 14), answered 2026-11-06 |

§2 row 7 recommends provisional overhead, margin and floor values labeled provisional, but gives no numbers. The session 1 prompt leaves them unset until Carson signs.

## Quantities and measurement (A2, P10, S28–S30, CG2)

| ID | Constant | Value | Status | Signs | Source |
|---|---|---|---|---|---|
| QTY-1 | Billable squares | Net squares, 2 decimals, no round-up | Provisional | Carson | §2 row 4, A2 |
| QTY-2 | Quantity order | Sum, ÷ coverage, × waste, minimum, round; warn when waste is applied twice | Provisional | Carson; roofing reviewer | P10 |
| QTY-3 | Waste factor | — (fixtures use a synthetic 10%) | Unset | Carson; roofing reviewer | §22 row 42 |
| QTY-4 | Pitch storage | Rise per 12, `numeric(5,2)`, nullable, with `pitch_low`, `pitch_high` and `pitch_source`; slope factor computed, never stored; a fractional pitch is never rounded up | Provisional | Roofing reviewer | S28 |
| QTY-5 | Pitch ranges | A measured range crossing LAB-2 prices as unknown. An imported whole-number pitch is a range: "7/12" is [6.5, 7.5) | Provisional | Roofing reviewer | CG2, C4 |
| QTY-6 | Two-mode measurement tolerance | — | Unset | Roofing reviewer | S29 |
| QTY-7 | RoofSection | Contiguous planes on one Structure sharing pitch, stories, layers and system; a detached garage is another Structure | Provisional | Roofing reviewer | S30 |

## Materials (Dec. 11, Dec. 13, A3, A4)

| ID | Constant | Value | Status | Signs | Source |
|---|---|---|---|---|---|
| MAT-1 | Default product line | Owens Corning TruDefinition Duration | Recorded | Carson | Dec. 11 |
| MAT-2 | Duration coverage | 32.8 sq ft per bundle | Confirmed as a test value 2026-11-06; the A3 recipe check against a qualified takeoff is still due | Carson; roofing reviewer | A3, FX03 |
| MAT-3 | Pricebook store | Menards Sioux Falls West, 3001 S Shirley Ave | Recorded | Carson | Dec. 13 |
| MAT-4 | Menards West store ID | — (unverified; 3192 is the East store and is never used) | Unset | Carson | Dec. 13, N18-8 |
| MAT-5 | Price refresh | Daily at 5:00 a.m. America/Chicago, as an app goal; runs against manual or permitted sources only | Confirmed 2026-11-06 (§2 row 5; replaces the America/Denver time in Dec. 13) | Carson | Dec. 13, §2 row 5 |
| MAT-6 | Purchase cost basis | Before mail-in rebates; rebates are tracked separately and never lower a quoted cost | Recorded | Carson | Dec. 13 |
| MAT-7 | Stale threshold for a manual price | — | Unset | Carson | §2 row 15, A4 |

## Time and clocks (S31, S32, S24, C11, C13)

| ID | Constant | Value | Status | Signs | Source |
|---|---|---|---|---|---|
| CLK-1 | Company time zone of record: clocks, documents, lien calendar | America/Chicago | Confirmed 2026-11-06 (§2 row 5); counsel signs the clock rules | Carson; counsel | S31, S12 |
| CLK-2 | Timestamp storage | Stored in UTC, shown in CLK-1 | Provisional | Counsel | S31 |
| CLK-3 | SD storm-contract cancellation | 72 elapsed hours from `executed_at`, or from the insurer's denial: two separate triggers, with no universal 72-hour timer | Provisional | Counsel | S31, S24 |
| CLK-4 | FTC cooling-off | Ends at midnight of the third business day after the transaction. Saturday counts; Sundays and federal holidays don't | Provisional | Counsel | S31; 16 CFR 429.0(f), 429.1(a) |
| CLK-5 | Holiday table | Every current federal holiday, Juneteenth included, none left out; entered as rules-pack data (the dates are in "Rules pack" below) | Confirmed 2026-11-06; counsel signs | Carson; counsel | S31, N18-5 |
| CLK-6 | Mail grace added to the hold | — | Unset | Counsel; Carson | S32 |
| CLK-7 | Order and dispatch hold | Blocked until the cancellation window ends plus CLK-6, unless a written emergency waiver exists; an Owner override records a reason | Provisional | Counsel; Carson | S32 |
| CLK-8 | Refund deadline after a cancellation | 10 business days (`refund_due_by`) | Provisional | Counsel | S24 |
| CLK-9 | Lien-statement deadline | 120 days after last work, on the CLK-1 calendar (SDCL 44-9-15) | Provisional | Counsel | C11 |
| CLK-10 | Price-hold days (equal to `valid_until`) | 30 days: the Approve sheet starts the valid-until date at the approval day plus 30 days, and the approver can change it on each version | Confirmed 2026-11-17 (Carson); counsel has not signed | Carson; counsel | C13, A6 |
| CLK-11 | Material-escalation rule (none, capped or re-sign) | — | Unset | Counsel; Carson | C13 |

**Note for counsel on CLK-4 and CLK-5.** 16 CFR 429.0(f) defines a business day as "any calendar day except Sunday or any federal holiday", then lists examples that predate Juneteenth becoming a federal holiday in 2021. Carson confirmed on 2026-11-06 that the table holds every current federal holiday, Juneteenth included; counsel confirms before operational use. (Rule read on Cornell LII's copy of the CFR on 2026-11-06; the eCFR site redirected.)

## Money (S27, G10, Dec. 16)

| ID | Constant | Value | Status | Signs | Source |
|---|---|---|---|---|---|
| MNY-1 | Money unit | Integer cents; never floats | Provisional | CPA | S27 |
| MNY-2 | Percentages | `numeric(7,4)`, so 2.041% is exact | Provisional | CPA | S27 |
| MNY-3 | Rounding | Half-up per line, sum, then tax once on the taxable subtotal. Totals are exact sums with no adjustment line; P17's visible line applies only if totals are ever rounded to whole dollars | Provisional | CPA | S27, P17 |
| MNY-4 | Contractor's excise | 2.041% bid factor (2% gross-receipts tax) as a configurable line with an include-in-base setting. No default rate ships in code (T3). Profit is reported net of it | Provisional | CPA | G10, A5 |
| MNY-5 | Material sales and use tax | Treated as cost; never added twice | Recorded (G10); the CPA confirms | CPA | G10 |
| MNY-6 | Installments | Three: deposit, progress, final | Recorded | Carson | Dec. 16 |
| MNY-7 | Installment amounts, milestones and due dates | — Recommended, not adopted: a deposit of 10% capped at $1,000 at signing; progress at material delivery; final at completion | Unset | Carson; counsel checks the deposit against the cancellation window | §2 row 11, N18-10, P5 |
| MNY-8 | Live payment links | Off until Carson opens the payment service account himself and says so. Service: Square on its free plan, with Stripe as the fallback. Fees: bank 1%, at most $5 a payment; card 2.9% + $0.30, to be confirmed on the account's pricing screen. Fees come out of customer payments. Checks and cash stay manual | Confirmed 2026-11-17 (Carson); the switch is off | Carson | Dec. 16, N18-11 |

## Commission (Carson, 2026-11-17 and 2026-11-18)

| ID | Constant | Value | Status | Signs | Source |
|---|---|---|---|---|---|
| COM-1 | Commission basis | A share of the job's profit, on each customer payment: payment × (profit ÷ contract price) × rate. Profit is the contract price with applied change orders, less the job's direct costs, before commission. Commission is paid out of profit and is never a cost | Confirmed 2026-11-17 | Carson | Carson, 2026-11-17 |
| COM-2 | Commission earned when | A payment clears (its ledger entry is settled). A pending payment earns nothing; a refunded payment makes a reversing line | Confirmed 2026-11-17 | Carson | Carson, 2026-11-17 |
| COM-3 | Rate, company lead or assigned lead | 12% of profit | Confirmed 2026-11-17 | Carson | Carson, 2026-11-17 |
| COM-4 | Rate, lead found by the rep | 20% of profit | Confirmed 2026-11-17 | Carson | Carson, 2026-11-17 |
| COM-5 | Commission before costs are final | The approved estimate's profit on each payment; one adjustment line at closeout from actual costs; a negative line is netted against the rep's next commission | Provisional (the plan's reading of Carson's words) | Carson | App plan 1.4h |
| COM-6 | Excise tax and commission | The contractor's excise tax does not come off before profit. MNY-4's reported profit is unchanged | Confirmed 2026-11-18 | Carson | Carson, 2026-11-18 |
| COM-7 | A job that loses money | Pays $0 commission; the rep is never charged | Confirmed 2026-11-18 | Carson | Carson, 2026-11-18 |

## Permits (Carson, 2026-11-17 and 2026-11-18)

| ID | Constant | Value | Status | Signs | Source |
|---|---|---|---|---|---|
| PRM-1 | Permit expiry days | — | Unset | Carson | Carson, 2026-11-18 |
| PRM-2 | Permit expiry warning days | — | Unset | Carson | Carson, 2026-11-18 |
| PRM-3 | Permit gates | On: readiness needs the permit pulled or further; closing needs it completed. "No permit needed" with a reason, by Owner/Admin, is the only way past | Confirmed 2026-11-18 | Carson | Carson, 2026-11-18 |
| PRM-4 | City data refresh | By a person's button only; no schedule | Confirmed 2026-11-17 | Carson | Carson, 2026-11-17 |

## Language (Carson, 2026-11-17)

| ID | Constant | Value | Status | Signs | Source |
|---|---|---|---|---|---|
| LNG-1 | Languages | English and Español, set per person; English by default | Confirmed 2026-11-17 | Carson | Carson, 2026-11-17 |
| LNG-2 | Spanish words | A draft until a person who reads Spanish has checked them; no checker is named | Provisional | Carson | Carson, 2026-11-18 |

## Storm map and pins (Carson, 2026-11-17)

| ID | Constant | Value | Status | Signs | Source |
|---|---|---|---|---|---|
| STM-1 | Hail shading, first step | 1 inch | Confirmed 2026-11-17 | Carson | Carson, 2026-11-17 |
| STM-2 | Hail shading, second step | 2 inches | Confirmed 2026-11-17 | Carson | Carson, 2026-11-17 |
| STM-3 | Wind line | 58 mph and over | Confirmed 2026-11-17 | Carson | Carson, 2026-11-17 |
| STM-4 | Pin warning distance from the nearest building outline | 15 metres | Confirmed 2026-11-17 | Carson | Carson, 2026-11-17 |
| STM-5 | Storm alert distance for watched addresses | 3 km | Provisional: the design's value (docs/plan/map-toolbar-spec.md l.298-304), for Carson to confirm | Carson | A41, 2026-12-10 |
| STM-6 | Storm alert smallest hail size | — | Unset | Carson | A41, 2026-12-10 |
| MAP-1 | Opening zoom of the Maps page, around the device's location, or the company's when location is not allowed | Zoom 15 (Google Maps' "your location" view, a few blocks; Google does not publish it, matched by eye, adjustable (unchecked)) | Confirmed 2026-11-30 (value matched by eye) | Carson | Carson, 2026-11-30 |

## Duplicates and numbering (S42, S43, P15, S46)

| ID | Constant | Value | Status | Signs | Source |
|---|---|---|---|---|---|
| DUP-1 | Open Projects | One open Project per Property per work type | Provisional | Carson | §2 row 6, S42 |
| DUP-2 | Duplicate warning | Same normalized address and unit, else within 15 m; also a matching phone or email. Warn, never block | Provisional | Carson | §2 row 6, S43, P15 |
| NUM-1 | Document numbering | Company-scoped numbers for quote, change order, invoice and pick list, with a version suffix. Gaps allowed. Never reused, including across a restore. Format unset | Provisional | Carson | S46 |

## Index and deleted jobs (A47, Carson, 2026-11-17)

| ID | Constant | Value | Status | Signs | Source |
|---|---|---|---|---|---|
| IDX-1 | Restore window for a deleted job | 90 days. "Restorable until" is the delete time plus this setting. It decides only which tab lists a deleted job: nothing is deleted on a timer, and the Owner or an Admin can still restore a job after it (W12, W26) | Confirmed 2026-11-17 | Carson | Carson, 2026-11-17: "Yes." Deleted jobs can be restored for 90 days. The 90 days is a setting. Nothing is deleted on a timer. (decision-register.md, "The restore window (A47)") |

## Photos and durability (S38, G18)

| ID | Constant | Value | Status | Signs | Source |
|---|---|---|---|---|---|
| PHO-1 | Photo upload cap | 8 GB per company; a new photo that would pass it is refused and stays on the phone | Provisional | Carson | §2 row 28, S38 |
| PHO-2 | Durability targets | At most 24 hours of data loss; recovery within one business day | Recorded | Carson | G18 |
| PHO-3 | Largest single photo | 50 MB; a larger file is refused with a recovery path | Provisional; set in T8 by the implementer | Carson | photo-contract.md item 5 (A22, FX12) |
| PHO-4 | Low-storage warning on a phone | Warn when Rooftec has less than 600 MB of room left on the device: one job's photos (about 100 at up to 6 MB). Capture is never refused for low storage; only a full device stops it | Provisional; set in T8 by the implementer | Carson | photo-contract.md open item 4, S38 |
| PHO-5 | Upload link life | 15 minutes: the S3 photo store's upload link for one photo stops working after that, and the phone asks for a new one | Provisional; set in A52b by the implementer | Carson | photo-contract.md rule 4, plan A52b |
| PHO-6 | Backup disk warning | The Owner and an Admin get a bell notice when a nightly backup finds its disk more than 80 percent full (exactly 80 does not warn) | Recorded | Carson | plan 3.5, G23; A50a |

## Canvass storm walk list (from Storm Atlas)

The storm walk list (A42a-2) scores each building from Storm Atlas's numbers (storm_leads.py:102-125, :28). A building with any unknown part has an unknown score and no tier; unknown is never 0.

| ID | Constant | Value | Status | Signs | Source |
|---|---|---|---|---|---|
| CNV-1 | Hail points per inch of hail | 30 points per inch | Provisional: Storm Atlas's numbers (Carson's own app), for Carson to confirm | Carson | storm-atlas e969d5e storm_leads.py, A42a-2, 2026-12-10 |
| CNV-2 | Hail points cap | 60 points | Provisional: Storm Atlas's numbers (Carson's own app), for Carson to confirm | Carson | storm-atlas e969d5e storm_leads.py, A42a-2, 2026-12-10 |
| CNV-3 | Roof permit after the storm day | -40 points | Provisional: Storm Atlas's numbers (Carson's own app), for Carson to confirm | Carson | storm-atlas e969d5e storm_leads.py, A42a-2, 2026-12-10 |
| CNV-4 | Recent-roof years | 5 years or less before the storm day | Provisional: Storm Atlas's numbers (Carson's own app), for Carson to confirm | Carson | storm-atlas e969d5e storm_leads.py, A42a-2, 2026-12-10 |
| CNV-5 | Recent-roof points | -15 points | Provisional: Storm Atlas's numbers (Carson's own app), for Carson to confirm | Carson | storm-atlas e969d5e storm_leads.py, A42a-2, 2026-12-10 |
| CNV-6 | Old-roof years | 15 years or more before the storm day | Provisional: Storm Atlas's numbers (Carson's own app), for Carson to confirm | Carson | storm-atlas e969d5e storm_leads.py, A42a-2, 2026-12-10 |
| CNV-7 | Old-roof points | +15 points | Provisional: Storm Atlas's numbers (Carson's own app), for Carson to confirm | Carson | storm-atlas e969d5e storm_leads.py, A42a-2, 2026-12-10 |
| CNV-8 | No City roof record at a known address | +10 points | Provisional: Storm Atlas's numbers (Carson's own app), for Carson to confirm | Carson | storm-atlas e969d5e storm_leads.py, A42a-2, 2026-12-10 |
| CNV-9 | Tier A floor | 55 points and over | Provisional: Storm Atlas's numbers (Carson's own app), for Carson to confirm | Carson | storm-atlas e969d5e storm_leads.py, A42a-2, 2026-12-10 |
| CNV-10 | Tier B floor | 40 points and over (below it: tier C) | Provisional: Storm Atlas's numbers (Carson's own app), for Carson to confirm | Carson | storm-atlas e969d5e storm_leads.py, A42a-2, 2026-12-10 |

## Sign-in lockout (owner 9, Carson 2026-12-14)

Repeated wrong passwords pause sign-in for that email, or for that address, for a short time that doubles with each new lock up to a cap. A right password resets the counts. Better Auth's own rate limit stays as it is.

| ID | Constant | Value | Status | Signs | Source |
|---|---|---|---|---|---|
| LCK-1 | Failed sign-ins before an email is locked | 5 straight wrong passwords for one email (counted for an unknown email too) | Provisional: recommended default, Carson may change it | Carson | Carson, 2026-12-14: build with the recommended option; he may change it later. (docs/briefs/owner9-sign-in-lockout.md) |
| LCK-2 | Failed sign-ins before an address is locked | 10 straight wrong passwords from one client address (an IPv6 address counts as its /64) | Provisional: recommended default, Carson may change it | Carson | Carson, 2026-12-14: build with the recommended option; he may change it later. (docs/briefs/owner9-sign-in-lockout.md) |
| LCK-3 | First lock | 60 seconds. Lock n lasts this times 2 to the power n-1, up to LCK-4 | Provisional: recommended default, Carson may change it | Carson | Carson, 2026-12-14: build with the recommended option; he may change it later. (docs/briefs/owner9-sign-in-lockout.md) |
| LCK-4 | Longest lock | 900 seconds (15 minutes) | Provisional: recommended default, Carson may change it | Carson | Carson, 2026-12-14: build with the recommended option; he may change it later. (docs/briefs/owner9-sign-in-lockout.md) |
| LCK-5 | Forget after | 24 hours with no failed try. After that, failures and locks start again from 0 | Provisional: recommended default, Carson may change it | Carson | Carson, 2026-12-14: build with the recommended option; he may change it later. (docs/briefs/owner9-sign-in-lockout.md) |

## Approvals (2026-11-06)

These are approvals by Carson DeYoung, not constants:

- §2 row 1 (approve T1) and row 8 (the kickoff restructure);
- CLAUDE.md and docs/spec/, this page included;
- session 2 (T2 + T3).

## Montana rule set (Carson, 2026-12-14: Missoula; all unset until Carson and counsel sign)

These apply to a job whose area's rule set is Montana. Until they are signed, a Montana job's state clocks read "not set"; no South Dakota line applies to a Montana job. The agreement is no longer held (Carson, 2026-12-16: "We don't need legal rules. It's just a personal use private app"; chose "Warn, don't block"): a Montana job is prepared, signed and moved on with a warning, and only the federal cancellation window (CLK-4 and CLK-5, 16 CFR 429) is counted, labelled "federal rule only". Signing these lines is optional now, not blocking.

| ID | Constant | Value | Status | Signs | Source |
|---|---|---|---|---|---|
| MTR-1 | Montana home-solicitation cancellation window | — | Unset | Counsel; Carson | Source to confirm with counsel: MCA 30-14-501 to 30-14-508 |
| MTR-2 | Business-day rule for the Montana cancellation window | — | Unset | Counsel; Carson | Source to confirm with counsel: MCA 1-1-216 |
| MTR-3 | Lien notice (the notice of right to claim a construction lien, and its deadline) | — | Unset | Counsel; Carson | Source to confirm with counsel: MCA Title 71, chapter 3, part 5 |
| MTR-4 | Sales or excise tax on a Montana job | — | Unset | Counsel; Carson | Research says Montana has no general sales tax; confirm with the CPA and counsel |
| MTR-5 | Holiday table for Montana clocks | — | Unset | Counsel; Carson | Source to confirm with counsel: MCA 1-1-216 |

## Machine-readable values

Code reads the values below. `npm run constants` copies them into `packages/domain/src/constants.generated.ts`, and CI fails when that copy is stale. Keep this block in step with the tables above; it adds no values of its own.

- Money is dollars written as text ("100.00"); code converts it to integer cents.
- Pitch is rise per 12. Coverage is square feet per bundle. Percentages are percent.
- `null` means unset, and the app shows "unknown". MNY-4 is null on purpose: no excise rate ships in code (T3).
- DUP-2 carries only its distance, the 15 m in the table above; the matching rules are in the table and in code.
- PHO-1, PHO-3 and PHO-4 are bytes written as text. 1 GB is read as 10⁹ bytes and 1 MB as 10⁶, the smaller readings, so a cap never passes its stated value.
- PHO-5 is written as whole seconds (900).
- PHO-6 is a percent of the disk used, written as text (80). The test is "more than", worked out in whole bytes, so exactly 80 does not warn.
- CNV-1 to CNV-10 are points and years written as text (the storm walk list's weights).
- LCK-1 to LCK-5 are failures, seconds and hours written as text (the sign-in lockout's schedule).
- PHO-2 carries its 24 hours of data loss, the figure in the table above; the Owner is warned when no backup has completed within it, plus two hours for the nightly run itself.

```json
{
  "version": "0.6",
  "LAB-1": "100.00",
  "LAB-2": "7.00",
  "LAB-3": "20.00",
  "LAB-4": null,
  "PRC-1": "370.00",
  "PRC-2": "420.00",
  "PRC-3": null,
  "PRC-5": null,
  "PRC-6": null,
  "PRC-7": null,
  "PRC-8": null,
  "QTY-1": "net-2dp",
  "QTY-3": null,
  "QTY-6": null,
  "MAT-1": "Owens Corning TruDefinition Duration",
  "MAT-2": "32.8",
  "MAT-3": "Menards Sioux Falls West, 3001 S Shirley Ave",
  "MAT-4": null,
  "MAT-7": null,
  "MNY-4": null,
  "COM-3": "12",
  "COM-4": "20",
  "DUP-2": { "radiusMeters": "15" },
  "PHO-1": { "capBytes": "8000000000" },
  "PHO-2": { "maxDataLossHours": "24" },
  "PHO-3": { "maxBytes": "50000000" },
  "PHO-4": { "warnBelowBytes": "600000000" },
  "PHO-5": { "linkLifeSeconds": "900" },
  "PHO-6": { "warnAbovePercent": "80" },
  "IDX-1": { "restoreWindowDays": "90" },
  "CNV-1": { "pointsPerInch": "30" },
  "CNV-2": { "capPoints": "60" },
  "CNV-3": { "points": "-40" },
  "CNV-4": { "years": "5" },
  "CNV-5": { "points": "-15" },
  "CNV-6": { "years": "15" },
  "CNV-7": { "points": "15" },
  "CNV-8": { "points": "10" },
  "CNV-9": { "floor": "55" },
  "CNV-10": { "floor": "40" },
  "LCK-1": { "failures": "5" },
  "LCK-2": { "failures": "10" },
  "LCK-3": { "seconds": "60" },
  "LCK-4": { "seconds": "900" },
  "LCK-5": { "hours": "24" }
}
```

## Rules pack (CLK-1 to CLK-8 data, N18-5)

The cancellation clocks read their rules from this block, not from code branches (N18-5). `npm run constants` copies it into `packages/domain/src/rules-pack.generated.ts`, which only `@rooftec/domain/server` exports, and CI fails when that copy is stale. Each Agreement stores the pack version it used and the SHA-256 of the decoded pack, and shows both. A second state, or any change below, is a new pack version.

- **Status.** Version 0.1, **pending counsel**. Counsel signs a version before any clock is used with a customer (constants CLK-1 to CLK-8, "Counsel" in Signing above). Nothing in this block changes a value in the tables above; it holds the same rules as data.
- **CLK-1.** The time zone is America/Chicago. The domain knows only CST and CDT, so another zone needs code work first.
- **CLK-3.** 72 elapsed hours, from either trigger, as two separate clocks.
- **CLK-4.** 3 business days after the transaction day. Saturday counts; Sundays and the holidays below do not. "Midnight" is read as 00:00 at the start of the day after the third business day, in CLK-1 (pending counsel).
- **CLK-5.** The 11 holidays of 5 U.S.C. 6103 for each year from 2026 to 2028, Juneteenth included: 33 dates. Inauguration Day (5 U.S.C. 6103(c)) falls outside this coverage; whether it counts is for counsel. `observed` lists the weekday on which a Saturday or Sunday holiday is observed; with `countObserved` true, an observed day is also not a business day, which gives the later end (pending counsel). A day outside `coversFrom` to `coversThrough` is unknown, never assumed: the table must be extended before 2029.
- **CLK-6.** Unset (null): the hold's release time stays unknown. Only a pack whose version starts with "synthetic-", used in tests, may set it.
- **CLK-8.** 10 business days on the CLK-4 calendar (Saturday counts), ending on the tenth business day after the day the cancellation is received (pending counsel; Monday-to-Friday and calendar-day readings are listed for counsel in the T13 task record).

```json
{
  "version": "0.1",
  "counsel": "pending counsel",
  "signedBy": null,
  "CLK-1": { "timeZone": "America/Chicago" },
  "CLK-3": { "elapsedHours": "72", "triggers": ["executed_at", "insurer_denial"] },
  "CLK-4": { "businessDays": "3", "saturdayCounts": true, "ends": "midnight ending the last business day" },
  "CLK-5": {
    "coversFrom": "2026-01-01",
    "coversThrough": "2028-12-31",
    "countObserved": true,
    "actual": [
      { "day": "2026-01-01", "name": "New Year's Day" },
      { "day": "2026-01-19", "name": "Birthday of Martin Luther King, Jr." },
      { "day": "2026-02-16", "name": "Washington's Birthday" },
      { "day": "2026-05-25", "name": "Memorial Day" },
      { "day": "2026-06-19", "name": "Juneteenth National Independence Day" },
      { "day": "2026-07-04", "name": "Independence Day" },
      { "day": "2026-09-07", "name": "Labor Day" },
      { "day": "2026-10-12", "name": "Columbus Day" },
      { "day": "2026-11-11", "name": "Veterans Day" },
      { "day": "2026-11-26", "name": "Thanksgiving Day" },
      { "day": "2026-12-25", "name": "Christmas Day" },
      { "day": "2027-01-01", "name": "New Year's Day" },
      { "day": "2027-01-18", "name": "Birthday of Martin Luther King, Jr." },
      { "day": "2027-02-15", "name": "Washington's Birthday" },
      { "day": "2027-05-31", "name": "Memorial Day" },
      { "day": "2027-06-19", "name": "Juneteenth National Independence Day" },
      { "day": "2027-07-04", "name": "Independence Day" },
      { "day": "2027-09-06", "name": "Labor Day" },
      { "day": "2027-10-11", "name": "Columbus Day" },
      { "day": "2027-11-11", "name": "Veterans Day" },
      { "day": "2027-11-25", "name": "Thanksgiving Day" },
      { "day": "2027-12-25", "name": "Christmas Day" },
      { "day": "2028-01-01", "name": "New Year's Day" },
      { "day": "2028-01-17", "name": "Birthday of Martin Luther King, Jr." },
      { "day": "2028-02-21", "name": "Washington's Birthday" },
      { "day": "2028-05-29", "name": "Memorial Day" },
      { "day": "2028-06-19", "name": "Juneteenth National Independence Day" },
      { "day": "2028-07-04", "name": "Independence Day" },
      { "day": "2028-09-04", "name": "Labor Day" },
      { "day": "2028-10-09", "name": "Columbus Day" },
      { "day": "2028-11-11", "name": "Veterans Day" },
      { "day": "2028-11-23", "name": "Thanksgiving Day" },
      { "day": "2028-12-25", "name": "Christmas Day" }
    ],
    "observed": [
      { "day": "2026-07-03", "name": "Independence Day (observed)" },
      { "day": "2027-06-18", "name": "Juneteenth National Independence Day (observed)" },
      { "day": "2027-07-05", "name": "Independence Day (observed)" },
      { "day": "2027-12-24", "name": "Christmas Day (observed)" },
      { "day": "2027-12-31", "name": "New Year's Day 2028 (observed)" },
      { "day": "2028-11-10", "name": "Veterans Day (observed)" }
    ]
  },
  "CLK-6": null,
  "CLK-8": { "businessDays": "10", "calendar": "CLK-4" }
}
```
