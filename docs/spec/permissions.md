# Permissions

Approved by Carson DeYoung on 2026-11-06 (drafted in session 1).

- **Sources:** plan §17 starting permissions (CG20), Dec. 1 / A8, Dec. 9, Dec. 10, Dec. 15, Dec. 17, Dec. 20 and G11.
- **Session 1 decision:** Carson's decision on what an authorized PM is, made 2026-11-06.
- **Exit lines served:** A.2, B1.3, B1.5, F.3.

## When each role arrives (Dec. 1)

- **Stage B:** Owner/Admin and Crew, with a fixed matrix.
- **Stage C:** Estimator (Dec. 1 calls it Estimator/Salesperson) and the authorized-PM grant.
- **Stage D:** the custom-role builder.

## Starting matrix

| Role or grant | Arrives | Allowed | Denied or separate |
|---|---|---|---|
| Owner/Admin | B, fixed matrix | Configure the company. Approve every quote and change-order version before it is sent (Dec. 15). Approve sends. Reconcile money. Manage exports and assignments. Confirm roof-history conflicts (Dec. 9). Sign readiness (Dec. 17) | Stronger verification for sensitive actions (G11). No legal or safety override |
| Crew | B, fixed matrix | Assigned work. Allowed notes, photos and checklists. Work-order acceptance (C1) | No prices, money ledger, contact export or unassigned jobs. Offline writes only append evidence (Dec. 20) |
| Estimator | C | Measurements (edit by default, Dec. 10), inspection evidence and estimate drafts | No quote or change approval by role name: estimators prepare only (Dec. 15). Internal costs and roof-history conflict confirmation only with an explicit permission (Dec. 9) |
| Authorized PM: a grant, not a role | C | Readiness sign-off, once Owner/Admin grants it to a named Estimator (Carson, 2026-11-06) | Not quote approval, financial authority or a safety certification. Never granted to Crew, because readiness covers the pre-start payment and Crew sees no money |

**The building index (MX1, 2026-11-08):** map tiles, the building list and one building's facts use `property.read`: Owner/Admin and Estimators may read them, and Crew are refused. The index is the same for every company and holds no person. A building shows the caller only their own company's properties, under row-level security.

**Storm data (MX3, 2026-11-08):** `storm.read` lets Owner/Admin and Estimators read the shared NOAA storm reports, radar estimates and source checks. Crew have no Maps access and are refused. The data holds no person and no company record, so every company reads the same rows. Writing is the import command's alone.

