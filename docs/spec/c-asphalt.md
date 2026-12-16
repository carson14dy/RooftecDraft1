# Stage C: asphalt core

Approved by Carson DeYoung on 2026-11-06 (drafted in session 1).

- **Sources:** plan §4 and §7–§14, §19 (tasks T11–T15 and T17; milestones P03–P05), and the register rows named below.
- **Exit lines served:** A.5, C.1, C.2, C.3, C.4, C.5, C.6, C.7, F.2, F.7.

Stage C is the manual-evidence core for full asphalt-shingle replacement (Dec. 2, B2/B3). Other roof systems show an explicit unsupported state, never an automatic takeoff. T16 (open-source drafts, B2a) runs beside Stage C and blocks none of its tasks. T16 and T17 must both pass before job 1.

## Milestones and tasks

| Milestone | Task | Key acceptance (§19) | Evidence before advancing |
|---|---|---|---|
| P03 | T11 Measurements, sections, recipe, pricebook (L) | Two-mode entry agrees. Hip-plus-dormer sections. A stale price is flagged; a missing price is unknown | FX03–FX05 through the app. FX06 on draft quotes. The qualified human takeoff matches line for line. Estimator permissions (Dec. 1) |
| P04 | T12 Versioned, immutable quotes (L) | An UPDATE on an accepted version fails even in SQL. The customer PDF has no internal figures. A margin of 100% is rejected | FX06 on finalized quotes; FX07 for the quote and its document hash |
| P04 | T13 Agreements, cancellation clocks, order hold (M) | The Friday-before-holiday case passes. The order action is disabled until the computed time. Unapproved wording is labeled "pending counsel". The $0 signing page or PDF sign-and-return, and the delivery records, bind to the version. SMS links sent from Carson's phone are logged | FX15; the live-dependency checklist |
| P04 | T14 Payment ledger and installments, with CG11 (M) | Installments sum to the cent. A replayed event creates no second row or message. A restart mid-transition resumes | FX09 |
| P05 | T15 Readiness, change orders, closeout, with CG6–CG8, CG10 and CG13 (M) | Readiness shows who, when and which version. Complete-but-unpaid is representable. A callback links the original version | FX06 on material orders; FX07's work-order check and v2 impact list; FX08, FX10, FX11; Stage C exit lines |
| Before P06 | T17 Pilot instrumentation and report (S) | Timers and the paperwork-fix log produce the §4 exit table from stored events | CG15, CG16 |

## Measurements and sections (T11)

- **Measurement paths (Dec. 5).** Field input and typed report totals come first, and all four measurement paths are kept. The 5–10 held-out completed jobs stay separate from the five live jobs.
- **Warnings (Dec. 6).** Missing or uncertain measurements raise nonblocking inline warnings and a persistent summary. There is no acknowledgment or completeness gate, and an unknown value is never invented.
- **Corrections (Dec. 10).** Corrections are versioned, a manual override survives reruns, and an accepted snapshot is immutable.
- **Two-mode protocol (S29).** Either the sloped area on the roof, or the footprint times the slope factor for the pitch, with the method recorded. Both entries of the same roof agree within the tolerance in [constants.md](constants.md) QTY-6.
- **Sections and pitch.**
  - RoofSection meaning (S30) and pitch storage (S28): constants QTY-4 and QTY-7.
  - Quantity provenance and pitch ranges (CG2): QTY-5.
- **Reference readings (W4).** On every pilot roof: gauge pitch per section, taped eaves and rakes, eave overhang and a photo of the gauge. Kept apart from the held-out set. The footprint-edge question (walls or drip line) gets answered on job 1.
- **Draft beside measured (N18-17).** The draft guides the visit and never fills a number. Each section shows draft, measured and the difference.
- **Inspection checklist (S5/P14).**
  - One fixed Duration checklist covering layers, decking, ventilation, flashing, gutters and access.
  - Per-line photos, plus pre-existing damage and access-limitation findings.
  - Exports to PDF with the photos.
