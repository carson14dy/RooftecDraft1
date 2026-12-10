# Brief: A35b, the Materials screen, part 2 (Order and deliveries, Returns, Costs)

Project: Rooftec
Tier: L (money: supplier invoices, credits, payments, receipts, cost entries, margin; roles; one migration)
Skill stack: Feature build, screen port

## Goal
The last three tabs of `/projects/:id/materials` work on real data. The Owner and the General contractor (Jaran) can:
- record a delivery and a return, each with its photo;
- add a supplier invoice, credit or payment;
- enter a receipt's totals;
- record cost entries.

The Costs tab also shows the Permit fee line and, for the Owner only, the margin line. A35 is done when A35a and A35b both meet "screen done" (plan :1124).

## Why
Plan A35 (`docs/plan/rooftec-app-plan.md:1695-1712`). The A35a and A35b split is at :1701. A35a (PR 117) left these tabs read-only.

## Recon findings (2026-12-10)
- **Jaran's rights.**
  - Jaran holds `material.manage` (Materials "do") and `cost.record`. A35's tests prove his purchases, events and supplier costs.
  - Jaran cannot file `delivery_photo` or `return_photo`. `server/job-documents.ts:175` and guard `db/migrations/102_job_document_filers.sql:22-31` limit the older operational kinds to the Owner, an Admin and Crew.
  - Two consequences follow. (a) A35a's Confirm delivery with a file fails for Jaran (403). (b) Jaran cannot record a return, because `returned` requires `jobDocumentId` (`server/materials.ts:802`).
  - `permissions.md` dated line 6 (Carson, 2026-11-16) says: "The General contractor adds, captions, retakes and files photos only on a job assigned to him."
- **The design's receipt and cost sheets** (`pgRcptSave` :445, `pgCostSave` :456, the return branch of `pgActSave` :395) write local design state only.
  - Supplier invoices, credits and payments, cost entries and returns have engine routes.
  - A receipt's subtotal, tax, total and rebate have no engine record.
- **The margin line** (Owner only, `pgMarginOn`). The design draws no value. `realizedMargin` (`packages/domain/src/costs.ts:151`) exists, and is unknown while MNY-4 (the excise rate) is unset. The server sends nothing for it.

## Readings from source (plan gate round 1, 2026-12-10, coordinator read each line)
- **The Costs tab** (logic :285-309) draws four states side by side, never summed:
  - **Estimated:** the pick list extensions.
  - **Committed:** the latest receipt's total, with "subtotal, tax, rebate expected".
  - **Invoiced:** supplier invoices less credits.
  - **Paid:** supplier payments.

  Its rows list receipts, invoices, credits and payments. A credit names its invoice, and "a credit names its invoice; no supplier invoice yet" disables it. The receipt sheet (:445-455) takes subtotal, tax, total and rebate. The design has no cost-entry sheet.
- **The margin line** (`pgMarginOn = owner`) draws "Realized margin:" and the MNY-4 settings chip, the unset excise rate. It is not a computed value, so no server field is needed. It is gated to the Owner and an Admin (owner_admin) as in the design. The General contractor's access-table margin cell is "word", and the plan gives him no margin (permissions.md dated line 2).
- **Photos.**
  - The General contractor may file the W34 kind `other` on a job assigned to him. A return (`server/materials.ts:802`) accepts a document of any kind.
  - The dated lines give him "full use of a job's photos on the jobs assigned to it" (line 2) and photo filing (line 6), but no line names the operational kinds `delivery_photo` and `return_photo`. A28 kept those narrow.
  - **Build around:** his return photo and his delivery-confirmation photo are filed as `other`; the Owner's and an Admin's as `return_photo` and `delivery_photo`. No role change.
  - **Open for Carson:** may the General contractor file the delivery and return photo kinds?
  - PR 101's test used an Owner-inserted document for Jaran's return, so his filing was never covered.
- **A35a defect on main.** `app/pages/project/materials/actions.ts:270` uploads Jaran's Confirm-delivery file as `delivery_photo`, which returns 403. It is fixed in the first PR that lands (the kind by role, plus a test), and A35a's brief and record are corrected.

