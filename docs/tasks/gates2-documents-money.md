# Task record: gates 2, documents and money never stop the Owner

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | Gates 2 (documents and money): every place the app stops, disables or refuses an Owner action on quotes, approvals, change orders, agreements as documents, deposits, invoices, payments, receivables, commissions, the price book, customer documents and sending, exports, "unknown" values and "only measured values reach the customer" becomes a warning that names the rule and what is missing, with Acknowledge recorded in the job's history, and then proceeds. Brief: [docs/briefs/gates2-documents-money.md](../briefs/gates2-documents-money.md). |
| Approved | Carson DeYoung, 2026-12-16: "For legal things I want an acknowledge button but nevers stops you. Only warns with acknowledge" and "I want that for the entire rooftec app as well. Nothing for the owner should be blocked". The coordinator started this lane the same day with three recommended exceptions Carson may override: sign-in security stays; signed or accepted versions are never overwritten (an edit makes a new version in one step instead of being refused); a truly impossible action warns with what to add. Carson confirmed them the same day: "Keep the exceptions". |
| Tier | L (money). Mission skill with the advisor's plan, strike and done gates. Plan gate: taken 2026-12-16 before any code (this record is its output). |
| Goal | The Owner is never stopped by a document or money rule; unknown stays unknown and prints "unknown"; draft or illustrative values print labelled "estimate, not measured"; accepted and executed versions stay immutable; every acknowledgement is in the audit trail. |
| Branch | `claude/gates2-documents-money` (this inventory, PR 1), then one branch per area (below). |
| Migration block | 350-359, only where a database trigger refuses (see "Database" below). |
| Effort | Not measured |
| Wall clock | Not measured |
| Provider wait, user wait | Not measured |
| Cost | $0 new spend. CI billed minutes: not measured. |

## Classes

Each stop point below has one class.

- **W, warn and Acknowledge.** A rule gate. It becomes a warning naming the rule and what is missing; the Owner presses Acknowledge, the acknowledgement goes into the job's history (audit), and the action proceeds.
- **V, one-step new version.** The record is accepted, executed, invoiced or superseded and never changes. The action is not refused: it makes the new version (or change order, or superseding schedule) in the same step, after the warning.
- **X, truly impossible.** There is nothing to act on (no document, no schedule, no customer, a character the PDF font cannot draw, arithmetic on an unknown contract total). It stays a stop, and the message says exactly what to add or correct. No number is ever made up.
- **K-I, integrity.** Concurrency, idempotency and hash checks (stale revision, head moved, key reused, snapshot changed, document mismatch, duplicate). They protect the Owner's own data from a lost update and are not rules; they stay.
- **K-S, state.** The action is already done or is meaningless in this state (approve an approved version, record an outcome twice). Stays.
- **K-R, role.** A role check the Owner always passes (owner_admin). Not a stop for the Owner; unchanged.
- **L1, legal 1 boundary.** A legal gate inside these files (consent, cancellation, notice, executed copy, Spanish wording). Legal 1 converts it; this lane does not touch it.
- **G3, gates 3 boundary.** Closeout belongs to gates 3. Listed so nothing is missed; this lane does not touch it.

## Inventory (2026-12-16, main at `9b993a2`)

Counts (table rows; a row may hold several lines): 89 rows. W 33 (2 of them in PR 2), V 8, X 19, mixed W and X 2, K-I 7, K-S 10, K-R 7, L1 2. Below the tables: agreements (all L1 or K), exports (nothing to convert) and closeout (G3, 15 lines). The Owner is stopped today by the 62 rows in W, V, X and mixed; after this lane only the 19 X rows (and the X half of the 2 mixed rows) stop, each naming what to add.

### Quotes and quote versions (`server/quotes.ts`)