- **Later.** Connected-roof selection (Dec. 7) comes after the pilot; the pilot uses manual sections.

## Pricing and quantities (T11, T12)

- **Rates.** Labor, threshold, add-on and selling prices are Carson's recorded decisions (Dec. 12, Dec. 14); the values are in [constants.md](constants.md) LAB and PRC.
- **Rate table (A1).** A versioned rate table with provenance. Unset tiers stay unknown, never inferred, and mixed sections price per section.
- **Quantities (A2, P10).** Net, waste, package and billable quantities stay separate. Billable basis and quantity order: constants QTY-1 and QTY-2.
- **Duration recipe (A3).**
  - Validated line for line against a qualified human takeoff.
  - Covers shingles, starter, hip and ridge, underlayment, ice and water, drip edge, vents, boots and fasteners.
  - Uses area, linear and per-structure count primitives.
  - Section-to-product mapping is kept separate from per-product conversion.
- **Pricing modes (A5/B10).** Direct-rate and cost-derived are alternatives, never stacked (PRC-4).
  - Overhead and margin are provisional, with a margin back-solve.
  - A per-job overhead override needs a reason and stays under a company maximum (PRC-8).
  - A nonblocking margin-floor warning appears at approval in both modes; a missing cost shows "floor not checked".
  - Profit is net of the excise factor (MNY-4).
- **Typed final price (Carson, 2026-11-06).** An authorized role may type the final customer selling price directly (PRC-11). Like every version, it needs Owner/Admin approval.
  - **Dated note (A14, 2026-11-30).** 2026-11-16, Carson: "any quote or estimate needs to be approved by owner, admin, or project manager before salesman can give them that estimate or / proposal." The Owner, an Admin or a Project manager approves every quote version before it is shown, handed or sent to a customer. The Owner or an Admin approves every change-order version before it is sent. Sales may hand an approved quote or agreement to the customer from their own phone. Accepted versions and executed documents stay as they are; a change makes a new version. This note follows the sentence above, which stays as it is.
  - Who types a final price is unchanged (PRC-11, question 33, 2026-11-17, "recommended on everything"): only the Owner or an Admin.
- **Money (S27/P17).** Money and rounding rules: constants MNY-1 to MNY-3.
- **Hidden conditions (C14).** Contract unit prices for hidden conditions (for example decking per sheet) with a pre-authorized cap (PRC-10). Within the cap, sheets post at the contract price with photos; over the cap needs a change order.
- **Customer documents (S15, R8).**
  - A "work not included" section prints on customer documents.
  - Internal cost, overhead and profit never appear in a customer PDF, link or export.
  - No draft, inferred, illustrative or radar value prints (invariant 3).
- **On-site quote (W3).** The Owner enters sections, approves and shows the PDF on a phone at the visit. The offline matrix is in [photo-contract.md](photo-contract.md).
- **Engine (N18-3, B8).**
  - The pricing engine is pure functions in `packages/domain` with golden fixtures.
  - Every quote stores the constants version it used.
  - The 25-square case must pass before anything else ships ([acceptance-pack.md](acceptance-pack.md)).
- **One option (N18-4, CG3).** One option per quote in the pilot UI; the model already separates options from versions.
- **Post-pilot.** The three-way re-price prompt on a feed price change (P9). An imported whole-number pitch kept as a range (C4).

## Approval and versions (T12)

- **Approval (Dec. 15).**
  - Owner/Admin approves each quote and change-order version before it is sent.
  - **Dated note (A14, 2026-11-30).** 2026-11-16, Carson: "any quote or estimate needs to be approved by owner, admin, or project manager before salesman can give them that estimate or / proposal." The Owner, an Admin or a Project manager approves every quote version before it is shown, handed or sent to a customer. The Owner or an Admin approves every change-order version before it is sent. Sales may hand an approved quote or agreement to the customer from their own phone. Accepted versions and executed documents stay as they are; a change makes a new version. This note follows the sentence above, which stays as it is.
  - Estimators prepare only, and revised scope or price needs fresh approval.
  - Sending is never acceptance.
