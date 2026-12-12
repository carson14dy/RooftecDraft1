# Brief: A47 screen, the Index

Project: Rooftec
Tier: L (role rules on delete, restore, merge and export; amounts by role on documents)
Skill stack: Feature build, screen port

## Goal
`/index` in the office layout renders the generated `Index` page on real data, from the A47 engine (PR 96, migrations 073 and 074, `server/index-lists.ts`, `server/index-delete.ts`). Plan: `docs/plan/rooftec-app-plan.md`, "**A47 ·**" (question 16, answered yes 2026-11-17).

## Scope
- In (server):
  1. **The tabs the engine held back** (`docs/changes/2026-12-09-A47-engine.md:14`). Add them to `GET /index/:tab` and its CSV route:
     - `customers`, read from A45's customer list with its role scope: Sales see only their own jobs' customers, the General contractor reads with no amount, Crew get none.
     - `warranties`, from the warranty records (A12a, migration 032).
     - Closeout and warranty documents in `documents`, now that A37 is on main.

     Each answers in the engine's `{tab, columns, rows, count}` shape, scoped exactly as the other tabs are.
  2. **The General contractor (Jaran)** reads the Index, with:
     - no merge, delete, restore or export;
     - no Deleted tab;
     - no document that prints a customer amount (quote, agreement, change order, invoice, receipt, credit memo). He keeps the documents his work uses: pick list, work order, inspection report, completion certificate and warranty, as in the design's `gcKinds`.

     The engine already gates most of this (`server/authorize.ts:127-129,164`). Add a test for any part not yet proved, the documents' amount rule in particular.
