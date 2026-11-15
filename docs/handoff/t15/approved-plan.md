# T15: readiness, change orders and closeout (P05) — approved build plan

Approved by the session head on 2026-11-08 under Carson DeYoung's standing instruction to work through plan revision 19 to the finish (2026-11-06; "Keep working til the plan is done", 2026-11-08) and his tiered arrangement (2026-11-07). Base commit: main `7bf00af` (PR 29 merged; see the note below on the moved base). Branch: `claude/admiring-volta-gtlk1p`, restarted from that commit.

The plan below is the judge's synthesis of three independent designs (risk-first won; the change-order pricing path and the per-agreement invoice rule were taken from the lean and complete designs). The session head decided the judge's seven questions as follows. Each decision that touches a product rule is **proposed**: it is built fail-closed, shown with its constant ID where one applies, and listed for Carson in docs/tasks/T15.md as an open item.

## Decisions on the judge's questions

1. **Change-order money rule.** The final installment absorbs the change: schedule n+1 is written inside the acceptance transaction, with deposit and progress unchanged and final = old final + change. Acceptance is refused once the final installment is invoiced, when any credit memo exists on the agreement, when the new final is not positive, or when it is below what is already paid on the final. This reproduces FX10-m1 to the cent and fails closed. Recorded as proposed decision D2 for Carson and the CPA.
2. **Pricing a change order.** The existing prepare path builds it: re-frozen for a scope change (FX07) or final-entered for a typed total (FX10). No verbatim snapshot copy.
3. **Who prepares.** Owner/Admin for a final-entered change (already enforced in migration 009); an Estimator may prepare a re-frozen one. Approval and acceptance stay Owner/Admin only, as permissions.md states.
4. **Inspection checklist (S5/P14).** Out of T15. The hub tile stays Planned with its honest page. It becomes its own small task right after T15 (before T16 and T17), recorded in CURRENT_STATE.md's Next list and in T15's open items, since no plan task owns it. Carson may reassign it.
5. **Hub Balance.** A state word only (Paid, Outstanding, Unknown with MNY-7), keeping the hub's no-dollar rule from the Cream review. Amounts show on Closeout, Payments and the summary panel for Owner/Admin.
6. **PR size.** One pull request in five green stages, as the plan names one task. If the review finds stage 2 past its capacity, closeout and callback split into a follow-up PR; the session head decides and records it, and Carson may object.
7. **CLK-10 unset.** Every production change-order acceptance stays blocked while CLK-10 is unset (an accepted version needs `valid_until`). Built fail-closed, the block shown on screen with the constant ID, and first in the stop report. Tests use a synthetic CLK-10 only.

## Base moved after the design run: read this first