| Where | Code | Class | Conversion |
|---|---|---|---|
| `server/quotes.ts:745` | option_limit (20 options) | W | Warn past 20; Acknowledge adds the option. A hard ceiling (open question 3) stays at the database's limit. |
| `server/quotes.ts:767`, `:770`, `:774` | forbidden (typed final price, cost overrides, change request pricing) | K-R | Owner passes. |
| `server/quotes.ts:786` | change_needs_accepted_root | X | "A change order goes on the accepted version's option: open that option." |
| `server/quotes.ts:823` | head_moved | K-I | |
| `server/quotes.ts:827` | version_limit (`MAX_VERSIONS` 100, `:110`) | W | Warn; Acknowledge continues the option. |
| `server/quotes.ts:830`; database `009_quote_versions.sql:302`, `014_deliveries_links_quote_guard.sql:645` | version_accepted on prepare | V | Preparing on an accepted head prepares a change-order version in the same step (warning names the accepted version). |
| `server/quotes.ts:881` | total_unknown on a change | W | Records the change with an unknown total; its document prints "unknown". Needs PR 2. |
| `server/quotes.ts:886` | lines_mismatch | W | Warn with both sums; Acknowledge records it. The document prints the lines and the total as typed, each labelled. |
| `server/quotes.ts:1099`, `:1180`, `:1202`, `:1355`, `:1399` | forbidden | K-R | Owner passes (`:1202` Owner voids instead). |
| `server/quotes.ts:1100` | not_draft (approve) | K-S | |
| `server/quotes.ts:1101` | superseded (approve) | W | Warn "a newer version exists"; Acknowledge approves this one. |
| `server/quotes.ts:1104`; database `009:350`, `014:696` | version_accepted (approve) | V | Offers the change-order path in one step. |
| `server/quotes.ts:1108`, `:1269` | snapshot_changed, document_mismatch | K-I | |
| `server/quotes.ts:1112-1118`; database `009_quote_versions.sql:360`, `014_deliveries_links_quote_guard.sql:706` | total_unknown (approve) | W | Approve with an unknown total; the customer PDF prints "Total: unknown" and each estimated line "estimate, not measured". Needs PR 2 and a 350-block migration. |
| `server/quotes.ts:1135-1142` | unprintable_text | X | Names each field and where to correct it (already does). |
| `server/quotes.ts:1181` | already_accepted (return or void) | V | An accepted version never changes; the warning offers "Start a change order" in one step. |
| `server/quotes.ts:1182`, `:1183`, `:1203`, `:1204` | not_draft, not_voidable, not_withdrawable | K-S | |
| `server/quotes.ts:1256` | already_accepted (accept) | K-S | |
| `server/quotes.ts:1257`; database `009:350`, `014:696` | another_version_accepted (CG3) | V | One step: the new acceptance goes as a change order on the accepted version. |
| database `009_quote_versions.sql:382`, `014_deliveries_links_quote_guard.sql:745` | validity_unknown (accept; CLK-10 unset) | W | Accept with the valid-until "unknown"; Acknowledge recorded. |
| `server/quotes.ts:1367`, `:1369` | not_quote; no customer document yet | X | "Approve the version first; then attach its signed copy." |
| `server/quotes.ts:1368` | version_closed (signed copy on a withdrawn or voided version) | W | Warn; Acknowledge attaches it. |
| `app/components/quote/view.ts:192` | approve hidden while the total is unknown | W | Approve shows the warning and Acknowledge. |
| `app/components/quote/view.ts:108`, `:195` | unprintable advice | X | Unchanged. |
| `app/pages/project/quote/Quote.tsx:589-590` | Approve does nothing until price and until-day are confirmed | W | The confirm boxes become the warning: an unticked box shows its sentence and Acknowledge. |
| `app/pages/project/quote/Quote.tsx:230-251` | electronic send without a link day | X | "Enter the last day the link works." (a link needs an end day). |
| `app/pages/project/quote/Quote.tsx:84`, `:124` | reason, signed file choice | K-S | Input, not a rule. |
| `packages/domain/src/quote-document.ts:93` | amount of zero or less never prints | W (PR 2) | The document type carries "unknown" for an unknown amount; zero still never prints as a price. |

### Change orders and change requests