- **Version terms (A6, C13).**
  - `valid_until` equals the price-hold days (CLK-10), with material-escalation wording (CLK-11).
  - A rejection reason and a return-to-estimator state.
  - An expired version cannot be accepted.
- **Immutability.** An accepted version never changes (invariant 2); a change creates a new version with provenance.

## Agreements, clocks and hold (T13)

- **Counsel first.** Counsel confirms applicability, content and deadline math before operational use. Wording counsel has not approved is labeled "pending counsel" (G10, T13).
- **Document of record (D20/R1).** Recommended: jobs 1–2 shadow, and jobs 3–5 signed on Rooftec's counsel-reviewed PDF. Each Agreement records which paper was signed.
- **Lifecycle (A6/P2).** Bound to the version ([data-model.md](data-model.md), Documents).
  - A late signature on a superseded version is rejected.
  - Every signer gets the executed copy.
- **Cancellation mechanics (S24/P1):**
  - storm-damage scope, a duplicate detachable notice and the contractor's address;
  - the mailbox rule, a refund within 10 business days (CLK-8), and restocking and emergency-repair lines;
  - the customer's acknowledgment of the notice, and the FTC oral notice recorded with its actor before `executed_at`;
  - conversion to a job is blocked until the acknowledgment exists.
- **Clocks (S31).** Two separate SD triggers (signing, insurer denial) and the FTC three-business-day rule, with no universal 72-hour timer. Values: constants CLK-1 to CLK-5.
- **Hold (S32).** Material orders and dispatch stay held until the computed time (CLK-6, CLK-7). An Owner override records a reason, and `work_commenced_at` is recorded when the hold releases.
- **Who signs and on what (S49, C12).**
  - The contractor identity block prints on the quote, contract, notice, invoice and receipt (S49).
  - Signer authority (C12): an owner-check source and date, and a warning when a tenant or other non-owner signs.
- **Rules pack (N18-5).** Deadlines, notices and holidays are versioned data with test vectors. Counsel signs a version, and each Agreement stores the version it used.
- **Signing at $0 (N18-6, CG4).**
  - PDF sign-and-return is live from day one.
  - Rooftec's own signing page (typed name, e-records consent, document hash, timestamps) runs in simulation mode until counsel approves it.
  - Self-hosted Documenso, run unmodified as a separate service, is the alternative.
  - A late, voided or superseded signature cannot accept a replacement, and a duplicate acceptance counts once.
- **Consent (N18-7).** A consumer-consent step comes before the first electronic notice.
- **Delivery at $0.**
  - Email (S4): sent from Carson's mailbox while the app records recipient, sent-at and file hash, or sent by the app under a defined identity; never from a no-reply address.
  - SMS (N18-1): Rooftec composes the message and signing link, and Carson's phone sends it; app-sent SMS waits for the spending ladder.
- **Pre-send recheck (CG5).** Before anything leaves, check recipient and channel, consent and suppression, current version and approval, and payment or cancellation state. Each recipient gets an outcome.
- **Subcontracts (S36/C10).** A prime contractor's exemption certificate per project is attached to each WorkOrder before start. Subcontract terms cover labor warranty, callback duty, liability, workers' comp or exemption, and the crew's City license.

## Payments (T14)

- **Payment path (Dec. 16).**
  - Payment links plus manual tracking, settling to the contractor's own merchant account.
  - Three installments (MNY-6, MNY-7).
  - Reminders are drafts for Owner/Admin review, and sandbox and no-payment branches are labeled.
  - An invoice, receipt or request is never proof of settlement.
- **Ledger (A7).** Reconciled and append-only:
  - expected-payment rows and due-upon milestones;
  - tender types and a receipt PDF;
  - refunds and reversals as new rows;
  - provider and manual events deduplicated.
