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
