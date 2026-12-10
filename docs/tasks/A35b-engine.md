# Task record: A35b engine (a store receipt's totals on a material order)

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | Part 1 of A35b: the receipts engine behind the Costs tab's receipt sheet, and the A35a Confirm-delivery file fix for the General contractor. |
| Approved | Carson DeYoung: working through the plan's tasks in order (2026-11-06). The materials lane was authorized through the coordinator (2026-12-10). |
| Brief | [docs/briefs/a35b-materials-tabs.md](../briefs/a35b-materials-tabs.md); change note [docs/changes/2026-12-10-a35b-engine.md](../changes/2026-12-10-a35b-engine.md) |
| Branch | `claude/a35b-engine`, from main (not pushed) |
| Migration | 123 |
| Files | `db/migrations/123_material_receipt.sql`, `server/materials.ts`, `server/export.ts`, `docs/spec/data-model.md`, `app/pages/project/materials/` (`sheets.ts`, `save.ts`, `Materials.tsx`, `actions.ts`), `tests/integration/a35b-engine.test.ts`, `tests/integration/a15-sweeps.test.ts` (one entry), `tests/integration/t9-export-restore.test.ts`, `tests/unit/a35a-materials-save.test.ts` |
| Tier | L (money, roles, one migration) |
| Effort, wall clock, provider wait, user wait | Not measured |
| Cost | $0: no paid service, no package added, no outside call |

## Checks

| Check | Result |
|---|---|
| `npm run typecheck` | passed |
| `npm test` | 232 files passed, 1 skipped; 4,180 tests passed, 5 skipped, 1 todo. One early run showed 1 failed test; the file was not recorded, and three later full runs were clean. **Unexplained:** not diagnosed, not reproduced |
| `words:check`, `secrets:check` | passed (5,013 keys in English and Español; 2,156 files) |
| Database suite, local PostgreSQL 16 | 14 files, 273 of 273 tests: a35b-engine (10), a35-materials, a35-order-settings, a15-sweeps, a15b-commission, t15-closeout-sql, t15-closeout-api, t9-export-restore, a11-purchase-lien-costs, t15-schema, t15-tenancy-roles, a12b-roundtrip, t15-materials-sql, t15-materials-api |

`tests/integration/a35b-engine.test.ts` covers: the hold (route and database, Jaran and the Owner; nothing written); Sales, the Project manager and Crew refused in the route (403) and the database, with Owner and Jaran let through by the database as a control; the sum check and the refusals of a zero subtotal or total, a missing amount and a bad rebate or day, in the route and (sum, subtotal) in the database; a receipt after a typed committed entry on another line, and after two more typed entries (a hand-typed `materials` addition and another line), leaves one effective committed figure equal to its total, with `jobDirectCosts` counting it once and the replaced entries corrected by $0 no-charge entries; the database refuses a receipt whose entry has the wrong total, order, state or kind (`receipt_entry_mismatch`; the line is not checked); a receipt after a typed committed entry corrects it, a second receipt corrects the first (counted is the latest, the rebate never counts), for Jaran and the Owner; `receipts` in the answer for the Owner and Jaran and absent for Sales, the Project manager and Crew; `jobDirectCosts` unknown on a bought order with no entry and known after a receipt; replay 200 and `key_reused` 409; invoice, credit and payment write no cost entry; a document of another project refused and one of its own kept; Jaran refused `receipt`, `return_photo` and `delivery_photo` uploads (403) and his `returned` with an Owner-filed `return_photo` is 201. The unit tests prove the General contractor's files: none filed or named on Confirm delivery, Record delivery or a wrong delivery, the refusal text for each slot in both languages, a wrong delivery recorded without a photo for him, and the Owner unchanged.

## Limits

- The A15 General contractor sweep's world has no receipt, so its allowance (one exact-keys entry for `receipts` and its subtotal, tax, total, rebate and cost entry keys) was written from the red output for `.orders[0].receipts`; the nested keys are not exercised there.
- The Confirm sheet's file control is drawn by the generated frame for every role; it is inert for the General contractor and needs a re-pin to be absent. Playwright, pixel gate and canvas checks were not run here; judged by CI.
- The repository visibility check was run before the commit (see the session report).

## Done-gate additions (2026-12-10)

- Inputs the replace rule had not met, tested in `a35b-engine` (g3): (1) an `estimated` material entry typed on another line while the hold was on, then a receipt: **failed** (estimate plus receipt both counted, 40000 and 107000 at their furthest states); fixed, a receipt also replaces the order's effective estimated entries by $0 no-charge corrections. (2) a committed entry with an unknown amount, then a receipt: **held** (an unknown amount is not $0, so it is replaced and the order becomes known). (3) an order with no purchase event: a receipt is **allowed** (reading: a typed committed cost has never needed a purchase, and the receipt may be for material bought outside the app; recommended, dated 2026-12-10).
- `server/project-history.ts` maps `material_order_setting` (Field, "Order choice") and `material_receipt` (Money, "Receipt") as it does `material_event`, `cost_entry` and `supplier_cost_event`, in the labels and in the grandchild list the job export reads; test g4 checks the Owner's history and that no Money row reaches the General contractor. `server/project-export.ts` reads the same list; it has no table list of its own.
