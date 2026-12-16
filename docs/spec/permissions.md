# Permissions

Approved by Carson DeYoung on 2026-11-06 (drafted in session 1).

- **Sources:** plan §17 starting permissions (CG20), Dec. 1 / A8, Dec. 9, Dec. 10, Dec. 15, Dec. 17, Dec. 20 and G11.
- **Session 1 decision:** Carson's decision on what an authorized PM is, made 2026-11-06.
- **Exit lines served:** A.2, B1.3, B1.5, F.3.

## When each role arrives (Dec. 1)

- **Stage B:** Owner/Admin and Crew, with a fixed matrix.
- **Stage C:** Estimator (Dec. 1 calls it Estimator/Salesperson) and the authorized-PM grant.
- **Stage D:** the custom-role builder. A bounded form of it came forward in task A14 (the permission store below); naming a brand-new role is not built.
- **A14 (2026-11-30):** the General contractor, Project manager and Sales roles as real server roles, the Admin seat and the permission store.

## Starting matrix

| Role or grant | Arrives | Allowed | Denied or separate |
|---|---|---|---|
| Owner/Admin | B, fixed matrix | Configure the company. Approve every quote and change-order version before it is sent (Dec. 15). Approve sends. Reconcile money. Manage exports and assignments. Confirm roof-history conflicts (Dec. 9). Sign readiness (Dec. 17) | Stronger verification for sensitive actions (G11). No legal or safety override |
| Crew | B, fixed matrix | Assigned work. Allowed notes, photos and checklists. Work-order acceptance (C1) | No prices, money ledger, contact export or unassigned jobs. Offline writes only append evidence (Dec. 20) |
| Estimator | C | Measurements (edit by default, Dec. 10), inspection evidence and estimate drafts | No quote or change approval by role name: estimators prepare only (Dec. 15). Internal costs and roof-history conflict confirmation only with an explicit permission (Dec. 9) |
| Authorized PM: a grant, not a role | C | Readiness sign-off, once Owner/Admin grants it to a named Estimator (Carson, 2026-11-06) | Not financial authority or a safety certification. Never granted to Crew, because readiness covers the pre-start payment and Crew sees no money. Since A14 the Project manager is a role of its own, signs readiness by that role, and approves a quote version (dated line 4 below) |

**The building index (MX1, 2026-11-08):** map tiles, the building list and one building's facts use `property.read`: Owner/Admin and Estimators may read them, and Crew are refused. The index is the same for every company and holds no person. A building shows the caller only their own company's properties, under row-level security.

**Storm data (MX3, 2026-11-08):** `storm.read` lets Owner/Admin and Estimators read the shared NOAA storm reports, radar estimates and source checks. Crew have no Maps access and are refused. The data holds no person and no company record, so every company reads the same rows. Writing is the import command's alone.