| Where | Code | Class | Conversion |
|---|---|---|---|
| `server/change-orders.ts:92`, `:190`, `:355` | change_needs_executed_agreement | X | "A change order changes an executed agreement: execute the agreement first." Executing belongs to legal 1. |
| `server/change-orders.ts:195`, `:348` | change_order_missing, document_mismatch | K-I | |
| `server/change-orders.ts:223`, `:233` | unprintable_text | X | |
| `server/change-orders.ts:335` | already_accepted | K-S | |
| `server/change-orders.ts:337` | job_closed | W | Warn "the job is closed"; Acknowledge accepts the change. |
| `server/change-orders.ts:341` | another_version_accepted | V | As quotes `:1257`. |
| `server/change-orders.ts:343` | change_evidence_missing (no signed change order) | W | Warn "no signed copy is on file"; Acknowledge accepts and records that none was on file. |
| `server/change-orders.ts:470` | change_closed (returned file on a draft change) | W | |
| `server/change-requests.ts:153-156`, `:272`, `:289` | change_request_closed, change_request_kind, change_needs_accepted_root | K-S | The request's own state. |
| `app/pages/project/production/co-apply.ts:27`, `:31`, `:68`, `:81`; `co-apply-save.ts:4`, `:13` (D113.10, "Apply stays off") | Apply always off: "Practice copy" and "Upload the signed form first." | W | Apply turns on. Its reasons become the warning; Acknowledge applies. Carson's 2026-12-16 quotes are the dated decision D113.10 waited for. Resting pixels: listed in the PR. |
| `packages/domain/src/change-order-document.ts:84`, `:92-93`, `:103`, `:120` | required_fields, totals more than zero, lines_mismatch, internal_figure | W (PR 2) | Print "unknown" and labels instead of refusing; `:52-60` (empty or unprintable text) stays X. |

### Payments, deposits, invoices, receivables

| Where | Code | Class | Conversion |
|---|---|---|---|
| `server/payments.ts:221`, `:356` | schedule_moved, conflict | K-I | |
| `server/payments.ts:481`, `:503` | forbidden | K-R | |
| `server/payment-ledger.ts:160` | not_executed (schedule) | W | Warn "the agreement is not executed"; Acknowledge enters the schedule. |
| `server/payment-ledger.ts:177`; `server/payment-inbound.ts:206` | deposit_over_cap (MNY-7) | W | Warn with the cap; Acknowledge records the deposit. MNY-7 says counsel checks the deposit against the cancellation window, so legal 1 is told (open question 4). |
| `server/payment-ledger.ts:185` | schedule_invoiced | V | A new schedule supersedes the invoiced one in one step; the invoices stay as issued. |
| database `016_payment_schedule.sql:37` | contract_cents not null, more than zero | X | "The contract total is unknown, so an installment schedule cannot be worked out: set the total first." No amount is made up (open question 1). |
| `server/payment-documents.ts:214` | internal word or constant ID would print | W | Warn naming the word; Acknowledge prints it as typed. |
| `server/payment-documents.ts:229`, `:240`, `:255`, `:283` | required_fields (legal name and address, customer name, property address) | W | Warn; Acknowledge prints "unknown" in each missing field. |
| `server/payment-documents.ts:419`, `:467` | not_executed (invoice, credit memo) | W | |
| `server/payment-documents.ts:421`, `:426`, `:530` | no_schedule | X | "Enter the installment schedule first." |
| `server/payment-documents.ts:424` | already_invoiced | W | Warn naming the existing invoice; Acknowledge writes a second one. |
| `server/payment-documents.ts:431` | nothing_due | X | The installment is paid; an invoice would print zero, which a customer document never prints. |
| `server/payment-documents.ts:466` | not_invoice | X | |
| `server/payment-documents.ts:471`, `:477` | exceeds_due (credits) | W | |
| `server/payment-inbound.ts:151` | not_executed (record a payment) | W | |
| `server/payment-inbound.ts:155` | no_schedule | X | |
| `server/payment-inbound.ts:167`, `:174` | required_fields (receipt) | W | The payment is recorded; its receipt prints "unknown" in each missing field. |
| `server/payment-inbound.ts:269` | event_reused | K-I | |
| `app/pages/project/payments/bag.ts:448-451` | invoices need a schedule (X); cancelled agreement (W) | X / W | |
| `app/components/payments/payments-view.ts:217-230`, `:274` | Resume refused (conflict K-I; required_fields W; wrong_related_kind X) | mixed | |

### Commissions