**Canvassing (MX4, 2026-11-08; [map-storm-expansion.md §9](../plan/map-storm-expansion.md#9-decisions-for-carson), decisions 3 and 4, built as proposed):**
- `canvass.read` and `canvass.record`: Owner/Admin and Estimators see the company's canvass statuses, notes, assignments and territories, and record a status or note on a building.
- `canvass.manage`: Owner/Admin alone assigns buildings, draws, renames, reassigns and retires territories, records each canvasser's City peddler licence (W6) and downloads the canvass export.
- Crew have no Maps access and are refused.
- The database enforces two rules besides the role check:
  - Do not knock is permanent for the company's building (LP3);
  - a door-knock outcome (No answer, Not interested, Interested, Inspection booked) needs the recorder's current peddler licence on file (W6).
- A canvass status never creates a lead: creating stays Owner/Admin through T7.

**Rules from Carson's answers of 2026-11-17 and 2026-11-18.** The roles General contractor, Project manager and Sales arrive with task A14 of the app plan, which writes their rows in the matrix above. These rules are what that task and the tasks named below build.
- **The payment schedule** (Carson, 2026-11-17: "yes to both, they can see the amounts"): on a quote, an agreement or a contract, the deposit and installment amounts show to Sales on their own jobs and to the Project manager on every job. Recording a payment, the ledger, received payments, receipts, invoices and the outstanding amount stay with Owner/Admin. The General contractor sees no customer amount.
- **Taking money** (Carson, 2026-11-17: "No door to door, only me or admin take payments"): only Owner/Admin sends a pay link, takes a card or records a payment. No stored permission opens this for another role. Nobody sells, signs or takes a payment at the door.
- **Commission** (Carson, 2026-11-17): a Sales member reads their own commission lines and amounts on jobs they sold. Owner/Admin reads all and approves a line. The Project manager and the General contractor read none. A commission never shows in a count table, a ranking, a report total or on a phone. Carson accepted that a rep can work out the profit of their own jobs from it; costs, margin and other jobs stay hidden.
- **The City's records** (Carson, 2026-11-17: "We can keep the contractor and owner in the tool."):
  - a permit's number, type, status, dates, tag and description: Owner/Admin, the Project manager, Sales and the General contractor;
  - owner names on record and the owner-occupied status: Owner/Admin, the Project manager and Sales;
  - an owner's mailing address and a permit's contractor name: Owner/Admin only;
  - Crew and the crew phone: the job's saved permit line only;
  - refresh, upload an export, change a tag: Owner/Admin only.
  No stored permission gives the General contractor or Crew an owner name, a mailing address or a contractor name.
- **The permit on a job** (Carson, 2026-11-18, "defaults on all"): Owner/Admin and the General contractor record it and run the City lookup. The Project manager and Sales read it. Only Owner/Admin records "No permit needed", with a reason.
- **Words and language** (Carson, 2026-11-17): each member sets their own language. Only Owner/Admin changes a word or approves a paperwork version.
- **Offline** (Carson, 2026-11-17): Crew's offline writes are unchanged and still only append evidence (Dec. 20). Two other phones have dated rows in the offline matrix of [photo-contract.md](photo-contract.md): the canvass phone saves a door result with no signal and sends it later, and the sales phone reads today's appointments, with no amount stored, and an approved quote its user has already opened, with its price. Nothing else is read or written offline.
- **Claim details** (Carson, 2026-11-17): on an insurance-funded job the insurer, the claim number, the deductible, who pays, the date of loss, the adjuster's name and phone, and the insurer's papers are typed and read by Owner/Admin and the Project manager on every job and by Sales on their own jobs. The General contractor sees only the word "insurance".
- **Job files** (Carson, 2026-11-17): a file added to a job has a kind. Owner/Admin and the Project manager add one on every job, Sales on their own jobs, and the General contractor on the jobs his work covers. Who opens it, by kind: Permit, everyone who can open the job; Insurance and Other, Owner/Admin, the Project manager, and Sales on their own jobs; Supplier, Owner/Admin. The General contractor opens Permit files and any file he added himself. A file a person may not open is not listed for them.

## Enforcement

- **Where permissions apply.** Each permission is an action on a resource within a scope. It is enforced on records, fields, files, links and exports (A8).
- **Who decides.**
  - API authorization decides; row-level security is the second layer (G1, invariant 1).
  - The company comes from the session's membership (invariant 8).
- **When changes take effect.**
  - A role change applies at the next authenticated action (FX02).
  - A revoked session or device is denied at its next connection (G11).
- **Crew and prices.** Crew sees no price through the UI, API, attachments or cache (FX02).
- **Imported content.** Free text and imported content never expand permissions (§17, A22, FX14).

## Authentication (G11)

- **Membership.** Invite-only; no public sign-up.
- **Sign-in.** Email and password, or a magic link.
- **Verification.** Stronger verification for Owner/Admin.
- **Sessions.** Server sessions can be revoked, and the crew mobile session lasts longer.

## Tests

- **T5 (B1):** tests every denied Owner/Admin and Crew cell on the API, blob and export paths (CG20, A8), with [FX02](acceptance-pack.md).
- **P03–P05:** test the Estimator and authorized-PM cells (§17).

## Open items

| # | Item | Settled in | Owner |
|---|---|---|---|
| 1 | Exact MFA, recovery and session-expiry policy. G11 says it is "still to implement" | T4 | Carson |
| 2 | Which actions count as sensitive and need stronger Owner/Admin verification | T4 | Carson |
| 3 | What Crew sees of customer contact details on an assigned job. The plan bars contact export and prices; it does not settle names and phone numbers on the job screen | T5, T8 | Carson |
| 4 | How long the crew mobile session lasts. S37 requires it to outlive a day offline | T4 | Carson |