- **Invoices and corrections.**
  - Running-balance invoice (P4).
  - The deposit is a percentage with a dollar cap (P5, MNY-7).
  - Corrections go by adjustment invoice or credit memo, never by editing a sent or paid invoice (P18).
- **Numbering, waivers and liens.**
  - Document numbers are never reused (S46, NUM-1).
  - Lien-waiver templates from counsel attach to the progress and final payment milestones (S39).
  - Lien dates (C11): `work_commenced_at` and `last_work_at` per party, with the deadline computed per CLK-9.
- **CPA export (S47).** A company-period CSV with the basis and period the CPA picks, an `owner_furnished` flag, and deposit liability only on an accrual basis.
- **Money states and cost views (CG12, CG14):** [data-model.md](data-model.md), Money.
- **Live links (N18-11).** Live payment links wait for Carson's approval of card and ACH fees; until then the pilot runs the manual ledger (MNY-8).

## Materials (T11 pricebook, T15 orders)

- **Product and store (Dec. 11, Dec. 13).** Default product line, store and refresh: constants MAT-1 to MAT-7. Verify the Menards West store ID from a receipt or the store page before building the pricebook (N18-8).
- **Manual prices (A4/B4).**
  - Manual price entry per SKU with source, time, a stale flag and "re-enter price now".
  - The 5 a.m. refresh job runs against the manual or a permitted source; the scheduler never relabels stale as current.
  - Menards prices are entered by hand until Menards offers a permitted export. A scheduler is not a supplier feed.
- **Orders (A15/S35/S11/P7, P8).**
  - The flow is pick list → purchase → receipt → actual cost.
  - Each order carries a supplier row, delivery or pickup fields and a paid flag.
  - A draft order is created from the accepted version at execution, and purchase stays blocked by the hold.
  - Returns and credits are negative-cost lines with a pickup or delivery photo.
- **Material events (CG6).**
  - Fulfilled units are never reordered.
  - A partial or wrong-color delivery keeps readiness false.
- **Menards handoff without an API (CG7).** The order exports as a PDF and CSV pick list. The receipt photo and typed totals close it.
- **Cost tracking.**
  - Estimated vs actual cost per line, with scope-linked variance (A16).
  - Rescheduling moves the delivery with the crew date and needs a reason (A14/P16). Gates 3, 2026-12-16 (Carson, 2026-12-16: "Nothing for the owner should be blocked"): a move or cancel with no reason warns with Acknowledge and is stored with no reason.

## Readiness, change orders and closeout (T15)

- **Readiness (Dec. 17).**
  - Owner/Admin, or an authorized PM, signs "Ready to install".
  - It covers the agreement, required pre-start payment, materials and delivery, permits and holds, crew and schedule, and site, weather and safety checks.
  - No legal or safety waiver and no measurement gate.
- **Readiness lines.**
  - A manual weather and site review line with actor and time (A20).
  - Permit status shown before sign-off (S2/P12).
- **Crew.**
  - Crew acceptance per WorkOrder version (C1).
  - An expired crew document blocks readiness sign-off (A16/S18/P11).
  - A change clears only the readiness facts it affects (CG8).
  - Static Spanish and English labels on the checklist and work order, if the crew lead reads Spanish first (C6).