**Canvassing (MX4, 2026-11-08; [map-storm-expansion.md §9](../plan/map-storm-expansion.md#9-decisions-for-carson), decisions 3 and 4, built as proposed):**
- `canvass.read` and `canvass.record`: Owner/Admin and Estimators see the company's canvass statuses, notes, assignments and territories, and record a status or note on a building.
- `canvass.manage`: Owner/Admin alone assigns buildings, draws, renames, reassigns and retires territories, records each canvasser's City peddler licence (W6) and downloads the canvass export.
- Crew have no Maps access and are refused.
- The database enforces two rules besides the role check:
  - Do not knock is permanent for the company's building (LP3);
  - a door-knock outcome (No answer, Not interested, Interested, Inspection booked, Come back) needs the recorder's current peddler licence on file (W6): the results whose `needs_licence` is set (data-model.md).
- A canvass status never creates a lead: creating stays Owner/Admin through T7.
- **Roles as built (2026-12-10, A42a-1, rows W19 and W20).** The permission store and the database guards (migrations 037 and 038) give:
  - the Owner and Admins: read, record and manage;
  - Sales (the Estimator) and the Project manager: read and record, no manage;
  - the General contractor: read only; record and manage are refused in the route and in the database guard;
  - Crew: none.
  `canvass.manage` stays assigning, territories, peddler licences and the export. Do not knock needs a reason, Sign posted or Asked not to return (W20), for every role that records it. The 500-building cap is per request, on a bulk assignment, and is a route rule.
  - 2026-12-10 (A42a-1, rows W19 and W20): this list replaces the two role lines above, which named only Owner/Admin and Estimators. The tests are `tests/integration/a42-canvass.test.ts`.
  - Sources for the roles named here:
    - the General contractor reads only: the plan's A42 row, "Canvass is read-only for Jaran and the canvass phone is not offered to him", and the plan's role table row "Canvass" (1.4a);
    - the Project manager: Carson, 2026-11-17, "Project manager can be Allen. Let's keep it at default" (decision register, answer 4 and its mapping E11: the default is "Sales' rights on every job" plus approving and returning quotes, assigning jobs and signing readiness), with A14's record ("canvasses as Sales do", `docs/tasks/A14.md`, migrations 037 and 038).
    - Reading, not a signed line of its own: no signed line names the Project manager's canvass rights word for word; they follow from "Sales' rights". It is listed as open for Carson in the change note.

**Rules from Carson's answers of 2026-11-17 and 2026-11-18.** The roles General contractor, Project manager and Sales arrive with task A14 of the app plan, which writes their rows in the matrix above. These rules are what that task and the tasks named below build.
- **The payment schedule** (Carson, 2026-11-17: "yes to both, they can see the amounts"): on a quote, an agreement or a contract, the deposit and installment amounts show to Sales on their own jobs and to the Project manager on every job. Recording a payment, the ledger, received payments, receipts, invoices and the outstanding amount stay with Owner/Admin. The General contractor sees no customer amount.
- **Taking money** (Carson, 2026-11-17: "No door to door, only me or admin take payments"): only Owner/Admin sends a pay link, takes a card or records a payment. No stored permission opens this for another role. Nobody sells, signs or takes a payment at the door.
- **Commission** (Carson, 2026-11-17): a Sales member reads their own commission lines and amounts on jobs they sold. Owner/Admin reads all and approves a line. The Project manager and the General contractor read none. A commission never shows in a count table, a ranking, a report total or on a phone. Carson accepted that a rep can work out the profit of their own jobs from it; costs, margin and other jobs stay hidden.
- **Reports** (A48a, 2026-12-12, engine lane reading for Carson to overrule): margin by job and the CPA export are Owner/Admin only, whatever is stored or granted: margin holds the permit fee (W46) and a profit, which the commission lock keeps with the Owner and Admin, and the export lists deleted jobs and typed references, which A47 shows to the Owner and Admin alone. Receivables by job and unpaid invoices by age follow `payment.read` (Owner/Admin by default); a stored Payments Read opens them for Sales, the Project manager or the General contractor, over every job, as the payments read does. The company sum (`outstandingTotal`) and the CPA export are company totals and need the revenue switch (A16a) for the role, the Owner's included; unpaid invoices by age are counts, not a sum. The timers route follows `project.read` (Owner/Admin, the Project manager, Sales and the General contractor, not Crew) and shows minutes only. The Reports area itself opens no action. On screen (A48b, 2026-12-12): `/api/me/access` answers `may.reports` (full for the Owner and an Admin, read for a stored Reports Read, none otherwise). Full draws the whole Reports board; read draws the paperwork dates as `/api/home/paperwork` answers that person (no amounts) and every other section "Owner only"; none draws the permission panel. A stored Reports Full is refused. The page computes no money or total itself. The W8 count reports (`/api/counts/quotes`, `/retired`, `/sources`, 2026-12-12) are Owner/Admin only by role (`canSeeCommission`), refused to a stored Reports Read and to a View-as session of another role; they hold counts and row names only, in list order. The pilot records (A48a part 2, 2026-12-12: the paperwork fix log, the baseline, the review results; `/api/pilot/*`) are read and written by the Owner and an Admin only, by role (`canSeeCommission`); a stored Reports Read and a View-as session are refused; the job history shows a fix line only as the label "Paperwork fix".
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

## Roles, the permission store and the fixed locks (A14, 2026-11-30)

Source: plan 1.4, 1.4a and 1.4b, and Carson's answers of 2026-11-16, 2026-11-17 and 2026-11-18. The lines below are his words; the app plan's "decision register" part B holds the same lines. They add to the table above and, where they differ, they are the later answer.

**Dated lines.**
1. 2026-11-16, Carson: "sales may create leads." Sales may create a lead, including from a building on Maps or Canvass, and see every open job, without amounts on a job that is not their own. This replaces "creating stays Owner/Admin". (The server lets Sales create a lead now; reading every open job and the own-job scope arrive with A15 and A17.)
2. 2026-11-16, Carson: "Jaren get his own general contractor role and record purchases with quantities and prices and whatever else in the back end. He can control everything in the back end and visual, have a read only of everything in the front end." And the same day: "as just a general contractor, he doesn't need to see customer amounts. But permissions can be added in settings from owner or admin." General contractor is a role of its own. It has full use of Materials, Production and Closeout work, full use of a job's photos on the jobs assigned to it, and read-only use of the sales side and the customer record. It sees purchase costs, supplier prices and labor rates. It sees no customer amount: no estimate, quote, contract or change-order amount, no customer rate, no payment amount, no company total, no margin and no overhead, unless Owner/Admin adds that permission. The Crew role is unchanged and still sees no price.
3. 2026-11-16, Carson: "the owner can always change roles, plus add more permissions", and "permissions can be added in settings from owner or admin." Owner/Admin may change a member's role, change what a role may do, and add a permission for one member. Only the Owner makes or removes an Admin. These actions are not grantable to another role: voiding a version; approving, returning, voiding or applying a change-order version; executing or voiding an agreement; recording a cancellation; the hold override; recording a customer payment, customer invoice, credit memo or refund; closing a job; roles, permissions, invites, access and devices; settings; permanent delete; full export.
4. 2026-11-16, Carson: "any quote or estimate needs to be approved by owner, admin, or project manager before salesman can give them that estimate or / proposal." The Owner, an Admin or a Project manager approves every quote version before it is shown, handed or sent to a customer. The Owner or an Admin approves every change-order version before it is sent. Sales may hand an approved quote or agreement to the customer from their own phone. Accepted versions and executed documents stay as they are; a change makes a new version. This replaces "Not quote approval" in the authorized-PM row for quote versions. A Project manager still has no financial authority and gives no safety certification.
5. 2026-11-16, Carson: "Yes, Jaren should have it whenever he is assigned the job from owner or admin or project manager." Owner/Admin or a Project manager assigns a job. The General contractor may sign readiness on a job assigned to him. He sees the pre-start payment as a word. This replaces "Never granted to Crew" for the General contractor only. (The assignment record is A15; until then the General contractor signs readiness only with the "May sign readiness" grant.)
6. 2026-11-16, Carson: "can add and file them on any job that is assigned to him." The General contractor adds, captions, retakes and files photos only on a job assigned to him. (A15.)
7. 2026-11-17, Carson: Admin, "Yes". Project manager, "Project manager can be Allen. Let's keep it at default. With permissions subject to change from owners settings like with every role and every permissions. But this can be the default." An Admin does everything the Owner does, except make another Admin or change the Owner's role. Project manager is a role with the default rights recorded here, and Allen holds it. The Owner can change a role's rights in Settings.
8. 2026-11-17, Carson: "Yes install work pay. Yes he can change it." The General contractor sees and may change the labor lines that are prices and what one crew is paid (the rate override on a crew record). Pay-to and terms on a crew record stay with the Owner or an Admin.
9. 2026-11-17, Carson: "recommended on everything" (questions 32 to 35, canvas decisions C1 and C3). A Project manager may approve a quote version that he prepared, and the record names him as preparer and approver. Only the Owner or an Admin types a final price on one quote (PRC-11 unchanged). The General contractor reads no customer message thread or sent document unless the Owner or an Admin adds that permission. The General contractor enters a change order's scope, quantities and costs, and the Owner or an Admin sets the price. The General contractor records a supplier's invoice, credit and payment on Materials; the fixed lock covers customer money only. In the office app Sales read "Owner only" in place of deposit and installment amounts and open no money document on a job that is not their own. (Replaced by Carson's sixth-round answer of 2026-11-17, "yes to both, they can see the amounts": Sales see the deposit and installment amounts on their own jobs and the Project manager on every job; the rule at the top of the rounds 6 to 27 list stands.)
10. 2026-11-17, Carson: "Yes" to question 21(e). The two `CLAUDE.md` sentences on who approves a quote and where a price comes from are brought up to date (done in A14).

**The five roles.** The stored values are `owner_admin` (the Owner, or an Admin: the same recorded role, with `is_owner` marking the Owner), `project_manager`, `estimator` (Sales), `general_contractor` and `crew`. The Office seat is gone; an Office role later is a new question.

**How "may this person do this" is answered** (server/authorize.ts, packages/domain/src/access.ts), in this order:
1. The fixed locks, written in code. A locked action is answered from the roles the lock names and from nothing else: no stored row, grant or added permission opens it for another role or closes it for those roles.
2. The permissions added for the person, and the three named grants (May sign readiness; Sees internal costs; May confirm roof history).
3. The stored changes to the person's role (none, read or full, by area).
4. The role's default from the design's access table (`design/canvas/v1`, the ACCESS list; generated into `packages/domain/src/access.generated.ts` by `npm run access`), plus the extras below, minus the withheld cells.
An answer that carries a customer amount also needs the person's Customer amounts level to be Read. Crew takes no stored change at all. A change applies at the person's next action because the server reads the membership, the grants and the newest stored rows on every request. A stored row the rules refuse (a fixed lock, a role the area does not take, a level past the area's limit) is ignored even if it reached the table, and the database refuses to write one (`permission_cell_ok()`, migration 038).

**Fixed locks** (no switch opens these; only a dated line here can change one):
- Approve or return a quote version: the Owner, an Admin or a Project manager. Void a quote version; approve, return, void or apply a change-order version: the Owner or an Admin.
- Show, hand over or send a quote, estimate or proposal: only as an approved version, every role, every path. Sales and a Project manager hand over an approved quote or agreement, nothing else: a quote while its version is approved, an agreement while the agreement itself is approved (prepared and approved by the Owner or an Admin; its quote version is normally issued or accepted by then). The database says the same.
- Type a final price on one quote (PRC-11): the Owner or an Admin.
- Execute or void an agreement; record a cancellation; override the order hold: the Owner or an Admin.
- Record a customer payment, customer invoice, credit memo or refund; send a pay link; take a card: the Owner or an Admin only ("No door to door, only me or admin take payments"). Supplier invoices, credits and payments on the Costs tab are purchase records and are not part of this lock.
- Close a job: the Owner or an Admin. Assign a person to a job: the Owner, an Admin or a Project manager.
- Service areas (`area.manage`, Carson 2026-12-14 via the A60a brief): create, edit, set the default and delete a service area: the Owner or an Admin only. Every signed-in member reads the list (`GET /api/areas`); the per-area row counts that the delete guard uses go only to a holder of `area.manage`. An area's rule set and data region are read-only through the API; it sits in no access-table area, so no stored change, added permission or grant opens it.
- Change a role, add or remove a permission, invite, remove access, manage devices; change a setting or the revenue-totals switch (stored per role, off for every role by default and checked by every route that answers a company total: A16a, [data-model.md](data-model.md)); delete for good; export everything: the Owner or an Admin. Only the Owner makes or removes an Admin, and nobody changes the Owner's own role or removes the Owner.
- Sales commission: the Owner or an Admin read all, Sales read their own; the Project manager and the General contractor never (rows W36, W54). No stored row changes the cells.
- The City's records: owner names on record never reach the General contractor or Crew; an owner's mailing address, a permit's contractor name and refreshing the City's records are the Owner's or an Admin's.
- Montana public data (A60d, 2026-12-15): the same views and rights cover every data region. Montana parcels carry owner names on record only (no mailing address is requested), and Missoula permits carry no contractor; refreshing an area's sources from Settings → Areas is `city.refresh` (the Owner or an Admin).
- Areas (A60e, 2026-12-15): "Import storms" for an area (free NOAA sources, the area's region, at most 90 days a press) is `area.manage` (the Owner or an Admin); a new area's data region is assigned by the database for the same roles. A person presses it: no timer.
- Payments, Customer amounts and Margin and overhead can be added as Read, never as Full.
- No one, the Owner included, gets a legal or safety override the recorded rules do not give.

**Role defaults.** The design's access table decides (areas: 28 in the design, 8 more from rounds 6 to 27). Beyond the table: the Project manager is the authorized PM (reads and signs readiness, records a site review) and assigns crew; the General contractor assigns crew, reads the company's photos, reads and changes a crew's rate override, and sees the permit fee (a job cost; never the Project manager, Sales only with "Sees internal costs"); every office role reads sources and evidence. The server holds back, until the task named builds a view that leaves money out, the cells the table gives the General contractor on Pipeline changes (A15), Quote and Agreement reads (A15), and the Pricebook's writes (A43); Sales' own-job cells wait for A15's job scope. tests/unit/access.test.ts lists each, and A51 fails while any remains.

**What the store may claim (A14 review round 1, 2026-11-30).** The store never claims a right the database refuses. Per area it names the roles that may hold Full; another listed role stops at Read. Sales and the Project manager: Materials, Cost, Production, Closeout and Permit record stop at Read (the database's guards for those writes name the General contractor and the Owner or an Admin). The General contractor: Quote and Canvass stop at Read. The Pricebook: no role-wide Full for any role. A supplier price is written by a person who sees it (plan 1.4c rule 3): the Owner or an Admin; Sales or a Project manager with "Sees internal costs" (Full on the pricebook for that one person); and the General contractor, who reads and writes supplier prices and the labor lines LAB-1 and LAB-3. Adding a product and working the Suppliers tab in full, which the plan gives him, are held back until A43b (an open item for Carson); until then he does not add or change a product. His right is the narrow "pricebook.price" (A43), not cost.read: his Pricebook reads Read with the price actions listed as a partial right. It lets him see the supplier prices on the Pricebook, in the import preview (old and new value) and in a product's price history, and nothing else: no customer rate (PRC-*), standing price, overhead, margin, job cost or hidden-condition price. The route and the database (can_read_supplier_prices, price_event_visible) say the same. Sales or a Project manager without the grant, and Crew, see a product's state and no amount, and cannot import. A stored Pricebook level equal to the General contractor's default (Read) changes nothing; storing None removes both his read and his price writes. The store has no level that keeps his read and takes away only the price writes (an open item for Carson). The commission basis at closing is the commission lock's: the Owner or an Admin only. A removed Admin comes back only by the Owner's hand. `GET /api/me/access` reports what the server really answers.

**The permit fee** (W46): the Owner and Admin, the General contractor, and Sales with "Sees internal costs". The Project manager never, with or without the grant. This replaces A10's stand-in (the Estimator with the readiness grant).

**The Costs tab (A35, 2026-12-10, our reading of dated line 2 and the access table's "cost" area).**
- **Who sees it.** The job's costs open with `cost.read` or `purchase.read`: each state with its own total, never added together. The direct and recorded totals include the permit fee, so they need `permit.fee` too (see below). That is the Owner and an Admin, the General contractor, and a member with "Sees internal costs" or a stored Cost Read.
- **The permit fee.** The fee, the card fee and the totals that include them still need `permit.fee`. Anyone else reads them as "withheld".
- **The price paid** on a purchase goes only to `purchase.read`.
- **What the General contractor never sees** in the answer: the contract amount (unless the Owner or an Admin adds Customer amounts for him, dated line 2), profit, realized margin, commission or the hold override.
- **The delivered default (A35 order settings).** Only a delivery recorded by an `agreement.manage` holder (Owner/Admin) takes its `receivedAs` from the order's pick-up or delivery choice; the General contractor's delivery saves with no stated receipt and writes no lien day, as before (A14.md:92).
- **Where it is tested:** `tests/integration/a35-materials.test.ts` and the A15 sweep's named allowance.

**Sign-in lockout (owner 9, 2026-12-14, Carson).**
- **`signin.locks`:** seeing the sign-in locks (too many wrong passwords) and clearing them (`GET /api/account/sign-in-locks`, `POST /api/account/sign-in-locks/clear`). The Owner or an Admin only; it sits in no access-table area and no extra, so no stored change, added permission or grant opens it (like `studio.import`). The clear writes one audit row naming the person. The server's `clear-sign-in-locks` command does the same for an Owner who is locked out.
- **`sample.manage`:** adding and removing the plainly labelled SAMPLE Missoula job (`GET`, `POST` and `DELETE /api/sample-job`; the server's `sample-add` and `sample-remove` commands). The Owner or an Admin only; it sits in no access-table area and no extra, so no stored change, added permission or grant opens it (like `signin.locks`). Add makes the job through the app's own API as that person, so every other action keeps its own check.

**Roof Layer Studio intake (draft 1, 2026-12-10, Carson).**
- **`studio.import`:** previewing and saving a studio project file on a job. The Owner or an Admin only; it sits in no access-table area and no extra, so no stored change, added permission or grant opens it (like `index.manage`).
- **Confirming a line** into a measurement is `measurement.write` (Measure's Full), as for any measurement.
- **The studio's own price totals** are an internal reference, read only with `cost.read`: the Owner or an Admin, and Sales or the Project manager with "Sees internal costs". The General contractor and Crew never see them. The database says the same (migration 140's `can_read_studio_estimate`, behind the view `studio_import_estimate_visible`; the base table is not readable by the app role).

**Tests.** `tests/unit/authorize.test.ts`, `tests/unit/access.test.ts` (the matrix over every area that exists, the lists of pending and not-built cells, the locks against every stored row), `tests/integration/a14-roles.test.ts` (the seats, the Owner and Admin rules, approval and hand-over in the route and the database, the General contractor's writes, the permission store and the lock proof), and the extended t4, t5, t11, t14 and t15 files.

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
- **Owner-only mode** (Carson, 2026-12-14: "a private app for just me as the owner"). Set by `ROOFTEC_OWNER_ONLY`, which is on unless it is `off` ([constants.md](constants.md), dated note).
  - **Sign-in.** Only the company's Owner creates a session. Any other member with the right password sees "Access ended" (sign-in answers 403 `OWNER_ONLY`). An existing session of another member is answered 401 `owner_only` at its next request.
  - **Refused.** Adding people (`POST /api/members`), adding companies (`POST /api/companies`), and switching to a company where the person is not the Owner.
  - **Still works.** View as stays the Owner's preview.
  - **Turning it off.** Every rule above returns as written when the mode is off. Carson, 2026-12-14: build with the recommended option; he may change it later.
- **Recovery** (open item 1, in part). `node server/cli.js reset-password --email …`, run on the server, prints a one-time set-password token valid 24 hours. A new token cancels the earlier ones, and using it ends every session of that account. No email provider is needed. Carson, 2026-12-14: build with the recommended option; he may change it later.
- **Stronger Owner sign-in** (open item 1 and G11, in part; Carson, 2026-12-14: build with the recommended option; he may change it later).
  - **What it is.** An opt-in second step with Better Auth's built-in `twoFactor` plugin: an authenticator app's code (TOTP) or one of ten one-time backup codes. It is free, with no SMS or email.
  - **Turning it on.** The Owner or an Admin turns it on at `/account/two-factor`, linked from Settings. It is on only after a first code is verified.
  - **Signing in.** With it on, the password alone makes no session; `/sign-in/code` asks for the code. "Trust this device for 30 days" is off unless ticked.
  - **A lost phone.** `node server/cli.js two-factor-off --email …` on the server turns it off.
  - **Still open for Carson.** Whether to require it for the Owner, and which actions count as sensitive (open item 2).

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