## Plan gate round 2 settlements (coordinator read each source, 2026-12-10)
- **`cost_entry` rules** (030:286-326; `packages/domain/src/costs.ts` `resolveCorrections` and `lineOf`):
  - Entries in the same state on the same line (lineKey and order) add up.
  - A line counts at its furthest state.
  - A correction (`correctsId`, one per entry) supersedes the entry it names.
- **Fold rule (final).** Only a receipt writes a job cost, and it does so as the order's `committed` entry (lineKey `materials`, `materialOrderId`), for its total.
  - A receipt replaces what the order already counts (reading 2026-12-10, review): it corrects the order's newest effective committed entry through `correctsId` (on that entry's own line), and every other effective committed or estimated entry naming the order by a known $0 no-charge correction in its own state and line. So the order has one cost, the latest receipt's total, and the latest counts, as in the design ("latest receipt"), and nothing double counts.
  - Supplier invoices, credits and payments stay on the supplier ledger only, as today. They feed the tab's Invoiced and Paid states and write no cost entry.
  - A11's rule (a bought or invoiced order needs a cost entry naming it) is unchanged.
  - Open for Carson: should a supplier invoice also count as the order's job cost? Recommendation: no automatic cover. A part invoice as the furthest state would undercount, and an automatic entry beside a typed one would add up.
- **The receipt sheet** (logic :445-455) requires subtotal, tax (zero allowed) and total; the rebate is optional (zero allowed). The total must equal subtotal plus tax. So a receipt's three amounts are always known: no unknown amounts and no reason column. The rebate is nullable, an expected figure that never counts.
- **Files.**
  - A store receipt has its own kind, `receipt` (`server/job-documents.ts:28`). The Owner or an Admin and Crew file it. The General contractor opens it through `photo.read` but does not add it, so the receipt photo control is absent for him (open item, the `receipt` kind, not `supplier_file`).
  - An `other` file opens for the Project manager and for Sales on their own job. A return slip may show prices, so Jaran's return photo is NOT routed through `other`.
  - Jaran cannot file `return_photo`. The returns control is absent for him on the page until Carson answers whether he may file return and delivery photos. The plan's "Jaran records returns" is met in the engine only: the route accepts his `returned` event with a document an Owner, Admin or Crew member filed, as PR 101's test shows.
- **A35a defect.** Jaran's Confirm-delivery file uploads as `delivery_photo`, which returns 403. The file is optional, so E1 removes the file control for the General contractor. Confirm without a file works. A35a's record is corrected.
- **Last material delivery.** A35a's live text reads "Last material delivery recorded: <day>" from the newest `delivered` event. It no longer claims the lien deadline, so that is correct as it stands.
- **The margin chip.** The live chip comes from `app/kit/SettingChip.ts` (MNY-4).

## Two pull requests
1. **A35b engine** (`claude/a35b-engine`, from main; its own done gate):
   - **Migration `123_material_receipt.sql`.** An append-only `material_receipt` table holds the company, the order, `subtotal_cents` (above 0), `tax_cents` (0 or more), `total_cents` (above 0), `rebate_cents` (null or 0 or more), `occurred_on`, an optional `job_document_id`, `cost_entry_id`, and who and when.
     - Checks: subtotal plus tax equals total.
     - The guard admits the Owner or an Admin and the General contractor. The order hold applies, as for invoices.
     - RLS, audit and export.
   - **`POST /material-orders/:id/receipts`** writes, in one transaction and replay-safe:
     - a `committed` cost entry for the total that replaces the order's other effective committed and estimated entries (see the fold rule);
     - the receipt row.
   - **GET** adds `receipts`. Its money goes only to `purchase.read`.
   - **A15 sweep:** one named General-contractor allowance for the exact receipt keys.
   - **The A35a fix:** no Confirm-delivery file control for the General contractor.
   - **Tests** in `tests/integration/a35b-engine.test.ts`:
     - roles in the route and the database;
     - the hold;
     - the sum check;
     - replay;
     - the committed entry, and a second receipt correcting it (the latest counts);
     - a receipt after a typed committed entry corrects it;
     - `jobDirectCosts` known after a receipt;
     - invoices and payments write no cost entry;
     - Jaran's `returned` with an Owner-filed photo.
   - **Check:** `npm run typecheck && npm test`, plus the database tests a35b-engine, a35-materials, a35-order-settings, a15-sweeps, a15b-commission, the closeout test, t9-export-restore and a11-purchase-lien-costs.