- **Change orders.**
  - Each is a new version with Owner approval, and it prints the old, change and new totals (A6/S33/A7/P3).
  - Mid-install method: §2 row 12.
  - **Dated rule (Carson, 2026-12-16: "For legal things I want an acknowledge button but nevers stops you. Only warns with acknowledge").** Accepting a change order with no returned signed copy on file, accepting one on a closed job, and attaching a returned file to a change order that is not yet approved warn with Acknowledge for the Owner and never stop ([acknowledge.md](acknowledge.md)). An acceptance without a signed copy keeps its evidence, with the method "acknowledged_no_signed_copy" and no file, so the record shows none was on file. The totals are unchanged: the contract after an acceptance is the old total plus the change. Apply on the Production page is on from this date (D113.10 waited for this decision). Kept as stops: an accepted change order is never overwritten, a change order needs the executed agreement, a hash that is not the document's, and the other version's acceptance (CG3).
  - **Dated rule (Carson, 2026-12-16: "Nothing for the owner should be blocked"; "Keep the exceptions").** Accepting a quote version or a change order whose valid-until is unknown (CLK-10 unset) warns with Acknowledge for the Owner (`quote.accept_validity_unknown`) and goes through with the valid-until "not set". Preparing a quote on an accepted version whose agreement is executed warns with Acknowledge (`quote.prepare_on_accepted`) and is prepared as a change order on it. Kept as stops: no executed agreement yet (the answer says to execute it first), and a second version approved or accepted while one is accepted (CG3; the answer says to start a change order).
  - Each accepted change gets a change-impact list (CG10). It covers unfulfilled material lines, crew instructions, dates, readiness facts and invoices, each with an owner and next action; delivered facts and old versions stay intact.
- **Project summary (CG13).** Accepted scope and version, readiness, and money (contract, invoiced, collected, receivable, remaining), each linked to its source record. Every exception names a person and next action.
- **Closeout (Dec. 18, A21).**
  - The required stage photos ([photo-contract.md](photo-contract.md)) and a final checklist.
  - Physical completion, paperwork and paid balance tracked separately (N18-12).
  - Punch items, a certificate of completion, and a warranty document with the labor-warranty years. Gates 3, 2026-12-16 (Carson, 2026-12-16: "Nothing for the owner should be blocked"): physical completion with an open punch item or a stage with no photo, a callback before completion, and a readiness sign-off with a not-ready line of materials, crew, work order, schedule or site each warn with Acknowledge and go through; the agreement, payment, permit and crew-document lines, the completion day and the certificate and warranty facts are unchanged.
  - The Owens Corning evidence pack: shift-code photo, color, squares, receipt.
  - A callback is a linked service Project whose cost posts to the original job.
  - A manufacturer registration line (N18-13).