| Where | Code | Class | Conversion |
|---|---|---|---|
| `server/commission.ts:435` | not_your_job | K-R | |
| `server/commission.ts:476` | amount_unknown (approve) | W | Approve with the amount "unknown"; it stays unknown. |
| `server/commission.ts:476` (already_approved), `:487` (already_paid_out) | | K-S | |
| `server/commission.ts:487` | not_approved (pay out before approval) | W | |
| pay out with an unknown amount | | X | "The amount is unknown: nothing can be paid out." |
| `server/commission.ts:521` | start_day (rates starting on or before today) | W | Warn that executed jobs already met the old rates; Acknowledge saves. |
| `app/pages/project/payments/bag.ts:142`; `app/ui/generated/_pages/Project-Payments.tsx:206-209`, `:767-770` | Approve off while the amount is unknown | W | |

### Price book and custom prices

| Where | Code | Class | Conversion |
|---|---|---|---|
| `server/pricebook.ts:116`, `:152`, `:513`; `server/pricebook-import.ts:246` | forbidden | K-R | |
| `server/pricebook.ts:288`, `:401`, `:591`; `server/pricebook-import.ts:277` | duplicate SKU, race, event, fingerprint | K-I | |
| `server/pricebook.ts:292` | one active product per recipe line ("deactivate it first", Dec. 11) | V | Warn; Acknowledge deactivates the old product and adds the new one in one step. |
| `server/pricebook.ts:506` | no_price to restore | X | |
| custom prices (`server/rates.ts`, `server/settings.ts`) | none found | | |

### Sending customer documents (`server/deliveries.ts`, `server/review-request.ts`)

| Where | Code | Class | Conversion |
|---|---|---|---|
| `server/deliveries.ts:394`, `:616-617`, `:660`, `:667` | executed copy, consent, agreement state for signing and notices | L1 | |
| `server/deliveries.ts:406`, `:409` | message_too_long, unsendable_text | X | |
| `server/deliveries.ts:468`, `:524` | agreement_closed (money documents, change order on a non-executed agreement) | W | |
| `server/deliveries.ts:475`, `:544`, `:619`, `:671` | no_document | X | |
| `server/deliveries.ts:525`, `:612`; database `014:267` | version_closed (send a draft) | V | The Owner approves and sends in one step after the warning (the document is made at approval). |
| `server/deliveries.ts:526`, `:613` | superseded | W | |
| `server/deliveries.ts:527`, `:614`, `:695`, `:713`; database `014:272`, `:373`, `:389`, `:415` | version_accepted | W | Warn "another version is accepted"; Acknowledge sends. |
| `server/deliveries.ts:530`, `:608` | not a change version, change not a quote | X | |
| `server/deliveries.ts:534`, `:536` | contract_version_moved, document_moved | K-I | Hand over the current one. |
| `server/deliveries.ts:567`, `:611` | handover-only role | K-R | |
| `server/deliveries.ts:693`, `:796`, `:798`, `:829` | not_draft, outcome_recorded, not_handed, already_revoked | K-S | |
| `server/deliveries.ts:710` | not_reviewed (reminder) | W | The Owner reviews and hands off in one step. |
| `server/deliveries.ts:731`, `:732` | unsafe_recipient, no_link_expiry | X | |
| `server/review-request.ts:48` | not_your_job | K-R | |
| `server/review-request.ts:69`, `:109` | no_customer, no_review_request | X | |
| `server/review-request.ts:83-85` | opted_out, stopped, no_consent | L1 | Texting consent is a legal gate. |
| `server/review-request.ts:112` | result_set | K-S | |
| `server/public-links.ts` (all) | the customer's own actions | K-S | Not the Owner's action. |

### Agreements as documents

`server/agreements.ts` and `server/agreement-pdf.ts`: every refusal there is a legal gate (execution, signatures, cancellation, notice, rules pack, Spanish wording) or a state or integrity check. All L1 or K. Database `013_agreements.sql:391`, `:398` (an agreement from a closed or superseded version) are L1.

### Exports

`server/project-export.ts:85` (K-R) and the CPA and list exports (`app/pages/reports/ReportsPage.tsx:306`, `:314`, disabled only while busy) hold no content gate. `server/export.ts` refuses only unknown parts (K-I). Nothing to convert.

