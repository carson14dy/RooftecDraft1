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
- Out: Reports and anything outside the Index; W5's two-open-jobs refusal (an engine open item).

## Constraints
- **No real values.** No value from a real job, house or studio file in any commit, even temporarily (coordinator, 2026-12-10). Tests use synthetic data only.
- **Values and amounts.** Unknown is never zero, and nothing sums money across jobs. Amounts follow A15.
- **Dependencies and migrations.** No new dependencies. No migration expected; if one is needed, it is 104 to 109 and references only tables from before it.
- **Re-pin.** The generated page holds no design sample text (recon, 2026-12-10), so no re-pin is planned. If the build's client-bundle test finds any, use PR 95's re-pin rules.
- **Records.** Change note `docs/changes/2026-12-10-a47-index-screen.md`, record `docs/tasks/A47-screen.md`, a CURRENT_STATE line.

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
| S | Server items 1 and 2 | `server/index-lists.ts`, `tests/integration/a47-index-screen.test.ts` | the new test plus the a47, a45, a15-sweeps and a16a suites | none |
| P | The page | `app/pages/index/*`, `app/routes/index-page.tsx`, `app/routes.ts`, `app/shell/links.ts`, `public/words/*.json`, `tests/unit/a47-index-*.test.ts`, `tests/e2e/a47-index.spec.ts`, and `tests/unit/port-isolation.test.ts` (allow its own `_pages/Index`) | typecheck, unit, words, build plus the client-bundle test, and the e2e specs | S (tab shapes) |