2. **A35b screen** (`claude/a35b-materials-tabs`, after PR 1 is on main):
   - **Order and deliveries:** Record delivery and the receipt photo. The photo is a `supplier_file`, Owner or Admin only; the control is absent for Jaran.
   - **Returns:** PG-ACT return, with units up to returnable and the photo required (kind by role).
   - **Costs:**
     - PG-COST invoice, credit and payment (the credit names its invoice and never passes what is left on it);
     - PG-RCPT receipt totals;
     - the four states from the fold rule;
     - the Permit fee line;
     - the margin chip line for the Owner and an Admin.
   - **Tests:** extend the A35a unit, parity and e2e tests, remove the A35b parity exclusions, and record "screen done", including "no design logic left in `app/ui/legacy/`".

## Handlers (A35b rows)
| Design action | Who (design) | Fields | Route |
|---|---|---|---|
| Record delivery P-73 `pgRecGo` (deliveries tab) | Owner, GC | units per line, day | events `delivered`, with no `receivedAs` |
| Receipt photo `pgRcFile`, `pgRcCam` | Owner, GC | file | job-documents `receipt` (Owner or Admin; absent for GC, open item) |
| Return, PG-ACT `return` `pgRetGo` | Owner, GC | line, units up to returnable, photo, note | job-documents `return_photo` (Owner or Admin), then events `returned` with `jobDocumentId`; absent for GC until Carson answers |
| Receipt totals, PG-RCPT `pgRcptGo` | Owner, GC | subtotal, tax, total, rebate | new receipts route |
| Invoice, credit, payment, PG-COST | Owner, GC | amount, day, reference; credit: invoice and note | supplier-costs route (supplier ledger only) |
| Margin line | Owner, Admin | none | none (MNY-4 chip) |

## Tickets
| Ticket | Goal | Owned files | Check |
|---|---|---|---|
| E1 engine | Migration 123, the receipts route (the committed entry, the latest corrects), GET receipts, the sweep allowance, no Confirm file control for the GC, tests | `db/migrations/123_material_receipt.sql`, `server/materials.ts`, `server/export.ts`, `tests/integration/a35b-engine.test.ts`, `tests/integration/a15-sweeps.test.ts` (one entry), `tests/integration/t9-export-restore.test.ts` (lists), `app/pages/project/materials/` (Confirm-file control gate), `docs/spec/data-model.md` | `npm run typecheck && npm test` plus the database tests a35b-engine, a35-materials, a35-order-settings, a15-sweeps, t9-export-restore, a11-purchase-lien-costs |
| S1 screen | The three tabs' actions | `app/pages/project/materials/*`, the A35a and A35b unit tests and e2e, the words | typecheck, `npm test`, `words:check`, `port:check`, build and `draft:check:prod`, the e2e spec |
| R records | Change notes, task records, CURRENT_STATE, open items; A35a's brief and record corrected | docs | `npm test` |

## Constraints
- Unknown is never zero.
- Money math only in `packages/domain`.
- Migrations only 120 to 129; this is 123.
- No new dependencies.
- No sample data in production.
- Fixtures synthetic.
- Local tests before each push, with pushes batched. Merges follow the coordinator's rules: main's CI idle, and green and clean on the head.

## Open questions (recommended option, 2026-12-10)
- Jaran's return and delivery photos wait for Carson. Routing them through `other` would expose prices to the Project manager and Sales.
- A receipt is the order's committed cost with its breakdown, and the rebate is an expected figure, never counted. Invoices, credits and payments stay on the supplier ledger. Whether an invoice counts as the order's job cost is for Carson.
- The margin line is the MNY-4 chip for the Owner and an Admin; it has no server value.
- Receipt files stay Owner/Admin (`supplier_file`); open for Carson.