### Closeout documents (gates 3)

`server/closeout-documents.ts:74`, `:160`, `:163`, `:167`, `:169`, `:208`, `:225`, `:252`, `:257`, `:263`, `:276`, `:297`, `:300`, `:303`, `:323`: G3. The same W conversions (print "unknown", labor years unset) apply; gates 3 owns the file.

## Plan (pull requests by area)

1. **PR 1, this record.** Inventory, brief, open items, change note. Documents only.
2. **PR 2, documents print "unknown" (pure domain).** `quote-document.ts`, `change-order-document.ts`, the payment-document builders: an unknown amount or field prints "unknown"; a draft or illustrative value prints "estimate, not measured". Golden values unchanged where everything is known. No dependence on legal 1.
3. **PR 3, quotes and approvals.** Server routes plus a 350-block migration for the `total_unknown` and `validity_unknown` triggers, the UI warnings. On legal 1's block.
4. **PR 4, change orders and Apply.**
5. **PR 5, payments, deposits, invoices, commissions.**
6. **PR 6, sending and the price book.**
7. A final small PR updates CURRENT_STATE.md.

PRs 3 to 6 wait for legal 1's shared "warn + Acknowledge" block (UI component, server helper recording the acknowledgement in the audit, API shape, and the way the acknowledgement reaches a database trigger). Not on main or in an open PR at 2026-12-16 (checked `git ls-remote` and the open pull requests: #225, #295, #298, #300). A PR built on an unmerged block is titled "HOLD".

## Database

Triggers that refuse and that the W and V rows need relaxed for an acknowledged Owner action: `009_quote_versions.sql:302`, `:350`, `:360`, `:382`; `014_deliveries_links_quote_guard.sql:267`, `:272`, `:373`, `:389`, `:415`, `:645`, `:696`, `:706`, `:745`. Kept: `009:312` and `014:655` (an accepted version never changes, invariant 2) and `009:519` (the customer document is rendered once).

## Checks and defects

- PR 1 is documents only: `npm run secrets:check` and the CI document steps.
- Later PRs add their checks here.

## Exit lines

None touched by PR 1. Each later PR records the invariant lines it changes (invariants 2, 3 and 6; R8).

## PR 3a, quotes (2026-12-16)

- Branch `claude/gates2-quotes`; migration 350. Change note: [2026-12-16-gates2-quotes.md](../changes/2026-12-16-gates2-quotes.md).
- Converted: `server/quotes.ts` approve `total_unknown` (and database `009`/`014` guard, `approval_fields` check), approve `superseded`, `option_limit`, `version_limit`, signed copy on a closed version (`quote_signed_copy_guard`).
- Local checks (builder, PostgreSQL 16 with PostGIS):
  - `npm run typecheck`: clean.
  - `npm test`: 373 files passed, 1 skipped; 6489 tests passed.
  - Integration: 111 quote, agreement, payment, change-order and sample files (1343 tests). The failures were two flipped tests, since fixed and re-run (`t12-schema` 21 of 21, `t12-fx06` pass), and `t14-work-day`, which fails on local role grants and is not touched.
  - `npm run secrets:check`: clean. `npm run words:check`: clean.
  - Golden pins after keeping FX06 byte-identical: 195 passed.
- Not run locally: Playwright and the pixel gate (CI).
- Defect found and fixed: the first version of the change edited the signed FX06 fixture, which the golden pin tests refuse. Reverted, and the test now reads the signed value as the warning's rule.

## Lane result (2026-12-16)

| PR | What | State |
|---|---|---|
| 301 | Inventory, brief, open items | merged |
| 304 | Customer documents print "not set" for an acknowledged missing value (domain) | merged |
| 310 | Quote approval: unknown total, superseded, option and version limits, signed copy on a closed version (migration 350) | merged |
| 314 | Change orders: no signed copy, closed job, returned file on a draft; Apply on (migration 351) | merged |
| 323 | Payments, deposits, invoices, credit memos, receipts, commissions (migrations 352 to 354) | merged |
| 325 | Sending and the price book (migration 355) | merged |
| 330 | Accept with unknown validity; prepare on an accepted version as a change order (migration 356) | ready, CI green |

