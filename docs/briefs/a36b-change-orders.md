# Brief: A36b, change orders and the hidden condition (Production)

Project: Rooftec
Tier: L (money, versions, approvals, a migration, a new permission)
Skill stack: Feature build, screen port

## Goal
On `/projects/:id/production`:
- the General contractor prepares a change's scope, quantities and costs and submits it, with no price;
- the Owner or an Admin prices it into a change-order version through the T15 prepare route, approves it, and applies it;
- the hidden condition found on the roof leads to that change.

## Why
- **The plan.** A36b is at `docs/plan/rooftec-app-plan.md:1714-1722`. Its record is "the change request"; its tests are on :1719; "screen done" is the bar.
- **Fixed points.**
  - Migration 026, the `change_order` guard, FX10 and the T15 change-order tests do not change.
  - A change order stays a practice copy (questions 35, 47). The send buttons show only on a change order that is not a practice copy, so today none show.
- **Go.** The lane prompt from the coordinator (2026-12-13) and CLAUDE.md's Authority section ("working through the plan's tasks in order without stopping", Carson 2026-11-06) are the go for this tier L plan. Nobody answers a plan-approval wait in this lane.

## Pull requests (one bounded task each; base `origin/main`)
1. **`claude/a36b-requests`: the record.** Contents:
   - migration `107_change_request.sql`;
   - `server/change-requests.ts`;
   - the `change.request` action;
   - the registries;
   - the sweep classification;
   - `tests/integration/a36b-change-requests.test.ts`.
2. **`claude/a36b-pricing`: pricing and the Approve sheet list.** Contents:
   - an optional `changeRequestId` on `POST /projects/:id/quote-versions`;
   - the P-84 changed-price list;
   - in-app notices;
   - `tests/integration/a36b-pricing.test.ts`.
3. **Screen PRs, cut by card** (each measured against 40,960 bytes of page logic):
   - `claude/a36b-changes`: the Change orders card (P-83, P-84, P-85, P-86, the impact tiles, the price sheet);
   - `claude/a36b-hidden`: the Hidden condition card and quick entry, and deleting `app/ui/legacy/Project-Production.logic.ts` through `tools/port/port.mjs` `REWRITTEN` (the A50b-B3b pattern).

   A separate P0 re-pin PR comes first only if the cards need holes the 2026-12-12 re-pin did not cut.

