# Data model

Approved by Carson DeYoung on 2026-11-06 (drafted in session 1).

- **Sources:** plan §17 (data model, G12, G13), the §7–§13 rows named below, CG2, CG3 and CG18.
- **Exit lines served:** A.2, B1.2, B1.3, B2.2, B2.3, C.1, C.4.
- **Related specs:** rules every table obeys are in [invariants.md](invariants.md); who may read or change what is in [permissions.md](permissions.md).

This file is entity-level. Column names, types and value lists the plan does not give are settled in migration 001 (T4) and later migrations. Any of those that touches a product rule needs Carson's approval.

## Rules for every table

- **Tenancy.** Every company-owned table carries `company_id` from the first migration (G12). Foreign keys include `company_id`, and internal IDs are opaque (invariant 8).
- **Shape.** Property → Structures → RoofSections; Property → many Projects (G13). One shared Property record serves Map, Leads, Projects and Organizer (G1).
- **Labels.** Every value carries a label (draft, inferred, measured or illustrative), a source and a time (§17).
- **Raw IDs.** Raw source IDs are strings that keep leading zeros, stored with a namespace (G13).
- **Money and time.**
  - Money is integer cents and percentages are `numeric(7,4)` (S27).
  - Timestamps are stored in UTC and shown in the company time zone (S31; [constants.md](constants.md) CLK-1, CLK-2).
- **Deletion and retention.**
  - Soft delete with restore. Permanent delete is admin-only, is logged, and is blocked once a record has been approved or used (S6).
  - Each record carries `retain_until` (S48).
- **Change control.**
  - Editable records carry the revision a mutation must quote (invariant 7).
  - Accepted and executed records are immutable (invariant 2).
  - Payments, audit and inbound events are append-only (invariant 5).
  - A person's own name change and password change (Settings, Your profile) each write one audit row, `table_name` `auth_user`, `record_id` the user's id: before and after `{name}` for a name, and `{"password":"changed","otherSessionsEnded":…}` for a password, never any password material (written by `server/auth.ts` through the request pool; the auth login cannot reach `audit_event`).
- **Missing values.** A missing value is null and reads as unknown, never 0 (invariant 6).

## Entities by area