- **Emergency tarp (N18-9, needs Carson's decision).** A job type with a standing price the Owner approves once. It records the photo, the customer's verbal OK and the time.

## Insurance-funded jobs (pilot only if a job is insurance-funded)

- **Per-job decision (S26/R3).** Decided per job. Any insurance-funded job brings in:
  - the deductible prohibition (S25, SDCL 37-24-50): a discount equal to the deductible is refused with a message;
  - the denied-claim path (C2): a linked cash version that needs fresh acceptance;
  - the advocacy boundary (W5);
  - A17's minimum fields (insurer, claim number, deductible, payer).
  - since 2026-11-17 (Carson): the date of loss, the adjuster's name and phone, and the insurer's papers as attached files, typed and read by the same roles as the four fields. Supplements and check tracking are not added; they stay with A17's full scope.
- **Mortgage-holder funds (CG11).** Funds held by a mortgage holder show as "held by mortgage company", never as paid.
- **More insurance jobs.** If 3 or more of the 5 jobs are insurance-funded, A17's full scope joins.

## Pilot instrumentation and metrics (C8/W1, T17)

- **Timers (W1).** The app stamps events, not opinions: inquiry received, first contact, arrival on site, sections entered, PDF approved, sent, signed, and photo capture-to-durable.
- **Fix log.** Carson keeps a one-line log of every manual paperwork fix, in both systems.
- **Baseline (D17, W1).** Logged on the paper job before job 1: paperwork fixes, minutes from arrival to approved quote, on-roof minutes, office minutes per job, and photos and documents per job.
- **Per-stage minutes (C8).** In both systems: inquiry-to-contact, arrival-to-PDF, on-roof, sections-to-approved-PDF, approved-to-signed and capture-to-durable.
- **Counts (C8).** Fixes, quantity misses, margin drift, photos and documents. Targets and a review question are set before job 1.
- **Total task effort (CG23).** Setup, checking, corrections, duplicate entry, support, and every failed or abandoned attempt, in both systems. The pass mark stays at or below the baseline; the report shows the result against a 20% reduction target (§2 row 31).
- **Draft vs measured** logged for every pilot roof, with no accuracy claim.
- **Report.**
  - Generated from stored events, never typed (N18-14).
  - Every figure opens its definition and the events behind it, and an independent CSV export reproduces each total (CG15).
  - An operational error queue lists failed jobs, sends, uploads and price refreshes, each with its owner and recovery step, and no secrets shown (CG16).
- **Exit table (§4) that T17 produces.**

  | Measure | Pass mark |
  |---|---|
  | Lost job, photo or payment records | 0 |
  | Customer-visible version or payment discrepancies | 0 |
  | Paperwork fixes on Rooftec-signed documents | 0, reported beside the baseline count |
  | Sections-to-PDF time (median) | 5 minutes or less |
  | Arrival-to-PDF time and office minutes per job | At or below the baseline |
  | Bundles short or returned | 1 or fewer per job |
  | Realized margin per job | Reconciles to the CPA's books to the dollar |
  | Photo durability | The wipe-before-backup test re-uploads 100% of photos from the phones |
  | Restore and export | The restore drill passes; the export reopens without the app |
  | Field use | The tester finishes job 1 crew tasks unaided; the crew lead rates the flow 4 of 5 or better after job 5 |
  | Draft vs measured | Logged for all five roofs, with no accuracy claim |
  | Total task effort per job | At or below the baseline; reported against the 20% target |
  | Job summary teach-back (CG13) | Both pilot users explain each job's scope, readiness and money from the Project summary alone |

## Open items

| # | Item | Needed before | Owner |
|---|---|---|---|
| 1 | First band's upper bound, later labor tiers, and stories, layers, access, repair and disposal rates (A1) | Labor above 7.00/12 can price | Carson |
| 2 | Customer pitch add-on amounts (Dec. 14) | T12 | Carson |
| 3 | Waste factor, overhead, margin, margin floor and the company overhead maximum (§2 row 7) | T12 | Carson, CPA |
| 4 | Installment amounts, milestones and due dates (§2 row 11) | T14 | Carson; counsel checks the deposit |
| 5 | Price-hold days and the material-escalation rule (C13) | T12, T13 | Carson, counsel |
| 6 | Two-mode measurement tolerance (S29) | T11 | Roofing reviewer |
| 7 | Mid-install change-order method (§2 row 12) | T15 | Carson |
| 8 | Hidden-condition unit prices and cap (§2 row 13) | T12 | Carson, counsel |
| 9 | Labor-warranty years and manufacturer registration (§2 row 14) | T15 | Carson |
| 10 | Menards West store ID, Duration SKUs and prices, and a stale threshold (§2 row 15) | T11 | Carson |
| 11 | Emergency tarp standing price (§2 row 16) | Job 1 | Carson |
| 12 | Insurance-funded or not, per job (§2 row 18) | The paper job | Carson |
| 13 | Document of record (§2 row 19) | Job 3 | Carson, counsel |
| 14 | How each recorded delivery path runs at $0, including CG4's signing page (§2 row 10) | Stage C | Carson, counsel |
| 15 | Counsel and CPA review, the first non-$0 spend (§2 row 9), including rules-pack v1 | T13 and T14 wording; job 1 quote | Carson |
| 16 | Closed 2026-11-17: the S31 Friday-5-p.m.-before-a-Monday-holiday test is S31-V1, a signing on Friday 2027-05-28 at 5:00 p.m. CDT before Memorial Day. The advisor Carson named signed it, as Carson delegated (`fixtures/golden/s31-holiday-clocks.json`). Counsel still confirms the rules | T13 | Implementer, counsel |
| 17 | The effort target in the exit review (§2 row 31) | Exit review | Carson |
| 18 | The paper job and baseline (§2 row 20) | Pilot metrics | Carson |
| 19 | Who may type a final selling price, and how it shows against costs and the margin floor (PRC-11) | T12 | Carson |