- In (page):
  - `app/pages/index/` and `app/routes/index-page.tsx` (or the name the route table allows), on the A49 and A45 office-page pattern:
    - the page values come through `useOffice().bag` and a pure values module;
    - the data hook is client side, so loading, unavailable and empty states are reachable;
    - `app/routes.ts` gains `route("index", …)` under the office layout;
    - `app/shell/links.ts` moves `Index` from OLD to REPLACED.

    Every `v.*` that `Page` and `PageAfter` in `app/ui/generated/_pages/Index.tsx` read is set. The page never imports `app/ui/legacy`, `fixtures/canvas` or `app/sample`.
  - Tabs, as in `app/ui/legacy/Index.logic.ts:23`: Jobs, Customers, Properties, Documents, Photos, Warranties, Archive and Deleted (Owner and Admin only).
  - Search filters the loaded rows locally, as the engine ignores a query.
  - "This list as CSV" calls the CSV route, Owner and Admin only.
  - Delete, restore and delete for good call the engine's routes, with their reason dialogs. "Restorable until" is computed from IDX-1.
  - Merge on the Customers tab calls A45's merge route.
  - Words in both languages.
  3. **W5, the merge refusal** (plan row W5, `docs/plan/rooftec-app-plan.md:1927`, Must, A45 and A47 tests): a customer merge that would leave two open jobs of one kind on one property is refused, 409 with a plain reason, in A45's merge route (`server/customers.ts`). The Index's Merge is that same customer merge, Owner or Admin only (`Index.logic.ts:20-22`, the design's P-126 compare sheet). A merge still never changes a signed or sent document, and undo restores exactly.
  4. **Every listed row opens for the person it is listed to** (A28's lesson). A row a role cannot open is not listed for that role, or is shown flat with no open link. This covers:
     - **Certificates and warranties for the General contractor:** downloads are `closeout.read` (`server/closeout-documents.ts:340`), which the access table gives him. Listed for him as the design's `gcKinds` has it (reversed 2026-12-12, see "Decided" below).
     - **Photos for the Project manager and Sales:** they hold no `photo.read`. Tiles are flat, with a `canOpenPhotos` flag as on A28.
     - **Customers:** read through A45's own scope, so merged-away contacts fold into the survivor (`server/customers.ts:212`).
- Out: Reports and anything outside the Index.
- **Deleted jobs** (dated reading, 2026-12-10): a deleted job is already invisible to every role but the Owner and Admin. `job-scope.ts:86,128,148` and `project-overview.ts:64` answer 404. The Owner or an Admin may still correct its records while it sits in Deleted. A central refusal of every write to a deleted job is an open item, not built here.

## Constraints
- **No real values.** No value from a real job, house or studio file in any commit, even temporarily (coordinator, 2026-12-10). Tests use synthetic data only.
- **Values and amounts.** Unknown is never zero, and nothing sums money across jobs. Amounts follow A15.
- **Dependencies and migrations.** No new dependencies. No migration expected; if one is needed, it is 104 to 109 and references only tables from before it.
- **Re-pin of `design/canvas/v1/Index.dc.html`** (PR 95's rules in full).
  - **What becomes a hole:** the literal date line (`_pages/Index.tsx:19`), the "As of" time (`:68`), and the three runs that say "90 days" (`:663`, `:754`, `:758`). The "90 days" runs become the restore-window setting, and the page builds those sentences from the server's window.
  - **Each hole** is a whole text node. No page-CSS rule may reach its wrapper.
  - **The design logic** returns the old strings, so the sample build is unchanged.
  - **The pin hash** of this file is the only one that changes.
  - **Proof:**
    - Before the builder starts, import the page in a stub route and run `npm run build` and the client-bundle test.
    - Before the first push, diff every Index case before and after in the same Chromium.
- **"Restorable until"** is the server's date, never worked out on the page.
- **Screen done** (plan 1.5, `:681-683`): the pixel gate at 1440 and 390, the role views (Gabe, Eli, Jaran), an empty company, the loading, unavailable and offline states, and Español (4.1).
- **Records.** Change note `docs/changes/2026-12-12-a47-index-screen.md`, record `docs/tasks/A47-screen.md`, a CURRENT_STATE line.

## Acceptance checks
- [ ] `tests/integration/a47-index-screen.test.ts`:
  - the customers and warranties tabs and the documents tab per role;
  - Jaran reads every tab but Deleted, with no amount document;
  - his merge, delete, restore and export are refused;
  - CSV formulas are escaped on the new tabs;
  - another company's rows never appear.

  The existing a47-index, a47-lists, a47-purge, a45, a15-sweeps and a16a suites still pass.
- [ ] Unit:
  - the values module's key coverage against the generated page;
  - the role views (Owner, Project manager, Sales, the General contractor);
  - "restorable until" from IDX-1;
  - no design sample name in its output.
- [ ] `tests/unit/client-bundle.test.ts` passes after `npm run build`, with no new allowlist entry.
- [ ] Each role opens every row each tab lists for it (integration).
- [ ] End-to-end as the Owner:
  - `/index` shows the seeded jobs;
  - the tabs switch;
  - CSV downloads;
  - delete then restore works.

  Another end-to-end test as the General contractor: no Deleted tab and no actions.
- [ ] `npm run typecheck`, `npm test`, `words:check`, `port:check`, `secrets:check`, `constants:check` and `licenses:check` exit 0. The full database suite passes locally before the one push.

## Tickets
| Ticket | Goal | Owned files | Check | Depends on |
|---|---|---|---|---|
| S | Server items 1 to 4 | `server/index-lists.ts`, `server/customers.ts` (W5 refusal, and an export of the scoped reader), `server/closeout-documents.ts` (export only), `tests/integration/a47-index-screen.test.ts` | the new test plus the a47, a45, a15-sweeps and a16a suites | none |
| P2 | The re-pin above | `design/canvas/v1/Index.dc.html`, `SHA256SUMS`, the manifest's design field, regenerated `app/ui/generated/**`, `tests/unit/repin-text-nodes.test.ts` | `port:check`, `port:verify-canvas`, a1a-pin, repin-text-nodes, build plus client-bundle | none |
| P | The page | `app/pages/index/*`, `app/routes/index-page.tsx`, `app/routes.ts`, `app/shell/links.ts`, `public/words/*.json`, `tests/unit/a47-index-*.test.ts`, `tests/e2e/a47-index.spec.ts`, and `tests/unit/port-isolation.test.ts` (allow its own `_pages/Index`) | typecheck, unit, words, build plus the client-bundle test, and the e2e specs | S (tab shapes) |

## Plan gate

The reads were done on 2026-12-10. They settled W5, the merge, the deleted-jobs reading, the popups and literals, the row opens per role, the address `/index` (plan 1.2, `:208`), no row cap, and screen done. A34 is split into A34a, on main as PR 139, plus A34b and screens, not on main. So A36a waits.

## Paused 2026-12-10 (Carson's pause, through the coordinator)

**Done:**
- Ticket S (`87aa5a2`): the customers and warranties tabs, `canOpen` per row, the W5 merge refusal (`open_job_conflict`, by `work_type`). 8 database files, 134 tests passed; typecheck clean.
- Ticket P2 (`d3abe68`): the Index re-pin. Five holes: `pgDateLine`, `pgAsOfText`, `pgArchiveNote`, `pgDeletedNote`, `pgOldLabel`. 11 cases at 0 different pixels. Note: `docs/changes/2026-12-10-a47-index-repin.md`.

**Left:** (resumed 2026-12-12: P, S2, reviews, records and the full local suites done; see the change note `docs/changes/2026-12-12-a47-index-screen.md`)
- The pull request's CI: the pixel gate, canvas checks and integration green on one head.

**Decide first:**
- **Certificates and warranties.** The brief's premise was wrong: the access table gives `closeout.read` to the Project manager, Sales and the General contractor too, and the comments in `authorize.ts` are stale. S lists these documents to the Owner and Admins only, which hides them from roles that may open them. Recommended: follow A32's `heldBack` rule, a one-line change in `server/index-lists.ts`.
- **The General contractor's Customers tab.** It lists every customer name, while his Jobs tab hides names on unassigned jobs (D112.2). Recommended: follow D112.2.

**Decided 2026-12-12 (coordinator lane, the recommended options):**
- Certificates and warranties follow A32's `heldBack` (`server/document-rows.ts:64`). The access table (`packages/domain/src/access.ts:121`) gives `closeout.read` to the Owner, Admins, the Project manager, Sales and the General contractor; the list holds the documents back from Sales, the Project manager and Crew, so the Owner, Admins and the General contractor see them when `canOpen`. This reverses the 2026-12-10 coordinator choice (Owner and Admins only) and scope item 4's "Not listed for him". The stale `authorize.ts:87` and `:100` comments are corrected.
- The notice of cancellation follows the same `heldBack` rule (A32 holds `cancellation_notice` back from Sales, the Project manager and Crew), so the Index no longer lists it to Sales and the Project manager. Its own test.
- The General contractor's Customers tab lists only customers on his assigned jobs, and each row's jobs only his assigned ones (D112.2). Every listed row opens for him through `/api/customers/:id`.

- Review (2026-12-12): an Index customer row opens A45's panel, which listed every job of the customer to the General contractor. The panel's jobs for him are now only his assigned jobs (D112.2), so the row opens without showing an unassigned job. Other roles and A45's list are unchanged.

**Open items (2026-12-12, not built here):**
- A45's own `GET /customers` still returns every customer name to the General contractor; the Index filter hides them on this page only. For Carson: should A45's list follow D112.2 too?
- The Warranties tab (warranty records, `closeout.read`) opens for Sales and the Project manager, while the Documents tab holds the warranty document back from them (A32's open item).

**Ticket S2** (builder, before P): those changes in `server/index-lists.ts` (and the comments in `server/authorize.ts`), proved in `tests/integration/a47-index-screen.test.ts`.