### Tenant and people
- **Company.** Holds company defaults (S12): time zone, venue county, labor-warranty years, review links and one insurance certificate with its expiry. It also holds the contractor identity block printed on customer documents (S49): business form, legal name, signer's name and signer's title, address, City license number and excise license number. The party line and the signature block of every customer document are read from them, and a document already made keeps what it printed (Carson, 2026-11-18).
- **User, Session, Device.**
- **Language and words (Carson, 2026-11-17).** A membership holds the person's language, English or Español, English by default. `WordChange` holds the company's changed words (key, language, text, note, who, when) and is append-only. A job holds its sales language. Paperwork wording is a stored version with a fingerprint for each language.
- **Membership:**
  - a role, one of five (A14, migrations 036 to 038): `owner_admin` (the Owner or an Admin; `is_owner` marks the Owner, one per company, and nobody changes the Owner's role or removes the Owner), `project_manager`, `estimator` (Sales), `general_contractor` and `crew`; naming a new role is not built;
  - the three named grants: "May sign readiness" (Sales, the General contractor), "Sees internal costs" (Sales, the Project manager) and "May confirm roof history" (Sales, the Project manager, the General contractor); the database refuses a grant on any other role;
  - the person's language, `en` or `es`, `en` by default (A13, migration 035; the setter and the Spanish screens are A39a);
  - the person's team, `team_id`, null for the company's oldest team (A13).
- **RolePermission and MemberPermission (A14, migration 038).** The permission store: what the Owner or an Admin stored for a whole role on one area (`none`, `read` or `full`), and what was added for one person on one area (`read`, `full`, or `removed`). Both are append-only with the newest row (`seq`) the current value; each change is in the audit trail and the record export. The database refuses a row a fixed lock forbids (`permission_cell_ok()`), and the server ignores one that reached the table anyway ([permissions.md](permissions.md)).
- **RevenueVisibility (A16a, migration 045).** Show revenue totals, one switch per role (`owner_admin`, `project_manager`, `estimator`, `general_contractor`; Crew have none and never see a company total). Append-only with the newest row (`seq`) the current value; a role with no row is off, so a new company starts with every switch off, the Owner's included. The Owner and an Admin share the one row. Only an active Owner/Admin writes it (the database refuses anyone else); each change is in the audit trail and the record export. Every route that answers a company total reads it first (`server/visibility.ts`, `totals()`).
- **Team (A13, migration 035).** A company's teams: a name of 1 to 60 characters, trimmed, unique per company in any letter case, with a revision. Every company starts with "Team 1". An Owner/Admin adds and renames; a team is never deleted. Row-level security, audit and the export cover it.
- **Company display name (A13).** 1 to 60 characters; renamed by an Owner/Admin with the revision quoted. A person's companies are the companies of their own live memberships (`my_companies()`); `add_company(name)` makes another company with the caller as its Owner/Admin. The legal values stay with A18b.
- **Rules:**
  - membership is invite-only;
  - Owner/Admin gets stronger verification;
  - crew sessions are long;
  - a revocation takes effect at the next connection (G11).

### Property
- **Property.** A pin-only property is allowed. Stores `location_source` (A9, A23).
- **Structure.** A detached garage is another Structure (S30).
- **RoofSection:**
  - S30 meaning: contiguous planes on one Structure that share pitch, stories, layers and system;
  - `excluded_from_scope` with a reason;
  - an eave-overhang field (W4);
  - the draft value shown beside the measured value (N18-17).
- **Pitch (S28):**
  - stored as rise per 12, `numeric(5,2)`, nullable, with `pitch_low`, `pitch_high` and `pitch_source`;
  - the slope factor is computed, never stored, and a fractional pitch is never rounded up;
  - a measured range that crosses the first threshold prices as unknown (CG2);
  - an imported whole-number pitch is stored as a range (C4, post-pilot).
- **SourceRecord.** Covers parcel, address, permit, footprint, lidar draft and hail event, each with a namespace and raw key (G13).
- **RoofHistoryEntry.** Contractor-entered. A conflict keeps both sources and the reviewer's selection; a missing permit never means no work (Dec. 9).

### People and consent
- **Contact.**
- **ContactPoint.** A phone or email with per-channel consent (G9).
- **ProjectContact.** Owner, signer or payer; primary, co-signer or billing address (A9).
- **Rules:**
  - customer data is limited to G9's list: name, phone, email, service address, photos and project notes;
  - no enrichment;
  - signer authority is recorded with `owner_check_source` and a date (C12).

### Project
- **Project fields:**
  - eight independent stage statuses;
  - an accountable person, next action and due date (A18);
  - a lead source, required at create (N18-2, LP1);
  - an idempotency key (Dec. 19, S43).
- **Stage 1:**
  - sub-status action classes: active, unverified, verified, dead/insurance-denied, with a restore and a reason (A18/S13);
  - call activity with its outcome;
  - retirement reason and archive (S44).
- **Completion:** three flags, physical, paperwork and paid (N18-12); `work_commenced_at` and `last_work_at` per party (C11).
- **Appointments and outcomes.** Appointment states (proposed, confirmed, cancelled) and encounter outcomes (opt-out, lost, duplicate) are kept as distinct records (CG1).
- **Rules:**
  - New lead and + Project are one create-or-open path;
  - moving a stage never creates another Project or any evidence (CG1, invariant 10);
  - one open Project per Property per work type (constants DUP-1);
  - duplicates warn and never block (DUP-2);
  - merge and unmerge keep raw source IDs and tenant boundaries (A9/S42).

### Pricing
- **EstimateOption** (CG3): an alternative scope or product.
- **EstimateVersion:** a revision of one option. Holds the constants version, recipe version, `valid_until`, approval record, document hash and `pricing_mode`: direct-rate, cost-derived or a typed final price ([constants.md](constants.md) PRC-11).
- **LineItem.**
- **Quantity:**
  - net, waste, package and billable kept separate (A2);
  - provenance on every quantity (CG2): section, method or source, units, date and version, uncertainty and any manual override;
  - plan area kept apart from roof surface.
- **PriceSnapshot:** SKU, store, source, time and a stale flag. The last fetch attempt is a separate field from the last successful price (CG7).
- **Rules:**
  - the accepted option drives orders, work orders and invoices;
  - accepting a second option after one was accepted is refused (CG3);
  - accepted versions are immutable;
  - the pilot UI shows one option (N18-4).

### Documents
- **Document:** quote, contract, notice, change order, invoice, receipt, credit memo, lien waiver, completion certificate, warranty.
- **QuoteSignedCopy** (A31b, migration 059, `quote_signed_copy`): append-only; the signed copy of a sent quote version: bytes, media type, `method`, the SHA-256 of the file and of the version's stored document, who filed it and when. Filed by the Owner or an Admin, or by the member who handed the version over, while the version is approved or issued. A quote version also carries `withdrawn`: a draft returned by its own preparer (the `returned` state with the flag; never a change-order version).
- **DeliveryRecord:** recipient, channel, sent-at and file hash (S4). Each recipient's outcome is one of: queued, handed to Carson's phone or mailbox, sent, failed (CG5).
- **SignatureEvidence:** bound to one document, version and signer, and carries its evidence mode (CG4, invariant 10).
- **DeadlineClock:** type, trigger, start, due, status and rules-pack version (S31, N18-5).
- **Hold** (S32).
- **CancellationRequest** (`cancellation_request`, owner6, migration 230, 2026-12-15): append-only; a customer's written notice sent after every cancellation window that can be shown to have ended (Carson's answer of 2026-12-15; pending counsel): sent and received times, method, postmark, note and file, the Owner's statement about an insurer's denial, and why it is late. The agreement stays executed; at most one request without a decision per agreement.
- **CancellationDecision** (`cancellation_decision`, owner6, migration 230): append-only; the Owner/Admin's answer to a request: `release` (the agreement is cancelled in the same transaction through the cancellation's own writes; `costs_kept_cents` is a record only, null = not stated, never 0) or `hold` (stays executed; may be released later; once only). The job's History shows it as a money row.
- **WarningAck** (`warning_ack`, legal1, migration 341): append-only; one press of Acknowledge on a warning (Carson, 2026-12-16), by a member of the company: `warning_key`, the subject (`subject_table`, `subject_id`, and `project_id` when it belongs to a job), `fingerprint` (sha256 of key, subject and facts; changed facts ask again), the sentence and the facts as shown, who and when (set by the database). The job's History shows it. See [acknowledge.md](acknowledge.md).
- **Gates 3 (migrations 360, 361, 2026-12-16).** Carson, 2026-12-16: "Nothing for the owner should be blocked". `warning_acknowledged()` lets a trigger that repeats a converted rule pass once the warning is acknowledged ([acknowledge.md](acknowledge.md)); an arrived visit may be moved or cancelled, and a cancelled visit marked arrived, after Acknowledge. A cleared contact point is stored blank (`value` and `normalized` are not null) and is never matched, offered or read as a phone or email.
- **Gates 3 (migrations 362 to 369, 2026-12-16).** Carson, 2026-12-16: "Nothing for the owner should be blocked". Each converted trigger lets its write through when `warning_acknowledged(subject, key)` is true; it reads the subject and key only, and the route always asks first, per fingerprint.
  - 362 drops the check that kept the lead source Other active.
  - 363 adds `area_move_records` (Owner or Admin, same company): deleting an area moves its records to the default area.
  - 364 changes `canvass_event_guard` (Do not knock with no reason) and `territory_guard` (a retired territory edited).
  - 365 changes `hidden_condition_photo_check`.
  - 366 and 367 change the material event, line, order, setting and supplier guards. Counts past the order are stored and read clamped. `returned_has_document` and `not_store_3192` are dropped, and `material_order_one_per_change` becomes a plain index, enforced under the agreement lock.
  - 368 changes the work-day, schedule, site-review and work-order guards. `work_day_proposal_one_open` becomes a plain index.
  - 369 changes the readiness sign-off, completion and callback guards. `readiness_signoff.work_order_version_id` and `schedule_entry_id` allow null.
- **Document lifecycle (§9, A6/P2):** draft → approved → sent → partially signed → executed (`executed_at`, countersign) → void or superseded. Consent events are recorded, and every signer gets the executed copy.
- **Named fields:** `executed_at`, countersigner, consent time, `refund_due_by`, `oral_notice_at` with its actor, and the customer's acknowledgment of the notice (S24/P1).

### Insurance (only on insurance-funded jobs, S26)
- **Claim** (A17):
  - insurer, claim number, deductible and `ins_direct_pay`;
  - RCV, ACV and depreciation;
  - payer types: insurer, homeowner, mortgagee.
  - date of loss, the adjuster's name and phone, and the insurer's papers as job files of the kind Insurance (Carson, 2026-11-17).
- **Supplement:** requested and approved kept apart, stored as the carrier's totals with the carrier document attached (§12).
- **Rules:**
  - funds held by a mortgage holder are their own payer state and never count as collected (CG11);
  - carrier approval never amends the customer contract (A17);
  - the deductible rule is S25.