## PR 1 design
- **Migration 107.** It adds two tables, `change_request` and `change_request_event`, and no money column. Every table carries company_id, FORCE RLS with the `tenant` policy on `app_company_id()`, `append_only()`, no-truncate and `audit_row()`, the same set as 026:166-175.
- **`change_request` columns:**
  - id, company_id, project_id, root_version_id (the executed agreement's accepted version);
  - kind `scope | hidden_condition | credit`, reason (1 to 1000 characters), mid_install;
  - hidden_condition_id (nullable FK to `hidden_condition` (076); required when kind is hidden_condition, null otherwise);
  - lines jsonb: 1 to 50 of `{text, quantity, unit, costCents}`, where quantity and costCents may be null, meaning unknown and never 0;
  - created_by, created_at, idempotency_key (unique per company).
- **`change_request_event` columns:** id, company_id, change_request_id, kind `submitted | returned | withdrawn | priced`, reason (required for returned), version_id (required only for priced, and it must have a `change_order` row), actor, created_at.
- **The guard, in the database:**
  - the writer is an active `owner_admin`, or a `general_contractor` (the route holds him to the count rule);
  - the root has an executed agreement;
  - the first event is `submitted`, in the request's own transaction;
  - nothing follows `priced` or `withdrawn`; `returned` is final too (a new request is a new row);
  - at most one `priced` event per request.
- **The action.** `change.request` goes to owner_admin (all actions) and general_contractor in `server/authorize.ts`. It is not grantable to Sales, the Project manager or Crew. The General contractor's writes use `gcMayWriteJob` (the count rule, as A36a).
- **Routes.**
  - `POST /projects/:id/change-requests` (`change.request`) submits.
  - `GET /projects/:id/change-requests` reads; Owner/Admin, the General contractor, and readers with Production read.
  - `POST /change-requests/:id/return` takes a reason; Owner/Admin.
  - `POST /change-requests/:id/withdraw` is for the author or Owner/Admin.
- **The read.**
  - It never carries a customer price or a total. `price` reads `"unknown"` until priced.
  - When priced, the read names the version id and its state. The amount comes only from the change-order reads that already exist, never to the General contractor.
  - Line costs go only to a reader with `cost.read` or `purchase.read`. For others the line keeps text, quantity and unit, and the cost is withheld (not zero).
- **Registries:**
  - `server/export.ts` TABLES (next to `work_day_proposal`, :253);
  - `server/index-delete.ts:50`;
  - `server/project-history.ts:80`;
  - `tests/integration/a15-sweeps.test.ts` (`NOT_MONEY` :63, `TABLE` :135);
  - the t9 export list, `tests/integration/t9-export-restore.test.ts:205`;
  - the restore check's count (`server/reconcile.ts:167`) if it lists tables.

## PR 2 design
- **Pricing rides the prepare route.**
  - `changeOrder.changeRequestId` is optional on `POST /projects/:id/quote-versions`. When present, the actor must be Owner/Admin (the plain T15 path, open to the Estimator, is unchanged).
  - The request must be open: submitted and not returned, withdrawn or priced. Its kind and root must match the change.
  - The priced event naming the new version is written in the same transaction. A retry with the same idempotency key returns the same version and writes no second event.
  - With the id absent, the request fingerprint is byte-identical to today's, so FX10 and idempotency do not drift.
- **P-84.**
  - `GET /quote-versions/:id/changed-prices` (`changeorder.approve`) lists every price on the version that differs from its default: the default's ID (PRC-1, PRC-2, LAB-1 to LAB-4 per `rateOrigins`, `server/quotes.ts:831`), the price used, who changed it and when.
  - For an approver without `cost.read`, a changed cost is listed without its amount. The decision of which entries are costs, and their hiding, is a pure function in `packages/domain`, unit-tested, since today only owner_admin holds `changeorder.approve`.
  - When none differs, the list is empty and the sheet reads "Every price on this version is a default." (1.4c part 7).
- **Notices** (in-app bell, `server/notifications.ts`, none with an amount, never to the actor):
  - `change_request_submitted` to the Owner and Admins;
  - `change_request_returned` to the author;
  - `change_request_priced` to the author.

## Screen design (PRs 3 and 4)
Today the design writes to the local story (`pgPut`). The page instead calls these routes, and the design's role list gives way to the plan's where they differ.

| Design action (legacy logic line) | Who | Route | PR |
|---|---|---|---|
| Lineage list and card (`pgCoVals`, :407) | Owner/Admin see amounts; others see scope only ("Scope change. No amounts are shown here.") | `GET /projects/:id/change-orders` (`payment.read`) for amounts; `GET /projects/:id/change-requests` for requests | 3 |
| Start a change order, PG-83 (:127, :134) | The General contractor (on a job he may write) and the Owner/Admin. Sales and the Project manager do not see the control (plan :1719; the design's wider list gives way, dated reading 2026-12-13) | `POST /projects/:id/change-requests`: scope, quantities and costs, no price | 3 |
| Customer price, PG-PR (:160) | Owner/Admin | `POST /projects/:id/quote-versions` with `changeOrder.changeRequestId` and line amounts | 3 |
| Approve, P-84, with the changed-price list and the valid-until date (CLK-10, 30 days) | Owner/Admin | `GET /quote-versions/:id/changed-prices`, then `POST /quote-versions/:id/approve` | 3 |
| Return, P-41 (:443) | Owner/Admin | an unpriced request: `POST /change-requests/:id/return`; a version: `POST /quote-versions/:id/return` | 3 |
| Withdraw a request | the author or Owner/Admin | `POST /change-requests/:id/withdraw` | 3 |
| Upload the signed form, PG-85 (:168) | Owner/Admin | `POST /quote-versions/:id/change-return-files` | 4 |
| Apply, PG-86 (:175) | Owner/Admin | drawn and always off on a practice copy: its block list starts "Practice copy: it changes nothing until a real change order is allowed." (plan :1722, questions 35 and 47; corrected 2026-12-13 after review). A dated decision from Carson would wire it to `POST /quote-versions/:id/accept` | 4 |
| Impact tiles (:455) | readers | the newest applied change order. Materials, crew and readiness read real records or say "Check the order against change order vN"; no hard-coded design literal | 4 |
| Hidden condition card and quick entry, PG-HC (:184, :232-236) | Owner/Admin; the General contractor on an assigned job | `POST /projects/:id/inspection/hidden-condition` (`hidden.report`) and `GET /projects/:id/inspection` | 4 |

- **The practice copy** stays as the design prints it: "Practice copy. This is not a change order and binds no one." The two cancel-right conditions read "unknown, set by counsel". No send button is offered on a practice copy.
- **Price text.** Every price the page shows comes from the server. An unpriced request reads "unknown". A hidden condition reads "Hidden-condition prices are unknown (PRC-10), so this needs a change order."
- **Code layout.** New code goes in new files under `app/pages/project/production/` (for example `co-data.ts`, `co-bag.ts`, `co-save.ts`, `hc-bag.ts`). `bag.ts` is already 42,736 bytes, so its stubs at :407-410 only call into them.
- **The legacy file.** PR 4 deletes `app/ui/legacy/Project-Production.logic.ts` and adds `Project-Production: "A36b"` to `REWRITTEN` in `tools/port/port.mjs:344`. It also updates `tests/unit/rewritten-logic.ts`, `port-isolation.test.ts:35`, `visual-gate.test.ts:410` and `repin-text-nodes.test.ts:137`, as A50b-B3b did.
- **Pixel rules** are those of A36a (PR 95): design CSS frozen, a same-Chromium before and after, and the pixel gate and canvas checks green on the same head.

## Constraints
- **Unknown is not zero.** No default fills a missing quantity or cost. The hidden-condition decking price and the pre-authorized cap (PRC-10, C14) stay unset. Nothing derives a price from a hidden condition.
- **Byte-identity, as a command:**
  `git diff --exit-code origin/main -- db/migrations/026_change_orders.sql fixtures/golden/fx10-change-order.json tests/integration/t15-change-order-api.test.ts tests/integration/t15-change-order-sql.test.ts`
- **Migrations, dependencies, data.** Migrations from 107 to 109 only. No new dependency. Synthetic data only.
- **Records.** Each PR has `docs/changes/2026-12-13-a36b-<part>.md`, `docs/tasks/A36b-<part>.md` and a CURRENT_STATE line. Three full review rounds (CURRENT_STATE :346).

## Acceptance checks (the plan's tests, line :1719, each to a test)
| Plan sentence | Test | PR |
|---|---|---|
| FX10 | `tests/unit/a12b-golden-pins.test.ts`, the t15 change-order suites, unchanged and passing | 1, 2 |
| A change request holds no customer price and no total; price reads unknown, never zero, until priced | a36b-change-requests: "read carries no price or total" | 1 |
| Refused without the executed agreement of its root | a36b-change-requests: route 409 and the database guard | 1 |
| Cannot be changed or deleted, only followed by an event | a36b-change-requests: update, delete and truncate refused; event order | 1 |
| Sales, a Project manager and Crew cannot write one | a36b-change-requests: per role 403, and the database guard | 1 |
| The export and the restore check count both tables | t9-export-restore list, plus an a36b export assertion | 1 |
| Jaran (the General contractor) prepares scope, quantities and costs and submits | a36b-change-requests: GC submit (count rule, two GCs and an unassigned job refused) | 1 |
| Customer price and the three totals are absent from his answers | a36b-change-requests and a36b-pricing: GC reads | 1, 2 |
| Pricing writes exactly one change-order version with its row; the priced event names it | a36b-pricing | 2 |
| Price set by the Owner or an Admin; Estimator refused with `changeRequestId` | a36b-pricing | 2 |
| He never approves, sends or applies one | a36b-pricing: GC 403 on approve, deliveries and apply | 2 |
| Change order life end to end; needs a signed agreement | a36b-pricing: submit, price, approve, accept on a returned file | 2 |
| A change order without a price cannot be approved; reads unknown, never zero | a36b-pricing: an unpriced request cannot reach approve; the screen reads "unknown" | 2, 3 |
| P-84: every changed price with the default ID, the price used, who and when; cost hidden without `cost.read`; "Every price on this version is a default." | domain unit test plus a36b-pricing | 2 |
| FX10, migration 026 and the T15 database tests byte-identical | the git diff command above | all |
| `Project-Production` meets "screen done" | the screen PRs: pixel gate, canvas checks, role views, Español | 3 |

Every PR also runs `npm run typecheck`, `npm test`, `secrets:check`, `constants:check` and `licenses:check`, with the touched integration files plus a15-sweeps and t9 passing locally on PostgreSQL 16 with PostGIS 3.

## Open items for Carson
- **PRC-10 / C14.** The hidden-condition unit prices (decking per sheet) and the pre-authorized cap are unset. The screen reads "unknown (PRC-10)" and no hidden-condition price is suggested.
- **The practice copy.** Change orders stay practice copies until an attorney answers or Carson records a dated decision (questions 35, 47).