- **What the Owner can now do.** The W and V rows of the inventory warn with Acknowledge and then proceed, except the rows listed under "Shipped differently" below. The acknowledgement is recorded in `warning_ack` and shown in the job's History. The X rows still stop, each saying what to add.

### Shipped differently from the inventory

Kept as stops, each with a sentence saying what to do:
- `server/quotes.ts:881`: a change whose new total is unknown. It also answers `contract_total_unknown` when the contract total is unknown.
- `server/quotes.ts:886`: `lines_mismatch`. The stored change order's decoder refuses lines that do not add up, so allowing them would store a document that cannot be read back.
- `server/quotes.ts:1181`: return or void of an accepted version. Accepted versions never change, and the edit path is a change order (#330).
- `server/quotes.ts:1104` and `:1257`, `server/change-orders.ts:341`: approving or accepting a second version while one is accepted (CG3). The sentence says to start a change order on the accepted version (#330).
- `server/payment-documents.ts:214`: an internal word or constant ID on a customer document (R8, the database backstop).
- `server/payment-documents.ts:477`: credits past the installments invoiced through the invoice. Allowing them makes the ledger summary throw; that needs a money-domain change (#323).
- `server/payment-ledger.ts:160` on a never-executed agreement: there is no contract to schedule. A cancelled agreement warns (#323).
- `server/deliveries.ts:525`, `:612`: sending a draft version says "Approve this version first", because the document is made at approval (#325).

The server warns, but the screen has no Acknowledge yet, so the Owner is still stopped on the screen:
- commission Approve and Pay out: the generated card's button is always off;
- per-row Approve and Hand off on the Payments and Quote pages;
- adding an option past 20: the pilot screens show option 1 only.

Built but not wired or not tested:
- `buildChangeOrder`'s `total_unknown` and `required_fields` acknowledgements (#304) have no caller: `server/change-orders.ts:213` passes none, and the server refuses `contract_total_unknown` first. The payment documents' `required_fields` acknowledgement is wired (#323).
- `quote.version_limit` has no test.

Not built: an "estimate, not measured" label on customer documents. R8 keeps draft and inferred values off every customer document (`packages/domain/src/labels.ts:43`). A quote whose values are draft has an unknown total, which approves after Acknowledge and prints "not set". Choice for Carson.

### Migration order
Production applies migrations in merge order, and CI applies them in name order on a fresh database. On the local PostgreSQL 16, both orders were replayed (name order; and main's merge order, 310 to 355, then 356). Every function, constraint and index is identical except `canvass_event_guard`: legal 1's migration 370 reached main after the merge-order list was taken, so that replay never applied it. Every guard that 350 to 356 patch is identical in both orders.
- **Money.** Every amount is computed as before, and unknown stays unknown: a document prints "not set". The accrual export counts one invoice per installment.
- **Kept.** Accepted versions are immutable (the change-order path is one step), arithmetic on an unknown contract total stops ("set the total first"), and the concurrency, idempotency and role checks stay.
- **Checks.** Each PR's change note lists its local runs and the flipped tests. CI was green on every PR's head before it was marked ready (16 jobs, including the pixel gate and the canvas checks).
- **Reviews.** Every PR had a review. Blockers found and fixed:
  - #310: a job whose contract total was unknown broke the read pages;
  - #323: the credit-memo acknowledgement looked under the wrong subject, and a second invoice was counted twice in the accrual export.
- **Defects of the lane itself.** A `node_modules` symlink from a worktree was committed with #314. main removed it (661d6fb) before this lane's own fix PR (#322, closed as redundant). The `.gitignore` line now matches a link too.
- **Open for Carson and other lanes:** the rows under "Shipped differently", and:
  - executing an agreement on a version with unset validity (legal 1, `executeCheck`; its message should say "record acceptance first");
  - a certificate or warranty on an agreement that is not executed (gates 3, closeout).
- **Exit lines.** Invariants 2 and 6 and the rules in `c-asphalt.md` now say "warns with Acknowledge for the Owner". The acceptance-pack line FX06 is recorded as passed in CI; its signed fixture is unchanged.