### Money
- **Records:**
  - **ExpectedPayment:** an installment and its due-upon milestone.
  - **PaymentEvent:** append-only; provider or manual; evidence level; tender type. Refunds and reversals are new rows (A7).
  - **Invoice:** a running balance of contract total, paid to date and due now (P4).
  - **CreditMemo:** corrections are made by adjustment invoice or credit memo (P18).
  - **Warns with Acknowledge for the Owner (Carson, 2026-12-16: "Nothing for the owner should be blocked"):** a schedule on a cancelled agreement, a deposit past the MNY-7 cap, a new schedule that replaces an invoiced one (issued invoices stay as issued), a payment, invoice or credit memo on an agreement that is not executed, a second invoice for an installment, credits past the amount due (not past what was invoiced: the ledger cannot show that), a document with its contractor, customer or property fields not set (it prints "not set"), approving a commission line with an unknown amount (it stays unknown), paying out an unapproved line, and rates that start on or before today. Each is a warning the person acknowledges, recorded in the job's History ([acknowledge.md](acknowledge.md)). Still stops, saying what to add: no schedule, nothing due, an unknown contract total, an unknown amount to pay out, and a text that would print an internal word.
- **Money states, kept apart (CG12):** contract value, installment, invoice, receivable (invoiced and due), payment request, pending, settled, refunded, reversed and payout. Remaining contract value is not a receivable until it is invoiced.
- **Cost views (CG14):** estimated, committed, invoiced and paid are states of one line, never added together. An unknown cost keeps profit incomplete.
- **Payment data (Dec. 16):** provider tokens, references and statuses only; never raw card or bank data.
- **Payment service (Carson, 2026-11-17).** Square, behind one interface, with Stripe as the fallback. Its status messages arrive as `InboundEvent` rows. A pending payment never counts as paid. Fees, returns, disputes and payouts are rows of their own. Checks and cash stay manual events. Only Owner/Admin sends a pay link, takes a card or records a payment.
- **Commission (Carson, 2026-11-17 and 2026-11-18).** `CommissionLine` is append-only: job, seller, the payment it follows, kind (payment, reversal or closeout adjustment), lead type and rate, the profit used and whether it came from the estimate or from actual costs, the amount or unknown, and the state (earned, approved, paid out). A line is made only when a payment settles. The job holds its lead type, company lead or found by its seller, with its change history. Commission is paid out of profit: it is not a cost and joins no cost total. The values are COM-1 to COM-7 in [constants.md](constants.md).