- **Base commit is now main `7bf00af`** (not `3f694bf`). After the design run started, another session merged PR 25 (MX0, the map and storm expansion plan addendum), PR 26 (MX3 data: NOAA storm reports and radar hail estimates, migration `021_storm_data.sql`), PR 27 (MX1: the shared building index, migration `022_building_index.sql`), PR 28 (MX2: building dots, the building drawer, storms on the map and Full screen) and PR 30 (MX4: canvassing on the shared building index); and the double-check records PR 29 merged. More MX pull requests may merge during the build on branch `claude/stoic-hawking-1533gk`: merge main into this branch before the records stage and resolve CHANGELOG.md and CURRENT_STATE.md by keeping both sides.
- **Migration numbers are relative.** The plan's 021 to 027 were written when 020 was the latest. At launch the latest migration is **024** and the next free number is **025**: read the plan's 021 as 025, 022 as 026, 023 as 027, 024 as 028, 025 as 029, 026 as 030, 027 as 031. Check `ls db/migrations` at the start of every stage and never reuse or edit an existing number. Migrations 001 to 024 are never edited.
- **Files changed on main after the plan was written** (PRs 26, 27, 28, 30 and 29; re-read each at stage start, since the plan's line numbers for them may be off, and the table-guard thresholds must be re-measured after stage 2): `app/components/BuildingPanel.tsx`, `app/components/CanvassPanel.tsx`, `app/components/CanvassSection.tsx`, `app/components/MapView.tsx`, `app/components/NewLeadForm.tsx`, `app/components/StormPanel.tsx`, `app/map/layers.ts`, `app/routes/map.tsx`, `app/styles/map.css`, `db/migrations/023_property_building.sql`, `db/migrations/024_canvass.sql`, `docs/spec/constants.md`, `docs/spec/data-model.md`, `docs/spec/permissions.md`, `server/api.ts`, `server/authorize.ts`, `server/buildings/routes.ts`, `server/canvass/routes.ts`, `server/export.ts`, `server/projects.ts`, `server/storm/routes.ts`, `tests/e2e/mx2-map.spec.ts`, `tests/e2e/mx4-canvass.spec.ts`, `tests/integration/mx1-buildings.test.ts`, `tests/integration/mx2-lead-from-building.test.ts`, `tests/integration/mx3-storms.test.ts`, `tests/integration/mx4-canvass.test.ts`, `tests/unit/authorize.test.ts`, `tests/unit/canvass.test.ts`, `tests/unit/map-layers.test.ts`, `tests/unit/storm.test.ts`.
- **The MX work is outside T15.** Do not touch `server/storm/`, `server/buildings/`, `server/canvass*`, `packages/domain/src/storm.ts`, `packages/domain/src/buildings.ts`, the map and canvassing screens, migrations 021 to 024 or their tests, except where a shared file (api.ts, authorize.ts, table-guard, export TABLES) needs T15's own lines added beside theirs.
- **Records stage (5) also carries the 2026-11-08 double-check corrections that are not in the records PR** (see docs/tasks/audit-2026-11-08.md once merged): nothing else.

## Binding rules carried from the task brief

- Versions are immutable; an accepted change is a new version amending the root; v1, its document hash, work order and material order never change (FX07).
- Exactly one money rule when the total changes (decision 1); invoices are never edited or re-issued (P18 open).
- Readiness facts carry actor, time and the version checked against; a sign-off row never changes; a change clears only the lines it affects (CG8, FX11); a stage move never creates evidence (invariant 10); unknown blocks sign-off; there is no measurement gate (C.7).
- Crew sees no money: no money text in the crew or link bundles, and the work order JSON refuses money keys.
- Physical completion, paperwork completion and paid are three separate facts; complete-but-unpaid is representable (C.5).
- Migrations 001–020 are never edited; T15 starts at 021. Every new table follows the tenancy template (company_id, forced RLS, guards, audit, append-only where stated, export row, table-guard counts raised).
- Unset constants stay unset and read "unknown" with their ID: MNY-7, CLK-6, CLK-9, CLK-10, CLK-11, NUM-1, PRC-10, MAT-4, MAT-7, MNY-4, PRC-5 to PRC-8, QTY-3. Labor-warranty years is a company Settings column (S12), null printing "not set". The 1099 threshold is not computed.
- Customer documents (change order, completion certificate, warranty) omit every internal figure, constant ID and the word "simulated"; the 018 regexp backstop applies to them in SQL.
- Golden fixtures are proposed, stamped constants version 0.5, awaiting Carson's dated CHANGELOG sign-off; no existing expected value moves.
- Public data: named fields only; no owner, contractor or contact field anywhere (permits table has none).
- Cream design rules: Shell, PageHead, ProjectTabs, StatePanel, tokens; 48 px targets; no horizontal scroll at 390; Crew checked at 320 too.
- No model identifiers in repository files.

---

# T15 plan: readiness, change orders, closeout (CG6 to CG8, CG10, CG13), milestone P05

Base: the risk plan, with three changes taken from lean and complete:
- The change order is built by the existing prepare path, either re-frozen or final-entered. It is not a verbatim snapshot copy.
- An `amends_id` column plus a `change_order` side row mark it.
- Invoices become unique per agreement and credits are counted per agreement.

One PR, five green stages, migrations 021 to 027.

## 0. Checked facts (read at HEAD 3f694bf; PR 24 is merged, so HEAD is not 4ac6b77)

- **One accepted version per project** is a partial unique index: `estimate_version_one_accepted on (company_id, project_id) where state='accepted'`, with the comment "T15 replaces this for change orders" (db/migrations/009_quote_versions.sql:233-234).
- **The F-A function** `project_has_accepted_version(p_company,p_project,p_except)` is one SQL function, `language sql stable`, `search_path = public, pg_temp`, granted to rooftec_app. Its comment says "a later rule changes only its body" (013_agreements.sql:228-238).
- **An accepted version must carry `valid_until`** (009:225-227, `accepted_fields`). `valid_until_needs_hold` ties it to `hold_days`. So with CLK-10 unset in production, nothing can be accepted, and that includes change orders.
- **Total and pricing mode.** `total_is_base_plus_extras` (009:215) holds. The modes are direct-rate, cost-derived and final-entered (009:32). Final-entered is Owner/Admin only (009:270).
- **Invoices are unique per schedule** (018:55): `payment_document_one_invoice on (company_id, schedule_id, installment_kind) where kind='invoice'`.
- **Credits are summed per schedule** by `schedule_credit_cents` and `installment_credit_cents` (018:61-83).
- **Payment documents follow the current schedule.** `payment_document_guard` requires `new.schedule_id` to be the current schedule and `contract_cents = s.contract_cents` (018:120-129).
- **An invoiced schedule is never superseded.** `payment_schedule_invoiced_guard` refuses with `schedule_invoiced`, message "(… T15)" (018:276-291).
- **The schedule is bound to v1.** `payment_schedule_guard` binds `new.version_id = a.version_id` and `contract_cents = that version's total_cents` (016:94-100), and takes `lock_quote_chain` then the `'pay:'||agreement` lock (016:88-89).
- **Payments ignore schedule history.** `money_collected` counts manual settled minus refund minus reversal across the agreement (017:165-171). `installment_paid_cents` reads across the agreement's whole history, so a supersede does not reset what has been paid (017:175-184).
- **FX10 golden values** (fixtures/golden/fx09-installments.json FX10-m1): contract 1120000; installments 300000/400000/420000; collected 650000; outstanding 470000; remainingNotInvoiced 470000; receivable 0. It is marked "change-order half not run: T15". FX09-e2's layer is `not_run` ("readiness arrives in T15").
- **The hub spec forbids `$`** in main twice (tests/e2e/design-cream-7.spec.ts:245, 269).
- **Table-guard thresholds:** functions >= 63 (table-guard.test.ts:176), policies and RLS tables >= 45 (:191, :210).
- **Latest migration is 020**, so T15 starts at 021.
- **Taken from the code map and not re-read here:**
  - `order_hold_allows` (013:1178-1185) and `orderGate` (server/agreements.ts:429);
  - `readiness_grant` on membership (001:178-186), with no Action mapped in server/authorize.ts;
  - `work_day.party` check is 'contractor' (020:9);
  - photo_stage has four values (005; packages/domain/src/photos.ts);
  - delivery_recheck's superseded test (019:51-140) and its domain twin (delivery.ts:173-211);
  - export TABLES (server/export.ts:33-190);
  - the t9 export-column test (t9-export-restore.test.ts:185-215);
  - the client-bundle MAT-1 and MAT-3 ban (client-bundle.test.ts:93-106, 185-192).

## 1. Fixture arithmetic (integer cents)

**FX08**
- Bundles: 2,750 sq ft ÷ 32.8 = 83.84, so ceil gives 84. The "3 per square" shortcut gives 83 and is wrong.
- Deliveries: 70 of 84 delivered leaves 84 − 70 = 14 outstanding on the original line. Reorderable = shorted + cancelled − already reordered = 0 + 0 − 0 = 0, so a reorder of 1 is refused.
  - After `shorted 4`: outstanding = 84 − 70 − 4 = 10 and reorderable = 4. A reorder of 4 is allowed and a reorder of 5 is refused.
- Supplier cost: invoice 400,000 + credit −20,000 = 380,000 net cost ($3,800). Contract and ledger are unchanged.

**FX10**
- Contract: 1,000,000 + 120,000 = 1,120,000.
- Schedule 1 on 1,000,000: 300,000 + 400,000 + 300,000 = 1,000,000.
- Schedule 2: deposit 300,000 and progress 400,000 are copied; final = 300,000 + 120,000 = 420,000. Sum = 1,120,000, which matches FX10-m1.
- Collected = 300,000 + 400,000 − 50,000 = 650,000.
- Invoiced = 0, so receivable = 0.
- Remaining not invoiced = 1,120,000 − 650,000 = 470,000.
- Replay of the 400,000 event gives a duplicate, and collected stays 650,000 (FX10-m2).

**Readiness view of the same world**
- Deposit paid = 300,000 ≥ 300,000, so the pre_start_payment line is met.
- Progress paid = 400,000 − 50,000 (refund relates to s2) = 350,000 < 400,000, so progress is not paid. This is not a readiness line.
- FX09-e2: a 300,000 reversal of s1 gives deposit paid 0 < 300,000, so pre_start_payment is not met. There is no write to readiness.

**Crew 1099:** paid 300,000, flag true, W-9 on file, so reportable = known(true). The threshold reads unknown because there is no constants line (CPA decides).

## 2. Stages (each one green commit)

1. **Domain and fixtures.** Runs constants:check, typecheck, `npm test` and purity. Failing first.
2. **Database (021 to 027).** Runs `npm run test:integration` on PostgreSQL with PostGIS (CI 18 is authoritative), plus raw-SQL backstops, mutation checks and no-trigger-bypass.
3. **Server.** Runs the integration route halves, the concurrency suite (8 of 8 under CPU load), the Crew, Estimator and PM sweeps, authorize, http-errors and t9 export/restore.
4. **Screens.** Runs `npm run build`, client-bundle, design-tokens, design-leftovers and Playwright (1440 and 390; Crew also 320).
5. **Records.** Runs secrets:check, licenses:check and constants:check. CI must be green on the head before merge.

## 3. Files per stage (disjoint ownership)

**Stage 1**
- packages/domain/src: change-order.ts, materials.ts, costs.ts, readiness.ts, crew.ts, work-order.ts, closeout.ts, change-order-document.ts, closeout-document.ts, project-summary.ts.
- Changes: delivery.ts (carve-out), payments.ts (contract input and rescheduleForChange), index.ts.
- packages/domain/test/*.test.ts; the purity.test.ts EXACT list.
- fixtures/golden: fx06-material-order.json, fx07-work-order-impact.json, fx08-supplier-exceptions.json, fx10-change-order.json, fx11-readiness.json, t15-named-cases.json. Each is stamped "proposed, awaiting Carson's dated sign-off" with constantsVersion 0.5.

**Stage 2**
- db/migrations/021 to 027.
- tests/integration: t15-schema, t15-change-order-sql, t15-money-sql, t15-materials-sql, t15-readiness-sql, t15-closeout-sql.
- Updates: table-guard, migrations, t12-schema (amends_id is CONTENT), t13-schema (agreement trigger set).

**Stage 3**
- New server/ modules: change-orders.ts, change-order-pdf.ts, materials.ts, pick-list.ts, crew-records.ts, work-orders.ts, production.ts (schedule, permit, site review), readiness.ts, closeout.ts, closeout-pdf.ts, project-summary.ts.
- Changes:
  - authorize.ts: new actions and grants.
  - quotes.ts: prepare with changeOrder, the approve branch, the accept branch, VERSION_SELECT superseded.
  - agreements.ts: draft order key inside execute; the re-worded "(T15)" message.
  - payment-ledger.ts: contract from agreement_contract_version; invoices and credits across the agreement.
  - deliveries.ts: purposes and the carve-out.
  - public-links.ts: message only.
  - api.ts: registration and laborWarrantyYears.
  - photos.ts: crew/jobs workOrder summary.
  - http.ts: RevisedTable gets crew_member and supplier.
  - export.ts.
- tests/integration: t15-helpers.ts and the t15-*-api tests, t15-concurrency, t15-tenancy-roles.
- tests/unit: authorize, http-errors.
- Updates: t12-quote-api.test.ts:533 and t13-fx15-communications.test.ts:262,385 (message strings), t9-export-restore.

**Stage 4**
- New routes: app/routes/project-materials.tsx, project-production.tsx, project-closeout.tsx.
- Components: app/components/materials/*, production/*, closeout/*, crew/WorkOrderCard.tsx.
- Changes: app/routes.ts, project.tsx, crew.tsx, settings.tsx; app/components/ProjectTabs.tsx, Planned.tsx, Shell.tsx, Icon.tsx (truck, box); app/styles/*.
- tests/e2e: t15-materials.spec.ts, t15-production.spec.ts, t15-closeout.spec.ts, t15-crew-work-order.spec.ts.
- Updates: design-cream-5, design-cream-7 and design-cream-shell specs; tests/unit/client-bundle.test.ts.

**Stage 5**
- docs/tasks/T15.md, CURRENT_STATE.md, CHANGELOG.md, THIRD_PARTY_NOTICES.md.
- docs/spec/data-model.md: status lines marked proposed.
- docs/design/template-route-map.md: rows 10, 15, 16, 19 and 24.

## 4. Migrations

**Template block on every new table.** Copy the 020 and 016 pattern:
- `company_id not null`, `unique (company_id,id)`, and composite FKs that include company_id.
- Enable and force RLS; policy `tenant` using and with check `(company_id = (select app_company_id()))`.
- `grant select, insert to rooftec_app`. Update only on named columns, and only for revisioned tables. Never delete.
- A `<t>_guard` BEFORE INSERT that sets `created_by := app_user_id()`, `created_at := now()`, `created_xact := current_xact()`.
- `<t>_append_only` (before update or delete, using append_only()), `<t>_no_truncate`, `<t>_audit` (audit_row, or audit_row_except(bytes|pdf)), and `refuse_link_writes` FOR EACH STATEMENT.
- `idempotency_key` 8..200 plus `request_sha256` hex64, with `unique (company_id, idempotency_key)`.
- Every function is `set search_path = public, pg_temp` with `revoke all … from public`. No new SECURITY DEFINER.
- Each table gets a server/export.ts TABLES row. Binary columns are exported as files with SHA-256 in manifest.json.
- Raise the table-guard thresholds to the counts measured after stage 2.

### 021_t15_values.sql (values only)
`alter type delivery_purpose add value 'change_order'`, then `'completion_certificate'`, then `'warranty'`. Nothing else goes in this file (precedent: 012, 015).

### 022_change_orders.sql

**estimate_version changes**
- Add `amends_id uuid null`, a content column frozen by the guard. FK `(company_id, amends_id)` → estimate_version. `check (amends_id is distinct from id)`.

**New table change_order** (append-only)
- id; project_id; version_id (unique); root_version_id; base_version_id (the contract version at prepare).
- kind `check in ('scope','price','hidden_condition','credit')`.
- reason 1..1000; mid_install boolean.
- old_total_cents > 0, new_total_cents > 0, change_cents.
- `check (old_total_cents + change_cents = new_total_cents)`.
- change_lines jsonb array 0..50 of {text, cents}, entered and printed.
- Composite FKs.

**estimate_document**
- The kind check gains 'change_order'.

**New table change_order_return_file**
- Copies agreement_return_file's magic-byte, size (PHO-3) and sha CHECKs (013:698-790).
- version_id; document_sha256 hex64; method `check in ('pdf_returned','field_form_photo','paper_in_person')`.

**Functions**
- `agreement_contract_version(c, agreement)`: the accepted version with the highest number among {agreement.version_id} ∪ {versions with amends_id = agreement.version_id}.
- `contract_total_cents(c, agreement)`.
- `version_is_superseded(c, id)`: a successor exists, except where the version is accepted and the successor amends its root.

**Index swap**
- Drop `estimate_version_one_accepted`.
- Create `estimate_version_one_accepted_root on (company_id, project_id) where state='accepted' and amends_id is null`.

**`project_has_accepted_version` gets a new body only** (same signature, grants and search_path). An accepted version a counts unless a.id = p_except, or both a and p_except belong to the same contract lineage: coalesce(amends_id, id) is equal, the same option, and p_except has amends_id not null or is the root. Other options and non-change successors stay refused.

**estimate_version_guard** is carried forward whole from 014:565-770. Only the insert-branch F-A check changes. A row with amends_id requires:
- amends_id is an accepted root in the same project and option, with an executed, not-cancelled agreement (`change_needs_executed_agreement`);
- supersedes_id is the option head (`head_moved`);
- exactly one change_order row at commit, enforced by a deferred `change_order_commit_check` (`change_order_missing`);
- the change_order's base_version_id = agreement_contract_version and old_total = that version's total (`contract_version_moved`);
- new_total = new.total_cents.

Change-order acceptance is a BEFORE UPDATE branch, `estimate_version_change_accept_guard`:
- accepted_evidence_id names manual quote_acceptance evidence whose `detail.returnFileId` names a change_order_return_file with the same version_id and document_sha256;
- refused otherwise (`change_evidence_missing`); simulated evidence never counts.

**Further triggers**
- `agreement_not_on_change_order`: BEFORE INSERT on agreement; refuses `change_order_has_no_agreement`. `agreement_one_executed_per_project` stays. There are no new SD/FTC clocks and no new hold.

**Carried forward whole**
- `delivery_recheck`, `delivery_guard` and `delivery_bound_files` (019):
  - 'superseded' uses version_is_superseded, so v1's executed_copy, invoice, receipt and payment_reminder survive a change;
  - purpose 'change_order' needs amends_id not null and state approved or accepted;
  - purposes certificate and warranty need a stored closeout_document (the check is added in 027).
- `evidence_guard` (019:365-404): adds a refusal of kinds matching `^(readiness|work_order|change_order|closeout|completion|warranty|material|crew)` in the generic table.

### 023_contract_money.sql

**Invoice index**
- Drop `payment_document_one_invoice` (018:55).
- Create `payment_document_one_invoice_per_agreement on (company_id, agreement_id, installment_kind) where kind='invoice'`. This is safe on existing data because T14 never superseded an invoiced schedule.

**Credit functions** get new bodies with the same signatures, summing credits on invoices of any schedule of p_schedule's agreement:
- `schedule_credit_cents`
- `installment_credit_cents`

**`payment_schedule_guard`** is carried forward whole. It now requires `new.version_id = agreement_contract_version()` and `contract_cents = contract_total_cents()`.

**`payment_schedule_invoiced_guard`** is replaced:
- Supersede over an invoiced schedule is allowed only when new.version_id differs from the superseded version_id (a change order). Otherwise it raises `schedule_invoiced`, with the T15 wording removed.
- A deferred `payment_schedule_change_check` then requires:
  - deposit and progress equal to the superseded schedule's;
  - final = old final + (new contract − old contract) > 0;
  - no final invoice on the agreement (`final_invoiced`);
  - no credit memo on the agreement (`schedule_has_credits`).

**`payment_document_guard`** is carried forward whole. The prior-kind and recompute reads cover invoices across the agreement's schedules, and an already-invoiced kind is refused with `already_invoiced`. The internal_figure, constant-ID and 'simulated' backstops are unchanged.

**`estimate_version_change_money_guard`** fires on accept with amends_id when a schedule exists. It refuses:
- `final_invoiced`;
- `schedule_has_credits`;
- `final_not_positive`;
- `final_below_paid` (old final + change < installment_paid_cents(final)).

**Deferred `contract_schedule_agree`** runs on estimate_version accept and on payment_schedule insert. At commit, if any schedule exists, the current schedule's version_id must equal agreement_contract_version. So acceptance and schedule n+1 commit together or not at all.

### 024_crew_schedule_permits_work_orders.sql

**job_document** (append-only, bytes in the blob store like photos)
- project_id or crew_member_id (exactly one).
- kind in (receipt, return_photo, delivery_photo, shift_code_photo, inspection_document, warranty_registration, exemption_certificate, field_form, insurance_certificate, w9, subcontract, workers_comp, other).
- blob_key, sha256, media_type (pdf, jpeg or png), size ≤ PHO-3.
- Guard:
  - Owner/Admin may insert any kind;
  - Crew only on an assigned project, and only delivery_photo, return_photo, shift_code_photo or field_form.

**crew_member** (revisioned; update grant on named columns only)
- display_name 1..120; trades text[]; user_id null.
- pay_to, payment_terms, rate_override_cents > 0, form_1099 boolean null, active.
- No TIN column.
- Owner/Admin only.

**crew_document** (append-only, supersedes_id)
- kind in (insurance_certificate, w9, subcontract, workers_comp, exemption).
- job_document_id; expires_on null.

**work_day changes**
- Drop the party check; add crew_member_id.
- `party_shape` check: contractor with no crew_member_id, or crew with one.
- work_day_guard carried forward whole. The lien view keeps reading contractor rows, and CLK-9 stays unknown.

**schedule_entry** (append-only chain)
- kind in (install, delivery); starts_on ≤ ends_on.
- status in (tentative, confirmed, cancelled); crew_member_id.
- supersedes_id with unique (company_id, supersedes_id).
- reschedule_reason in (weather, crew, materials, customer), required exactly when superseding.
- move_group uuid: install and delivery move together.
- confirmation_note 1..500 required when confirmed (FX11: evidence, not a colour); confirmation_document_id null.
- Head check: `schedule_moved`.

**permit** (append-only)
- permit_required in (yes, no, unknown).
- status (drafted … completed), null unless required is yes.
- authority, number, fee_cents, applied_on, issued_on, finaled_on.
- No owner or contractor field.
- Writable by Owner/Admin or an Estimator with readiness_grant.

**site_review** (append-only, A20)
- schedule_entry_id; weather_ok; site_ok; safety_note.
- An attestation, not a certification.
- Writable by Owner/Admin or an Estimator with readiness_grant.

**work_order_version** (append-only)
- number 1..100; supersedes_id unique; contract_version_id.
- schema 'rooftec.work-order/1'; content_json; content_sha256.
- `check (content_json !~* '(cents|price|cost|total|rate|margin|\$)')`.
- Owner/Admin only. contract_version_id must equal agreement_contract_version.

**work_order_acceptance** (append-only)
- decision in (accepted, rejected); typed_name 1..120; reason 1..500 required when rejected.
- on_behalf boolean; unique (company_id, work_order_version_id, crew_member_id).
- Guard: either an assigned Crew user whose crew_member.user_id = app_user_id() (on_behalf false), or Owner/Admin (on_behalf true). The version must be the latest, else `work_order_superseded`.

### 025_materials_costs.sql

**supplier** (revisioned)
- kind in (menards, local, other).
- `store_ref is distinct from '3192'`.
- Business contact fields entered by Carson.

**material_order** (append-only)
- agreement_id; contract_version_id; supplier_id null.
- fulfilment in (pickup, delivery, undecided).
- source in (execution_draft, change_order, reorder); change_version_id.
- warnings jsonb copied from the version (FX06).
- Execution key `'order:'||agreement_id`.

**material_order_line** (append-only, same transaction as its order)
- line_key; product_id; sku; unit.
- ordered_units > 0, or quantity_unknown_reason.
- unit_cents, or price_unknown_reason; price_event_id (pinned).
- reorder_of_line_id.

**material_event** (append-only)
- kind in (purchase, supplier_ack, delivered, delivered_wrong, shorted, cancelled_by_supplier, substitution_accepted, substitution_refused, returned).
- units > 0.
- returned requires job_document_id.

**supplier_cost_event** (append-only)
- kind in (supplier_invoice, supplier_credit, supplier_payment); amount > 0.
- A credit names its invoice and total credits are ≤ that invoice (`credit_exceeds_invoice`).

**cost_entry** (append-only)
- state in (estimated, committed, invoiced, paid); amount or unknown_reason.
- posts_to_project_id; crew_member_id; paid_reference.

**SQL functions**
- `line_fulfilment(c, line)`: fulfilled = delivered − returned; outstanding = ordered − fulfilled − shorted − cancelled; reorderable = shorted + cancelled − reordered.
- `order_outstanding_units(c, order)`.

**Guards**
- 'purchase' calls `order_hold_allows` and refuses `order_hold`.
- `over_fulfilled`: delivered + delivered_wrong + shorted + cancelled > ordered.
- returned ≤ delivered + delivered_wrong.
- Reorder ≤ reorderable, else `reorder_exceeds_unfulfilled`.
- Lock `'mat:'||order`.
- No trigger writes to an estimate_version or payment_* table.

### 026_readiness.sql

**readiness_signoff** (append-only, never updated)
- project_id; agreement_id; contract_version_id; work_order_version_id; schedule_entry_id.
- schema 'rooftec.readiness/1'; facts_json canonical; facts_sha256 = sha256(facts_json).
- signed_by, signed_at, signed_xact set from the session.

**`readiness_blockers(c, p)` returns setof (line, code):**
- **agreement:** executed with manual signature evidence and not cancelled.
- **hold:** `order_hold_allows`.
- **pre_start_payment:** the current schedule exists (else `payment_unknown_mny7`), and installment_paid_cents(deposit) + installment_credit_cents(deposit) ≥ the deposit amount.
- **materials:** order_outstanding_units = 0 on the execution-draft and change orders, no open substitution_refused, and the reorders are fulfilled.
- **crew:** the latest work order is accepted by the crew member on the current install entry, and that member is actively assigned.
- **crew_documents:** the latest insurance_certificate has expires_on ≥ install starts_on. Expired gives `crew_document_expired`; missing or null gives `crew_document_unknown`. A W-9 is required when form_1099 is true.
- **schedule:** the current install entry is confirmed.
- **permits:** required 'no', or 'yes' with status pulled or later. 'unknown' gives `permit_unknown`.
- **site_weather_safety:** a review on the current install entry with both ok.
- There is no measurement line (C.7).

**Guard**
- Owner/Admin, or an Estimator with readiness_grant. Crew is refused with 42501.
- Takes lock_quote_chain, then 'pay:', then 'ready:'||project.
- Any blocker gives `not_ready: <line>:<code>`.
- The version, work order and entry ids must be current, else `readiness_moved`.

### 027_closeout_callback.sql

**company and project columns**
- `company.labor_warranty_years smallint null check between 1 and 99`. Null prints "not set".
- `project.callback_of_project_id` and `callback_of_version_id`, both or neither.
- `project_one_open_per_work_type` is recreated with `and callback_of_project_id is null`.

**New tables**
- **punch_item:** an append-only chain with status open or done and a photo.
- **closeout_check:** append-only. line_key in (stage_photos, punch_list, cleanup, inspection_documents, warranty_packet, customer_walkthrough); done; evidence ref; the recording user is the initials.
- **completion_record:** kind in (physical, paperwork, closed); unique per project and kind.
- **closeout_document:** kind in (completion_certificate, warranty); schema; contract_version_id; canonical_json; pdf bytea; sha256; number null; number_unknown_reason 'NUM-1 unset'; supersedes_id.
- **warranty_record:** labor_years copied; manufacturer_registration_number null; color; squares from the measured snapshot; shift_code, receipt and registration document ids.

**Guards**
- physical needs each of the four photo stages with ≥ 1 synced photo, and no open punch item (`missing_stage_photo`, `punch_open`).
- paperwork needs both closeout_documents for the contract version.
- closed needs physical, paperwork and money_collected ≥ contract_total_cents, with nothing pending or held (`not_paid`).
- Paid is never stored, so complete-but-unpaid is a valid state.
- closeout_document applies the 018 regexp backstop (`internal_figure:`, 42501, mapped to 409), and the number must be null.
- project_callback_guard: callback_of_version_id = the original's contract version; the original has a physical completion record; the property is the same.
- estimate_version insert on a callback project is refused (`callback_no_charge`), carried forward again.
- cost_entry's posts_to may name callback_of_project_id.
- The delivery_guard purposes for certificate and warranty now check closeout_document.

## 5. Domain modules (all EXACT, bigint cents, no Date or Math)

**change-order.ts**
- `changeTotals(old, next)`: returns {old, change, next}; throws when either is ≤ 0.
- `contractTotal(lineage): Cents`.
- `rescheduleForChange(old, change, {finalInvoiced, credits, finalPaid}): Result<Installments, 'final_invoiced'|'schedule_has_credits'|'final_not_positive'|'final_below_paid'>`.
- `changeImpact({base, next, orderLines, workOrder, schedule, facts, invoices}): ImpactItem[]`:
  - areas: materials, crew, dates, readiness, invoices;
  - each item has owner and nextAction;
  - material units only on outstanding or new keys, never fulfilled units;
  - an unknown quantity gives an unknown delta.

**materials.ts**
- `pickList(takeoff, warnings, {includePrices})`: built from quoteFromSnapshot(snapshotFromCanonical(contract version)).
- `lineFulfilment(ordered, events)`.
- `reorderAllowed`.
- `orderReady(): Maybe<boolean>`.
- `orderTotal(): Maybe<Cents>`, unknown with MAT-7.
- `pickListCsv`.

**costs.ts**
- `costLineView`.
- `costViews`: byState, never summed, plus counted, where each line counts once.
- `supplierCost`.
- `realizedMargin`: unknown with MNY-4.

**readiness.ts**
- `READINESS_LINES`: agreement, pre_start_payment, materials, permits_holds, crew, crew_documents, schedule, site_weather_safety.
- `readinessFacts(input): ReadinessFact[]`. Each fact is {line, status ready|not_ready|unknown, code, constantId?, source: {table, id, actorId, at, versionId}, nextAction: {who, action}}.
- `signoffAllowed`.
- `staleLines(stamped, current)`.
- `factsCanonical`.
- `factsForRole`: a PM sees paid, not paid or unknown only.
- The payment line uses `installmentPaid(summary, 'deposit')`.

**crew.ts**
- `crewDocumentState`.
- `form1099View`.
- `workOrderStatus`.

**work-order.ts**
- `workOrderContent`.
- `encodeWorkOrder`: throws on any money key.

**closeout.ts**
- `completionFlags({physical, paperwork, ledger})`: paid is Maybe, from the ledger only.
- `stagesPresent`.
- `closeAllowed`.

**change-order-document.ts and closeout-document.ts**
- Builders.
- A strict canonical encode and decode pair.
- `unprintable()`: a TypeScript twin of the 018 regexp.

**payments.ts**
- ledgerSummary takes the contract from contractTotal. There is no behaviour change for FX09 or FX10-m1/m2.

**delivery.ts**
- deliveryRecheck gets the version_is_superseded carve-out and the new purposes.

**project-summary.ts**
- CG13: scope and version, readiness, money (contract, invoiced, collected, receivable, remainingNotInvoiced), each with a source; exceptions with owner and nextAction.

## 6. Server routes

Every create carries an idempotencyKey (client UUID).
- Same key and same request_sha256: returns the stored row.
- Same key and different body: 409 `idempotency_mismatch`.
- Lock order everywhere is lockedVersion, then lockPayments, then 'mat:', under READ COMMITTED.

**Change orders and acceptance**
- `POST /projects/:id/quote-versions` with `changeOrder:{kind, reason, midInstall, lines}`:
  - action estimate.prepare; final-entered needs estimate.price_final (Owner/Admin);
  - freezes as today, either re-frozen (FX07) or final-entered (FX10), and inserts change_order in the same transaction;
  - errors: head_moved, change_needs_executed_agreement, contract_version_moved;
  - without changeOrder: still 409 version_accepted, re-worded.
- `POST /quote-versions/:id/approve`: renders the change-order document when amends_id is set and stores estimate_document kind change_order.
- `POST /quote-versions/:id/change-return-files`: estimate.accept; multipart up to the PHO-3 cap.
- `POST /quote-versions/:id/accept` with `returnFileId`:
  - one transaction: evidence, then accepted, then schedule n+1 (rescheduleForChange) when a schedule exists;
  - errors: final_invoiced, schedule_has_credits, final_not_positive, final_below_paid, change_evidence_missing, another_version_accepted, validity_unknown (CLK-10).
- `GET /projects/:id/change-orders` (payment.read): lineage plus impact list.

**Materials**
- `GET /projects/:id/materials`: material.read, which is Owner/Admin, or an Estimator with internalCostGrant; prices need cost.read.
- `POST /projects/:id/material-orders`, `POST /material-order-lines/:id/events`, `POST /material-order-lines/:id/reorder`, `POST /material-orders/:id/supplier-costs`: material.manage (Owner/Admin).
  - Errors: order_hold (the route calls orderGate first), over_fulfilled, reorder_exceeds_unfulfilled, credit_exceeds_invoice.
- `GET /material-orders/:id/pick-list.pdf|.csv`: material.read; quantities only.
- `GET|POST|PATCH /suppliers` (revisioned; stale_revision).
- The execution draft order is created inside the agreement execute route with key `order:<agreementId>`.

**Crew and work orders**
- `GET|POST|PATCH /crew-members`, `POST /crew-members/:id/documents`, `GET /crew-members/:id/1099`: crew.manage (Owner/Admin).
- `POST /projects/:id/work-orders`: schedule.manage (`work_order_moved`).
- `GET /crew/jobs/:id/work-order`: job.read, assigned only, no money and no contacts.
- `POST /work-orders/:id/decisions`: workorder.decide (Crew, or Owner/Admin on behalf); `work_order_superseded`; online only.

**Schedule, permits, readiness**
- `POST /projects/:id/schedule-entries`: schedule.manage (`schedule_moved`).
- `POST /projects/:id/permits` and `/site-reviews`: readiness.sign.
- `GET /projects/:id/readiness`: readiness.read.
- `POST /projects/:id/readiness-signoffs` with expectedFactsSha256: readiness.sign. Errors: facts_moved, not_ready:…, readiness_moved.

**Closeout and summary**
- `GET /projects/:id/closeout`: closeout.read.
- Punch items, checks, `/completion` (physical, paperwork, closed), `/closeout-documents`, `/warranty-records`, `/callbacks`: closeout.manage.
- `POST /projects/:id/cost-entries`: payment.manage.
- `GET /projects/:id/summary`: project.read; the money block needs payment.read.
- `PATCH /company`: laborWarrantyYears.

**authorize.ts**
- New actions: material.read, material.manage, crew.manage, schedule.manage, readiness.read, readiness.sign, workorder.decide, closeout.read, closeout.manage.
- readinessGrant maps to readiness.read and readiness.sign only.
- internalCostGrant adds material.read.
- Crew gains workorder.decide only.

## 7. Rules spelled out

**Change-order money rule (one rule)**
- Contract = total of agreement_contract_version.
- When an accepted change moves the contract and a schedule exists, the same transaction writes schedule n+1: deposit and progress unchanged, final = old final + change.
- It refuses when:
  - the final installment is invoiced;
  - any credit memo exists on the agreement;
  - the new final ≤ 0;
  - the new final < final already paid.
- Invoices are unique per agreement and kind and are never re-issued or edited (P18). The refused cases wait for Carson and the CPA.
- With no schedule yet, the first schedule binds to the new contract.
- A supplier credit or any cost event never touches the customer side.

**Readiness invalidation**
- Each line depends on its own source records only:
  - tentative or rescheduled entry: schedule (a reschedule also clears site_weather_safety, which is tied to the entry);
  - crew decline: crew;
  - reassignment: crew and crew_documents;
  - partial or wrong delivery: materials;
  - accepted change: crew (new work-order version asks again) and materials (when units are added);
  - payment reversal: pre_start_payment.
- Staleness is computed by staleLines against the stamped facts. The sign-off row never changes.
- Each cleared line carries who and the next action.
- Unknown blocks sign-off. A stage status is never an input.

## 8. Documents

**Change order** (rooftec.change-order/1, stored in estimate_document kind change_order)
- Contents: S49 block; customer and property; "Change to agreement of <date>, version N"; reason; entered change lines; customer scope; Old contract, This change, New contract total; work not included; acceptance block; "pending counsel"; "Number: not assigned" (NUM-1); valid-until "not set" while CLK-10 is unset.
- Omits: cost, overhead, margin, supplier price, labor, constant IDs, "simulated", the impact list.

**Completion certificate** (rooftec.completion-certificate/1)
- Contents: S49 block; property; contract version and change-order numbers; physical completion date; scope section names; "Completion is not payment"; pending counsel.
- Omits: all money.

**Warranty** (rooftec.warranty/1)
- Contents: labor years or "not set"; start date; product and colour as entered; registration number only when entered; workmanship and callback-duty terms "pending counsel".
- Omits: any default years.

**Work order** (rooftec.work-order/1)
- JSON on screen, no money.

**Pick list** (PDF and CSV)
- Quantities and SKUs, "unknown (ID)", warnings, number not assigned.
- Not stored. Never served to Crew.

## 9. Screens

All use Shell, PageHead, ProjectTabs (gaining Materials, Production and Closeout), StatePanel and the tokens. Targets are 48 px, with no horizontal scroll at 390.

**Hub (template 10, project.tsx)**
- Materials, Production and Closeout tiles go live; Inspection stays Planned.
- Trio: Physical work and Paperwork ("Recorded <date>" or "Not recorded"); Balance as "Paid", "Outstanding" or "Unknown (MNY-7)", with no dollar figure (the no-$ rule is kept).
- A "Before the next step" rail of readiness next actions.
- The summary panel links to sources.
- Owner/Admin only.

**Materials (template 15)**
- Draft pick list notice; FX06 warnings with no acknowledge control.
- Line table with "70 of 84 delivered, 14 open".
- Order readiness card with "Mail grace: Unset (CLK-6)".
- Place order disabled with "Resolve agreement hold first".
- Tabs: Pick list, Purchase, Receipts, Returns. Fulfilment tiles.
- Cost states separate, shown only with cost.read.
- Estimator without the grant sees the permission panel; Crew is redirected.
- No MAT-1 or MAT-3 strings.

**Production and changes (template 16)**
- Readiness rows with who, when, "checked against vN", next action and constant ID.
- Cards: Crew, Materials, Start date.
- Forms: permit (Unknown "not the same as no permit"), schedule, work order (S36 slot labelled "counsel or CPA"), site review (attestation).
- Sign button and history ("Signed by …, contract v2, work order v3"); "Changed since sign-off".
- Change-order card: three totals, impact tiles, approval and acceptance states, upload of the signed form, Apply disabled with the reason or "unknown (CLK-10)". No Example chip.
- A PM sees readiness only, with no amounts.

**Closeout (template 24)**
- Trio with the amount for Owner/Admin; "Paid status is tracked separately".
- Checklist with evidence links; four photo stages; punch list.
- Warranty packet: years or "not set" linking to Settings; registration optional field; evidence pack with a Missing chip.
- Documents.
- "Not ready to close" with the reasons.
- "Create callback linked to this project".

**Crew (template 19)**
- WorkOrderCard: scope, dates, notes; Accept (typed name) or Decline (reason); "Accepting needs a connection" when offline.
- Checked at 1440, 390 and 320. No money.

**Settings**
- Labor warranty years field.
- Crew records panel (Owner/Admin).

**Planned.tsx**
- Remove materials, production and closeout. Re-word the Calendar note. Inspection stays.

## 10. Tests

**Domain tests**
- change-order: FX10-c1 to c4; rescheduleForChange 300000/400000/300000 + 120000 gives 300000/400000/420000; the four refusals; the FX07 impact case.
- materials: FX08-1 to 3 and the 84 takeoff; FX06-m1.
- costs: FX08-4 gives 380000; T15-CB1.
- readiness: FX11-1 to 5, where exactly the listed lines clear; FX11-6; FX09-e2r; MNY-7 unknown blocks; C.7.
- crew and closeout: Crew 1099; complete-but-unpaid gives {true, true, known(false)}.
- documents: unprintable scans.
- Mutation check: flip one readiness dependency and FX11 fails.

**Integration tests**
- **t15-change-order-sql.** Raw SQL as rooftec_app under the tenant context:
  - v1 update refused;
  - second root refused;
  - non-change v2 refused (version_accepted);
  - another option refused;
  - agreement on v2 refused;
  - simulated or mismatched evidence refused;
  - v1 document, work order and material order rows are md5-identical before and after;
  - replayed accept returns the same version.
- **t15-contract-money.** FX10 end to end against the fixed FX10-m1 values (1120000, 650000, 470000, 0). Also:
  - replay gives 650000;
  - supplier cost leaves payment_* rows identical;
  - final_invoiced, schedule_has_credits, already_invoiced;
  - a raw commit without schedule 2 fails on contract_schedule_agree.
- **t15-materials.** One draft at execution; order_hold in raw SQL and route; FX08 bullets; 3192 refused; failed refresh moves only the attempt time; replays add no row; FX06 warnings equal.
- **t15-readiness.** Role cases; each blocker code in raw SQL; facts_moved; FX09-e2 via a real reversal; FX11 via routes; invariant 10 (stage move leaves readiness unsigned).
- **t15-crew-workorder.** WO v2 not accepted until re-accept; Crew JSON with ids replaced contains no money.
- **t15-closeout-callback.** C.5, C.6, internal_figure, callback link to the contract version, no quote on the callback, callback cost lowers the original.
- **t15-concurrency** (8 of 8 runs under CPU load): two acceptances; acceptance against a final invoice; sign-off against a reversal; two reorders; two crew decisions.
- **t15-tenancy-roles.**
- Updates: t9 export (closeout pack: four stage photos, certificate, warranty, evidence files), table-guard, migrations, t12, t13.
- Mutation checks: remove each guard clause (contract chain, order_hold_allows call, readiness_blockers call, change money guard) and its named test fails.

**Unit tests**
- authorize: grant mapping.
- client-bundle: MONEY_MARKERS "Old contract", "Proposed change", "Pre-start payment", "Supplier invoice", "Realized margin", each present in the office bundle and absent from crew and link chunks.
- http-errors.

**Playwright**
- t15-materials, t15-production, t15-closeout at 1440 and 390; t15-crew-work-order at 1440, 390 and 320.
- Updated design-cream-7 ("T15" notes go; no-$ kept) and design-cream-shell.

## 11. Constants and CHANGELOG

No constants.md change; the machine block stays at 0.5.

These stay unset through unsetOnly and show as unknown with their ID: MNY-7, CLK-6, CLK-9, CLK-10, CLK-11, NUM-1, PRC-10, MAT-4, MAT-7, MNY-4, PRC-5 to PRC-8, QTY-3.

Two values are not constants lines:
- Warranty years is a company Settings column.
- The 1099 threshold is not computed.

Proposed CHANGELOG lines, each awaiting Carson's dated sign-off:
- the six new fixtures, and FX09-e2 and FX10-m1 moving to run with no value changed;
- D1, a change order as an amending version;
- D2, the final-absorbs money rule;
- readiness derived from records, with an immutable sign-off;
- the enum and value lists;
- the data-model status additions.

## 12. Exit lines to record

| Line | Planned record |
|---|---|
| C.1 | Re-run FX03 to FX07 and the T11, T12 and T14 fixtures, plus FX08 and FX10, and the immutability proof after the index swap |
| C.2 | Document scans |
| C.3 | Replays |
| C.4 | Manual evidence bound to the v2 hash; synthetic CLK-10 in tests; production fails closed |
| C.5 | Complete-but-unpaid |
| C.6 | Readiness and closeout traceable |
| C.7 | Material-order half |
| A.5, F.2 | Re-run |
| F.6, F.7 | Not run (T17) |
| B1 | Tenancy and role lines for each new route |
| FX06, FX07-w, FX08, FX09-e1/e2, FX10, FX11 | Passed or failed, with fixture IDs |

## 13. Out of scope, and where it lands

- Inspection S5/P14: open item; tile stays Planned.
- Emergency tarp N18-9: Carson.
- Phone e-sign: Carson.
- Offline acceptance: Carson.
- C6 bilingual labels: Carson.
- S36 rule: only a document kind.
- A17/S25/C2/W5 insurance records.
- Adjustment invoice after the final installment, or with credits: Carson and the CPA.
- New cancellation clocks or a new hold on a change order: counsel.
- Customer-link reads.
- Supplier feeds, P9, W17, capacity and conflict checks, calendar sync, expiry alerts.
- PRC-10 posting.
- S47 export, pilot report, conversion metrics: T17.

## 14. Open items for Carson (owner)

1. Change order as an amending version (Carson).
2. The final-absorbs money rule (Carson and the CPA).
3. Mid-install method (Carson).
4. CLK-10 and CLK-11 block every production acceptance (Carson and counsel).
5. Whether a change order restarts any notice or hold (counsel).
6. Pre-start = deposit, and unknown blocks (Carson).
7. Permit and insurance "unknown blocks" (Carson).
8. The PM's money view (Carson).
9. Value lists (Carson).
10. Fixtures sign-off (Carson).
11. Warranty years and registration number (Carson).
12. Callback work type and DUP-1 exemption (Carson).
13. Hub Balance without a figure (Carson).
14. 1099, W-9 and S36 handling (CPA or counsel).
15. Inspection owner (Carson).
16. S49 block on the new documents (Carson and counsel).
17. Counsel engagement (Carson).
18. Material values and the A3 check (Carson).

## 15. Risks

- The F-A ripple across about 15 callers. Mitigation: one function body; full T12, T13 and FX15 re-runs.
- Carried-forward guards silently dropping a clause. Mitigation: diff in review; per-clause mutation checks.
- The recheck twin drifting between SQL and domain. Mitigation: the parity test.
- Moving invoices to per-agreement uniqueness. Mitigation: re-run every T14 test.
- CLK-10 makes change orders unusable in production. This is stated at the stop.
- SQL and domain readiness drift. Mitigation: a comparison test over the FX11 cases.
- Scope size. Closeout and callback can split off if Carson agrees.
- Release freeze once a pilot job starts.
- Local PostgreSQL is 16 while CI runs 18.

## 16. Named stop

Stop after stage 5, with CI green on the head and the PR merged by the green-CI rule. No deploy unless Carson asks.

Report:
- files written;
- checks with their results;
- the exit-line table;
- open items 1 to 18;
- next: T17 (and T16 beside Stage C).