### Materials
- **Records:**
  - Supplier, MaterialOrder and OrderLine;
  - Receipt (photo);
  - Return, as a negative cost (P8);
  - MaterialEvent (CG6): commitment, supplier acknowledgment, partial delivery, substitution (accepted or refused), return, supplier invoice and credit, payment.
  - A `purchase` MaterialEvent (A35, migration 120) also holds the price paid per unit (`paid_unit_cents`, above zero) or the reason it is unknown (`paid_price_unknown_reason`), and an optional supplier reference (`purchase_ref`); neither price field set reads "not entered" (unknown, never zero). No other kind holds them. The line's `unit_cents` stays the pricebook price and is never changed; only `purchase.read` sees the price paid.
  - MaterialReceipt (A35b, migration 123): append-only; a store receipt's `subtotal_cents` (above zero), `tax_cents` (zero or more), `total_cents` (above zero, equal to subtotal plus tax) and an optional `rebate_cents` (an expected figure, never counted), a day, an optional `job_document_id`, and the `cost_entry_id` it wrote. All three amounts are always known. The route writes a `committed` cost entry (kind `material`, the order named, line `materials` unless it replaces an entry) for the total in the same transaction and leaves it the order's only effective committed cost: the newest effective committed entry of the order, on any line, is corrected by it (`corrects_id`, that entry's own line), and each other one by a known $0 no-charge entry, so the latest receipt counts. Supplier invoices, credits and payments write no cost entry. Owner/Admin and the General contractor write it; the order hold refuses it; only `purchase.read` sees it.
  - MaterialOrderSetting (A35, migration 121): append-only; one row names a supplier, a fulfilment (`pickup` or `delivery`) or both for an order, and the newest row that sets a field wins for it (`material_order_effective`). The order row is never changed. The fulfilment is chosen only on an order made `undecided`. Both choices may change until the order is complete (migration 122: every line's quantity known, nothing left to arrive or reorder, a return never reopens it, no lines is not complete; `material_order_complete`). Migration 121 shipped earlier locks (first delivery, first purchase or invoice) that 122 replaced. The order hold does not stop a choice; a cancelled agreement does. Owner/Admin and the General contractor write it. The fulfilment may be set back to `undecided` while the order is not complete; nothing clears a supplier.
  - AgreementDocument wording record (A33b1, migration 113): `agreement_document.wording_record` is a JSON list of {kind, docId, language, version, fingerprint}, the wording versions a stored agreement paper was printed with. Written at insert; the row is append-only, so it never changes. Null on rows stored before 113 (not backfilled) and on papers still printed by the line renderer (the contract and the execution record, until A33b2). The notice printed from the templates has the schema `rooftec.cancellation-notice/2` and always has a record.
  - Agreement storm and insurance answers (A33c1, migration 115): `agreement.storm_answer` and `agreement.insurance_answer`, each `'yes'`, `'no'` or null (null is unknown, never "no"), entered with the Prepare the agreement sheet and written at insert. `agreement_guard` and the column grants keep them unchanged after insert; a different answer is a void and a new prepare. The storm notice is required unless both are `'no'` (1.4e). Rows stored before 115 read unknown.
  - PaymentDocument wording record (A34b, migration 171): `payment_document.wording_record` is a one-item JSON list of {kind, docId, language ('en' or 'es'), version, fingerprint}, and `payment_document.printed_text` is the words the customer sees. Both are written at insert, or both stay null (rows stored before 171 and rows written straight in SQL; no backfill). `printed_text` meets 018's "simulated" and constant-ID rules (the quoted cost/key rule stays on `document_json` only: printed text is raw free text). The row is append-only, so neither changes. The audit row leaves out `printed_text`, as it leaves out `pdf` and `document_json`. The export carries both.
- **Rules:**
  - a draft order is created from the accepted version at execution, and purchase stays blocked by the hold (A15, S32);
  - fulfilled units are never reordered;
  - a partial or wrong-color delivery keeps readiness false (CG6);
  - rebates are tracked separately and never lower a quoted cost (Dec. 13).

### Field
- **Crew** (A16/S18/P11), separate from login (a record may link to a Crew login, or since A36a, migration 104, to a General contractor's, so he decides his own work order): contacts, trades, pay-to, payment terms, rate override, `paid_at` and reference, insurance-certificate expiry, a W-9 kept as a document (never TIN text) and a 1099 flag.
- **WorkOrder** (C1): versioned. Each version records `accepted_by` and `accepted_at`, or a rejection reason, and a new version asks again.
- **ScheduleEntry** (A14/P16): tentative or confirmed, with a reschedule reason: weather, crew, materials or customer.
- **WorkDayProposal** (`work_day_proposal`, A36a, migration 105): a work day the General contractor proposes on a job he may write (the count rule), with an optional note; open, withdrawn, accepted or returned (with a reason). One open proposal per job. Accepting writes the work day (C11) through the existing work-day path, and the proposal then links that one work day. One end per row (withdrawn, accepted or returned), never deleted; each end keeps the key of its request (a company-wide key, so a retry replays and another proposal's key is refused). No amount.
- **ChangeRequest** (`change_request`, A36b, migration 107): a request to change a job, written by the Owner/Admin or the General contractor on a job he may write, after the root's agreement is executed. No money column; quantity and cost are nullable, and unknown is never zero. Its state comes from its events.
- **ChangeRequestEvent** (`change_request_event`, A36b, migration 107): append-only. The first event (submitted) is written in the request's own transaction. Later events are priced (naming a version with a `change_order` row, at most one), returned (Owner/Admin, with a reason) or withdrawn (the author or Owner/Admin). Nothing follows priced, withdrawn or returned. The request row keeps the idempotency key and `request_sha256`, so a retried submit replays and a reused key is refused; a repeated end by the same person replays and any other end is refused. Each event keeps `project_id`, so the job-scope guard applies to it. No amount.
- **ReadinessChecklist:** actor, time and version. A change clears only the facts it affects (CG8).
- **Permit** (S2/P12):
  - fields: `permit_required` (yes, no or unknown; a "no" keeps its reason and who recorded it), authority, number, fee and card fee (job costs, never a quote line), applied, issued, finaled and expiry dates, an inspections list, the posted-card photo and the permit's files;
  - source: each value is typed by a person, or reads "From the City" with the date and who confirmed it;
  - gates (Carson, 2026-11-18): readiness needs the permit pulled or further, and closing needs it completed. "No permit needed" with a reason, recorded by Owner/Admin, is the only way past;
  - states: drafted, applied, pulled, posted, inspection scheduled, completed.
- **InspectionChecklist** (S5/P14): the fixed Duration checklist with per-line photos, plus pre-existing damage and access-limitation findings.
- **Photo:** blob reference, stage, section, capture metadata, hash, sync state and `durable_at`. An original is never overwritten ([photo-contract.md](photo-contract.md)).
- **Job file (Carson, 2026-11-17).** A file added to a job with a kind (Permit, Insurance, Supplier or Other): blob reference, hash, file name, an optional note, who added it and when. It is stored like a photo original and never overwritten; a newer file is a new row. Who opens one depends on its kind ([permissions.md](permissions.md)). No number is read from a file, and no file prints on a customer document. The kind "Outside measurement report" is not offered until the providers' terms are checked.
  - **Stored as** `job_document` rows (A28, migrations 101 and 102). The four kinds are `permit`, `insurance_paper` (Insurance), `supplier_file` (Supplier) and `other`; the older operational kinds (`receipt`, `return_photo`, `delivery_photo`, `shift_code_photo`, `inspection_document`, `warranty_registration`, `field_form`) share the table and keep the rule they had before A28 (photo.read), not the four-kind rule above. `file_name` is the plain name the uploader typed (1 to 200 characters, no path or control character), null for a row with none; it is set when the row is made and never changed. Crew file only the four field kinds, and only on an assigned job.
- **Model file (A28, migration 100, `job_model_file`).** One picture (PNG, JPEG or WebP, read from the bytes, at most PHO-3's largest single photo, 50 MB) the Owner or an Admin attaches to a job: blob reference under the company's content-addressed key, SHA-256, size, file name, media type, who attached it and when, and who ended it and when. One live row per job; a replacement ends the earlier row in the same transaction and never deletes it (no delete, no update but the ending). It is shown as an illustration only: no area, quantity or price is read from it. The export carries every row and its bytes.

### Closeout
- **PunchItem, CompletionCertificate.**
- **WarrantyRecord:** labor-warranty years, the manufacturer registration number (N18-13) and the evidence pack (A21).
- **Callback:** a linked service Project whose cost posts to the original job's margin (A21).
- **ReviewRequest** (`review_request`, A37, migration 103): one row per job: the draft text a person sends from their own phone (the app sends nothing), the one phone number chosen for it (its text consent is the check), the member it was handed to (the follow-up person), who handed it and when, and its result (`left_a_review`, `said_not_now`, `no_answer`, or `other` with typed words), set once with who and when. Never deleted; it references only company, project, contact point and membership. Not a Delivery: a delivery belongs to a document version.
- **Close follow-up (A37):** closing a job writes one A21 task for the seller, else the accountable person, else the Owner, due 30 days after the close day (`CLOSEOUT_FOLLOW_UP_DAYS`, the design's own number; no constants.md line).

### System
- **Records:**
  - **AuditEvent:** append-only. Its actions are `insert`, `update`, `delete`, `role_change`, `export` (migration 003) and `import` (migration 375, sample 7). An `import` row is written once per project bundle load (`table_name` `bundle`, `record_id` the bundle's export id, the counts in `after`). The bundle's own audit rows keep their times, actors and contents, but take new numbers in their original order.
  - **InboundEvent:** keyed by company, provider and event ID, plus a payload hash (invariant 9).
  - **Outbox:** idempotent sends, committed in the same transaction as the business change (invariant 9).
  - **WorkflowState.**
  - **ExportBundle:** with its manifest ([backup-restore.md](backup-restore.md)).
  - **BackupRecord, RestoreDrill.**
    - `backup_run` also keeps `disk_total_bytes` (migration 081, A50a): the size of the backups folder's disk when the run finished, beside `free_disk_bytes`. Null on older runs and when `df` cannot say; never 0 for unknown.
    - `restore_check` (migration 081, A50a): one row for each restore drill, pass or fail (`id`, `checked_at`, `backup_file`, `result` in passed or failed, `detail`, a short fixed phrase with no ids, counts or names). Installation-wide like `backup_run`: no `company_id` and no row-level security, written only by the drill. The Owner and Admins read `id`, `checked_at`, `result` and `detail` through `backup.read`; the file name stays unreadable to the app.
  - **CapabilityLedger:** per feature, its mode and cost (A12).
  - **TaskRecord** (G7).
  - An operational error queue (CG16).
- **Rules:** verified events resume workflows. Free text never expands permissions (§17, A22).

### Sources (CG18)
- **Records:**
  - **SourceDefinition:** owner, product, version, URLs, review date, rights per use, attribution, schema, units and CRS, coverage, freshness, enabled.
  - **SourceAsset:** raw ID and hash; storage location; capture, issue, valid, expiry and retrieval times; extent; permission evidence.
  - **DerivedAsset:** input hashes, method and configuration version, assumptions, failures, permitted outputs.
- **Rights, each held per use** (Dec. 4, §18, CG18): display, attribution, storage, offline, tracing and measurement, AI extraction, derivatives and 3D, customer sharing, export, redistribution, retention, model training, screenshots and reports, retention after cancellation.
- **Rules:**
  - a derived value never has more rights than its inputs;
  - an unknown right disables only that use;
  - source and evidence tables carry capability modes from T4 (invariant 10).

### Storms (MX3, migration 021)
- **Shared reference tables, not company tables** (Carson, 2026-11-08; [map-storm-expansion.md](../plan/map-storm-expansion.md)): public NOAA data, the same for every company. The import command (the migration owner) writes them; request SQL may only read them (granted to `rooftec_app`).
- **StormReport** (`storm_report`): an SPC report. Fields:
  - source (`spc_daily` preliminary, `spc_database` final) and a stable source key;
  - kind (hail, wind, tornado) and UTC time;
  - magnitude (hail in inches, wind in mph, null when the source says UNK) and F-scale;
  - point, and a tornado's end point;
  - place words, county, state and NWS office.

  No comment or narrative is stored, because those can name people. SPC's database replaces the daily rows for every year it holds.
- **Storm day** (MX2): 12:00 to 12:00 UTC (6 or 7 a.m. in Sioux Falls), as SPC's report files and MRMS's daily grids run, named by the day it starts. An evening storm, its overnight reports and the grid ending the next morning are one storm day.
- **StormGrid** (`storm_grid`): one MRMS MESH 24-hour maximum ending at its valid time, cropped to the service area. Values are in millimetres, with −1 (no estimate computed) and −3 (outside radar coverage) kept as written. It also keeps the NOAA object key it came from.
- **StormSourceCheck** (`storm_source_check`): when each source was last checked, whether it answered, why not, and the dates it holds. A failed source reads "unavailable", never "no storms".
- **Rules:**
  - reported and radar-estimated values are never mixed (W11);
  - a radar value never prints on a customer document (R8);
  - unknown is never zero (invariant 6).

### Buildings (MX1, migration 022)
- **A shared reference table, not a company table** (Carson, 2026-11-08; [map-storm-expansion.md §4.1](../plan/map-storm-expansion.md#41-buildings-and-addresses)): one row per structure from FEMA / ORNL USA Structures (CC BY 4.0), the same for every company. The import command writes it; request SQL only reads it.
- **BuildingIndex** (`building_index`):
  - the source's own ids: UUID and BUILD_ID;
  - its occupancy class and uses, and a stored `residential` flag;
  - footprint size, imagery and production dates, and the validation method;
  - a point, the same point in Web Mercator for map tiles, and the footprint;
  - the release, and `gone_at` when a later import no longer finds the building. The row is kept, so links still resolve, but no longer drawn.
- **What it never holds:**
  - an address: the source's address fields are the City's data via the NAD, not cleared;
  - an owner, a contact or a population figure;
  - a roof age.
- **The footprint** is the structure's outline, not a roof outline or a measurement. One structure may hold several units, and one parcel several structures. None of this is inferred.
- **BuildingSource** (`building_source`): the release, the time it was read, the stored and refused counts, and the credit line shown with the dots.
- **Company properties** stay in `property` under row-level security. A building shows a company only its own properties: those started from it, or with a pin inside its footprint or within 15 m.
- **Property.building_id** (MX2, migration 023): the index building a property was started from. There is one property per building per company, so a lead from the same dot, a retry or two taps at once open the first property. A same-address property gains the link if it has none. The shared index row never changes.

### Canvassing (MX4, migration 024)
Company tables under row-level security. They point at the shared building index, which never changes; no owner, phone, email or occupancy column exists in any of them (plan §6; LP3).
- **CanvassEvent** (`canvass_event`): an append-only history per building of three kinds:
  - a status, one of the door results below (a foreign key to `canvass_result`), with a Do not knock reason on a Do not knock;
  - a note (1 to 1,000 characters);
  - an assignment to an active Owner/Admin or Estimator, or a cleared one.

  Each row has an actor, a time, an order (`seq`) and an idempotency key with the request's SHA-256. 2026-12-12 (A42c): `observed_at` (migration 154, nullable) is the phone's own time of a result sent later; the route keeps it only between 7 days ago and 5 minutes ahead of the server's clock and stores null otherwise (the event is still accepted), and it joins the request's SHA-256 as sent, so a byte-identical resend replays. `at` stays the arrival time and the order of record. The current status and assignment are the latest row of each kind. The database guard refuses a status after Do not knock (LP3), and a door-knock outcome when the recorder has no current peddler licence (W6). Statuses on one building are taken one at a time under a lock.
- **CanvassResult** (`canvass_result`, migration 152): the door results, a shared reference table, the same for every company, readable by requests and written only by migrations. Each row holds a key, the key of its words (`app.canvass-result-…`, English and Español in the word files) and four behaviours: counts as a knock, needs a peddler licence, locks the building, offers a lead. Rows today:

  | Key | Counts as a knock | Needs a licence | Locks the building | Offers a lead |
  |---|---|---|---|---|
  | `not_visited` | no | no | no | no |
  | `no_answer` | yes | yes | no | no |
  | `not_interested` | yes | yes | no | no |
  | `interested` | yes | yes | no | yes |
  | `inspection_booked` | yes | yes | no | yes |
  | `do_not_knock` | no | no | yes | no |
  | `come_back` | yes | yes | no | no |

  `packages/domain/src/canvass.ts` holds the same list, and a test parses the migration to keep the two equal. The guard reads "locks" and "needs a licence" from the table.
- **Do not knock reason** (`canvass_event.dnk_reason`, migration 152): `sign_posted` ("Sign posted") or `asked_not_to_return` ("Asked not to return"). A new Do not knock event needs one, in the route and in the guard; no other event carries one. Rows from before migration 152 hold none and read "reason not recorded". The CSV has a `dnk_reason` column with the same words.
- 2026-12-10 (A42a-1, rows W19 and W20): the door-result list and the reason are added; Come back is the seventh result.
- **CanvasserLicence** (`canvasser_licence`): a member's City peddler licence number and optional end date, append-only; the latest row counts, and a row with no number withdraws it. Owner/Admin records it.
- **Territory** (`territory`): a named polygon (today a map view's box), optionally assigned. Owner/Admin draws, renames, reassigns or retires one. The area never changes, a retired territory stays as it was, and an active name is unique per company.
- **Selections** are queries, not rows: residential buildings in a box, a territory, or within a distance of a storm day's reports. They never create a lead.

### City permits and parcels (LP1, LP2)
- **PermitRecord (`city_permit`).** A shared reference table, not a company table: one row per permit, namespace `sf-building-permits`, raw key `PERMITNUMBER`. It holds every field the layer publishes in typed columns, contractor_name among them, with the permit's point, the raw record, the raw date values, a description joined from the City's export, the read time, the layer's "data as of" date and a source line.
- **ParcelRecord (`city_parcel`).** A shared reference table: one row per parcel, with every field the parcel layer publishes, the owner names, the owner's mailing address and the owner-occupied status among them, and with the outline, the raw record, the read time and the "data as of" date. No phone or email column exists.
- **Storage:** rows are stored (Carson, 2026-11-17). A refresh is started by Owner/Admin and never by a timer. Company tables under row-level security hold each refresh run, each export upload and each tag change (roof, roof related, not roof, unclear; who and when).
- **Reads:** request SQL reads the two tables only through views that leave out the columns the caller's role may not see ([permissions.md](permissions.md)). The canvassing tables above still hold no owner, phone, email or occupancy column. No row of either store is ever in git or a fixture: fixtures hold synthetic permits and invented owner names. Details are in [permits-lead-source.md](permits-lead-source.md).

### Roof Layer Studio intake (draft 1, migration 140, 2026-12-10)
Four company tables under row-level security, each append-only (no update or delete) and audited. A studio project file is kept unchanged as a blob; its numbers arrive as draft lines. Draft and illustrative values never sit in `measurement` (007 `label_fits_method`; R8, invariant 3), and nothing prices from these tables. Only the Owner or an Admin writes an import (`studio.import`).
- **StudioImport** (`studio_import`): one saved file on one Project (key onto project with its property). The blob key, SHA-256 (64 hex), byte size, file name, the studio's format (`rooftec-studio-project`, or `property-model-pipeline-detail` for the pipeline's measured-model `detail.json`), version, name and saved time, up to 20 notes of 300 characters (the pipeline file's sources and caveats), the house source (`preset`, `glb` or `unknown`) and the tier ("field-confirmed" or "desk"). Unique on (company, Project, SHA-256): the same file again is the same set; a changed file is a new one. The file's address and coordinates stay in the blob only. `model_file_id` (2026-12-10): A28's model file live on the Project when the file was saved, or null; set by the server, fixed at save.
- **StudioImportLine** (`studio_import_line`): one draft number per kind (`roof_area`, `eave`, `rake`, `ridge`, `hip`, `valley`, `step_flashing`, `headwall`, `drip_edge`, `waste_pct`, `pitch`; only the first six can be confirmed, the rest are reference only), unique per import and kind. `value` is null when unknown, never 0; `studio_value` is what the file said; `uncertainty` is the model's sigma in the line's own unit (null when none), and a confirmed line carries it to `measurement.uncertainty`; `unit` follows the kind (sq ft, whole inches, percent, x/12); `label` is `draft` or `illustrative` (a sample preset house is illustrative and cannot be confirmed). `studio_zero` records that the file wrote 0 (the studio writes 0 for an unmeasured line), so a person may confirm it as 0 on purpose.
- **StudioImportConfirmation** (`studio_import_confirmation`): who confirmed a line and when, and the `measurement` row it wrote. Draft 1 wrote method `typed_report_total`, label `entered`; from 2026-12-10 (migrations 141 and 142; Carson: "Label as Measured.") a confirm writes method `studio_model_total`, label `measured`. The ordinary measurement route does not accept `studio_model_total`: a person corrects or retracts such a row with the kind's ordinary method (sloped on the roof, tape or count). A line is confirmed at most once; `as_zero` marks a deliberate zero. The database checks that the measurement carries the line's kind and value on the same Project.
- **StudioImportEstimate** (`studio_import_estimate`): the studio's retail price total per store (opaque store id, amount in cents or null, status, saved date): an internal reference only. The app role may insert but not select the table; the view `studio_import_estimate_visible` returns rows only to a member who holds `cost.read` (the Owner or an Admin; Sales or the Project manager with the internal-cost grant). The General contractor and Crew get no rows.

### Pilot records (A48a part 2, migration 170, 2026-12-12)

Three append-only tables, Owner/Admin only, company RLS, audit, no update or delete:
- `paperwork_fix`: one line per manual fix to a Rooftec-signed document of a job (quote, agreement, change order, cancellation notice, execution record, and from 2026-12-14 the completion certificate and the warranty: Carson, 2026-12-14, build with the recommended option; he may change it later): `project_id`, the document's `document_kind`, `document_id` and `document_label` at the time, `what`, `minutes` (1 to 999). A withdrawal is a row with `withdraws_id` and a `reason`; a line is withdrawn at most once and a withdrawn line leaves the log's count. A fix line keeps its job from being deleted for good.
- `pilot_baseline`: one row per entry of the five baseline measures (paperwork fixes per job, minutes from arrival to approved quote, minutes on the roof, office minutes per job, photos and documents per job), each 0 to 9,999; the latest row is current.
- `pilot_review_result`: one row per recorded exit-review result: the figure (`wipe`, `restore`, `export`, `unaided`, `teachback`), passed or not, the day checked (not after today in the company's zone), who checked it, an optional note; the latest per figure is current.

### Lead sources (owner-finish-lead-sources, migration 191, 2026-12-14; owner 10, migration 280, 2026-12-15)

Carson, 2026-12-14: build with the recommended option; he may change it later. The Owner renames, adds, retires and restores lead sources in Settings > Lists; built-ins keep their keys, a retired source stays on its old leads, and every change is in the history.
- `company_lead_source`: the company's list. Since migration 280 (owner 10, 2026-12-15) every company holds one row per built-in key (13, labels as `LEAD_SOURCES`, `created_by` null: the list the company started with), seeded at migration time and by a trigger on every new company; the Owner's renames and retirements change those rows, and every source he adds is a row of its own. Key (the enum value for a built-in, `custom_` and 12 hex digits for an added one; never changes), name (1 to 60 characters, unique per company in any case), built-in flag, retired time and person, revision. Owner/Admin write only, company RLS, audit, no delete. Other may be renamed, never retired.
- `project.lead_source` (text since migration 280) is the source's key, a foreign key to `(company_id, key)` of `company_lead_source`; its words come from the company's list, so a rename shows on old projects. `lead_source_other` names a free-text Other (required when the key is `other`); a project migrated from an added source keeps the name it had at create there.
- `project_lead_source` (191): history only. Before migration 280 it linked a project made with an added source (stored then as `other` plus the name); 280 copied each row's key into `project.lead_source` and kept the rows. The server writes no new rows. Removed with the job when it is deleted for good.
- The `lead_source` enum type stays (the 191 guard reads it to mark a built-in); no column uses it. A new built-in needs, in one migration, its enum value, a seed row for every company and a line in `seed_company_lead_sources()`; otherwise a new lead with that key fails on the foreign key. Changing a project's source after create stays held (G6).

### Service areas (A60a, migrations 180 to 182, 2026-12-14)

Carson, 2026-12-14 (moving to Missoula): a company serves one or more areas, and records are "Tagged by area". This task adds the tag and the table. Nothing reads the area yet (the later lanes in the change note do).
- **DataRegion (`data_region`).** Global, like `city_source`: the same for every company, written only by migrations, read-only to requests. `key` (for example `us-sd-sioux-falls`, `us-mt-missoula`), `name`, `bbox` (a valid polygon).
- **Area (`area`).** A company table under row-level security, audited, with a revision. `name` (unique per company, any letter case), `state` (two capitals), `country` (US), `time_zone` (an IANA name, checked against `pg_timezone_names`), `centre_lon`, `centre_lat`, `zoom`, `bbox`, `is_default`, `rule_set_key` and `data_region_key`.
  - One default area per company, where a new map opens. The default is never a guess for where a record belongs.
  - `rule_set_key` is null when the area's legal and money rules are unknown (invariant 6). There is no fall-back to South Dakota. The API does not write it or `data_region_key`.
  - An area that still has tagged rows cannot be deleted. A time zone or state change is refused (409 `area_in_use`) once a project uses the area. Delete and set-default take a lock, so they cannot race.
  - Every existing company got "Sioux Falls, SD" (rule set SD, region `us-sd-sioux-falls`) and "Missoula, MT" (rule set unknown, region `us-mt-missoula`, the default). The Missoula box and zoom are estimates; Owner/Admin can change them in Settings.
- **The tag (`area_id`).** Nullable, on the 14 tagged company tables: `property`, `project`, `photo`, `job_document`, `job_model_file`, `studio_import`, `watched_address`, `territory`, `canvass_event`, `city_refresh_run`, `city_tag_change`, `city_export_upload`, `city_permit_export` and `storm_day_notice_sent`. The key is `(company_id, area_id)`, so a row cannot point at another company's area (invariant 8). Null means unknown. Records that hang off a project read their area through `project.area_id`.
- **Storm-day notice per area (migration 200).** `storm_day_notice_sent` is unique on `(company_id, area_id, storm_day)`, `nulls not distinct`: a company is told once per area and day, counting only the watched addresses tagged with that area; a company with no areas (`area_id` null) is still told once a day.
- **Project pin.** `project.rule_set_key` (null = unknown) is copied from the project's area when the project is created. A project's area and rule set never change after that (the database refuses it), so a job keeps its rules when the default area or an area's rules change. Read a job's rules from the project, never from the default area.
- **Unknown rule set: warn with Acknowledge (legal 1, migrations 340 and 342, 2026-12-16).** Carson, 2026-12-16: "We don't need legal rules. It's just a personal use private app"; chose "Warn, don't block"; then "For legal things I want an acknowledge button but nevers stops you. Only warns with acknowledge". A job whose rule set is unknown (every Montana job today, and a job with no area in a company that has areas) is previewed, prepared, signed, executed and moved on like any other; prepare and execute answer `legal.rule_set_unknown` (docs/spec/acknowledge.md) until the Owner acknowledges it.
  - `agreement.rule_set` (`'SD'` or `'unknown'`) is frozen at prepare from the project's rule set and never changes. An agreement on a job pinned SD is never `'unknown'`. Execute refuses 409 `rule_set_changed` when the frozen value no longer matches the job (void and prepare again).
  - Execution still writes three clocks. On an `'unknown'` agreement: `sd_signing` is unknown (no due time; a fixed reason: the state window is not set), never the South Dakota 72 hours; `ftc` is the federal window from CLK-4 and CLK-5 on the CLK-1 calendar, shown as "federal rule only"; `hold` is unknown. An `'SD'` agreement's clocks are as before.
  - The storm-damage notice (SDCL 37-24-51) is never required on an `'unknown'` agreement, whatever the storm and insurance answers.
  - The order hold, every rule set: the computed release is unchanged (it waits for both windows and CLK-6). The Owner override no longer waits: each unmet condition (`legal.hold.windows_open`, `legal.hold.oral_notice_missing`, `legal.hold.acknowledgment_missing`) is a warning the Owner acknowledges, and `agreement_guard` (342) accepts the override only when a `warning_ack` row for that agreement and key exists. The clocks themselves never change.
  - Payments, change orders, work days and closeout need an executed agreement, as before; nothing sends that did not before (a Spanish paper's links, deliveries and executed copies stay refused).
- **Fill rule for a property** (a trigger, when the writer leaves `area_id` null): the smallest area box that holds the point (then name, then id); else the one area of the company whose state equals the property's state; else null. Never the default area. A property whose area is null is filled once when a location or a state is later set; a tagged property never moves. A project takes its property's area. A photo, document, model file or studio import takes its project's area. A watched address takes its property's area. A territory and a canvass event take the box that holds the territory's centre or the building.
- **Shared stores by region.** `region_key` (references `data_region`) is on `city_permit`, `city_parcel`, `city_source`, `storm_report`, `storm_grid`, `storm_source_check`, `building_index`, `building_source` and `city_refresh_run`. Their keys lead with it, for example `city_permit (region_key, object_id)` and `storm_report (region_key, source_key)`. One region can be refreshed or deleted alone. The column has no default: a writer names its region on every insert.
- **Backfill.** Every existing row is tagged "Sioux Falls, SD" and every existing store row `us-sd-sioux-falls`. New City-store records get no fill: their writers pass the area.
- **Blob keys.** A new photo, document, model or studio key is `companies/<company>/areas/<area>/photos/<aa>/<sha>` when the area is known. Existing keys are unchanged and still resolve.
- **Decisions (2026-12-14).**
  - Index by region, not partitions: a new region would need DDL the app role cannot run.
  - Shared stores carry `region_key`, not `area_id`, because they have no `company_id`. This differs from the brief's literal wording ("area_id on every store"); recorded here.
  - The backfill rewrites the column (`alter column ... type ... using`), because the repository forbids switching triggers off. No UPDATE runs, so the append-only guards never see it.
  - Not tagged: `inquiry` and `booking_request` carry addresses but become a property and project when taken up.

### Public-data sources (A60d, migration 220)

- **DataSource (`data_source`).** Global, like `data_region`: written only by migrations, read-only to requests. Primary key `(region_key, layer)` with `layer` permits or parcels. `line_prefix` (the source line printed beside the data), `credit`, `whole_layer` (true only for the Sioux Falls City layers: the database refuses it for any other region), `fields` (the named fields a refresh may read; null exactly when `whole_layer`), `mailing` (whether an owner's mailing address and a permit's contractor name are kept).
- **Store writers.** `city_store_permit_page`, `city_store_parcel_page` and `city_finish_page` take the source line from `data_source` for the run's region and layer (Sioux Falls lines are unchanged), and refuse a run whose region and layer have no source. For a named-field source a row whose `raw` holds a key outside `fields` is refused and nothing is stored; with `mailing` false the mailing columns and the contractor name are stored null.
- **Views.** `city_permit_facts`, `city_permit_private`, `city_parcel_site`, `city_parcel_owner` and `city_parcel_private` end with `region_key`. `city_parcel_keys_at(lon, lat)` returns `(region_key, object_id)` for the parcels covering a point (same roles as `city_parcel_at`, which stays). `city_regions_at(lon, lat)` returns the keys of the data regions whose box covers a point, null when none or a coordinate is missing.

### Region zones, region assignment and storm imports (A60e, migrations 250 to 255)

- **`data_region.time_zone`** (migration 250): the region's IANA zone (Sioux Falls America/Chicago, Missoula America/Denver), checked against `pg_timezone_names`. `region_time_zone(key)` gives it, America/Chicago when the region or its zone is unknown. The storm readers' "SPC database replaces the daily files" cut-over is midnight in this zone.
- **Job and area zones in the guards** (migration 251): `area_time_zone(company, area)` and `project_time_zone(company, project)` give the area's zone, else the company's. Quote and change-order validity days, delivery link expiry days and a canvass licence's last day are read in the job's or the event's area zone; the agreement's own zone of record (CLK-1) and every clock behind an agreement stay as they are.
- **`city_parcel_at(lon, lat, region)`** (migration 252): the region-scoped form; the two-argument form stays.
- **`assign_area_region(...)`** (migration 254, security definer): an area's data region on create, or on update while it has none. An existing region of the same state whose box holds the area's centre (smallest box first), else a new `us-<st>-<slug>` region with a generic name, the area's zone and the area's box cut to at most 3° by 3° around its centre. `data_region` is otherwise written only by migrations.
- **StormImportRun (`storm_import_run`)** (migration 255): company table, forced RLS, append-only apart from its own finish. Region key, who started it, day range, sources, state (running, done, failed), counts (reports stored, radar days stored, source-days unavailable), failure text. One running row per company and region.

### Sample records (sample 2, migration 310, 2026-12-15)

- `sample boolean not null default false` on `project`, `property`, `contact` and `storm_report`. Set only at insert, from the transaction-local setting `rooftec_sample.add`; the API sets it only for the Owner/Admin's request that carries `x-rooftec-sample: add` (the Add sample job action). A BEFORE UPDATE trigger refuses any change, so a real record never becomes a sample.
- A sample project takes its job number from 90001 upward (one more than the company's highest sample number), so `job_counter` and the real numbering are untouched.
- Every other sample record is a sample because it hangs off a sample root by foreign key (or by `evidence`/`notification` subject or `index_action.project_id`, which have none).
- `sample_purge()`: SECURITY DEFINER, executable by `rooftec_app` only, the one way sample records are deleted; it refuses (RT409 `sample_purge_refused`) when the set reaches or points at a real root record. `append_only()` and the immutability guards allow a DELETE only inside it.
- Send guard: a `delivery`, `signed_link` or `review_request` for a sample project is refused (RT409 `sample_no_send`), except (migration 313, Carson, 2026-12-16: "practice only") a `delivery` that is in person (`channel = 'in_person'`), manual, linkless, of purpose `agreement` or `executed_copy`, at status `queued` or `sent`: the practice signature of a sample job. A sample job's executed agreement, payments and clocks stay out of company-wide totals and lists unless asked for.

### SAMPLE prices (sample 2c, migration 312, 2026-12-16)

- `sample boolean not null default false` on `product` and `price_event`. A product is tagged at insert from `rooftec_sample.add` (310's `sample_tag()`) and fixed after (`sample_fixed()`); a price event takes its product's tag (`price_event_sample_tag()`), never the header's, and is append-only already.
- `product_one_active_per_line` and `product_sku_active` keep their names and gain `sample` in the key: one active product per line (and per SKU) within the real book and within the sample book. A real company's book and the sample book never collide. Adding a second active product on a line warns with Acknowledge for the Owner (2026-12-16, `pricebook.replace_active_product`): the old product is deactivated and the new one added in the same step; a duplicate SKU still refuses.
- `sample_prices_guard()` (RT409 `sample_price_on_real_job`): an `estimate_version` whose `constants_version` starts `sample-` is refused on a project that is not a sample, and an `estimate_version_price_event` that pins a sample price row is refused on a version of a project that is not a sample.
- The sample settings (server/sample-prices.ts, version `sample-2026-12-16`) live in code, not in a table: no custom-rate or setting-value row is written for a sample job. `sample_purge()` is not redefined here; migration 311 seeds it with every table that has a `sample` column, which then includes these two.

### Sample buildings (sample 2b, migration 311, 2026-12-16)

- Migration 311 (2026-12-16, sample 2b): `building_index.sample` (tagged at insert, fixed after; `source` allows `sample`). A property on a sample building, and a project on a sample property, are sample by inheritance. `sample_purge()` seeds every public table with a `sample` boolean column, read from the catalog, company-scoped where the table has `company_id`, otherwise installation-wide. The buildings importer never updates or gone-marks a sample row.
- Migration 314 (2026-12-16, sample 2f): `sample_purge()` builds its per-table deleted-row counts from one-table objects, so a sample that reaches more than 50 tables (a closed-out job) purges. Before, a single `jsonb_build_object` call passed more than 100 arguments. Its refusals, rights and result are as before.

## Open items

| # | Item | Settled in | Owner |
|---|---|---|---|
| 1 | Names of the eight Project stages (revision 19 does not list them) | T7 | Carson |
| 2 | The lead-source list beyond LP1's two values and "other" | T7 | Carson |
| 3 | §9 and register row A6 give different state lists. §9 lists draft, approved, sent, partially signed, executed, void or superseded; A6 lists draft, approved, issued, accepted, declined, expired, voided. Decide which list belongs to versions and which to documents | T12, T13 | Carson, counsel |
| 4 | Entity names for appointments, encounter outcomes and the error queue | T7, T17 | Implementer, Carson |
| 5 | Work types for "one open Project per Property per work type" | T7 | Carson |
| 6 | Column types beyond those S27 and S28 fix | Migration 001 (T4) | Implementer |
