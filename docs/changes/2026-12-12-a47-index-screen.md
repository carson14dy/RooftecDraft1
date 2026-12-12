## 2026-12-12: A47 screen, the Index page

Brief: [docs/briefs/a47-index-screen.md](../briefs/a47-index-screen.md). Re-pin: [2026-12-10-a47-index-repin.md](2026-12-10-a47-index-repin.md). Record: [docs/tasks/A47-screen.md](../tasks/A47-screen.md).

### Scope
- **Page.** `/index` in the office layout (`app/routes/index-page.tsx`, `app/pages/index/`), on the A49 and A45 office-page pattern: a pure values module, a client data hook (loading, unavailable, empty and offline states), words in English and Español. `Index` moves from OLD to REPLACED in `app/shell/links.ts`.
  - Tabs: Jobs, Customers, Properties, Documents, Photos, Warranties, Archive, and Deleted for the Owner and Admins only. Search filters the loaded rows.
  - "This list as CSV", delete, restore and delete for good (with their reasons), and Merge are the Owner's and Admins' only. Merge opens the P-126 compare sheet and calls A45's merge; a refusal shows its plain reason.
  - "Restorable until" is the server's date. "Deleted more than N days ago" shows the server's older rows, still restorable.
  - A row a role cannot open is flat (no link); photo tiles are flat without `canOpenPhotos`.
- **Server.**
  - `GET /index/customers` and `/index/warranties`, with their CSV, in the engine's `{tab, columns, rows, count}` shape; each row carries `canOpen`.
  - **W5:** A45's merge refuses, 409 `open_job_conflict`, a merge that would leave two open jobs of one kind on one property.
  - Job rows on Jobs, Archive and Deleted carry `projectId` (not in the CSV).
  - The General contractor's customer panel (`GET /customers/:id`) lists only his assigned jobs.
- No migration, no new dependency.

### Decisions
- 2026-12-10, coordinator lane, the plan gate: the address `/index`, no row cap, the deleted-jobs reading, the re-pin's five holes (brief "Plan gate").
- 2026-12-12, coordinator lane, recommended option: certificates and warranties on the Documents tab follow A32's `heldBack` (`server/document-rows.ts:64`). The access table gives `closeout.read` to the Owner, Admins, the Project manager, Sales and the General contractor; the list holds the documents back from Sales, the Project manager and Crew. This reverses the 2026-12-10 choice (Owner and Admins only), and the General contractor sees them as the design's `gcKinds` has it.
- 2026-12-12, coordinator lane: the notice of cancellation follows the same rule, so the Index no longer lists it to Sales or the Project manager.
- 2026-12-12, coordinator lane: the General contractor's Customers tab lists only customers on his assigned jobs, each with only those jobs (D112.2). After review, A45's customer panel follows for him too, so a listed row never opens an unassigned job.

### Open items
- A45's `GET /customers` still returns every customer name to the General contractor, and he can open an unassigned customer's panel (name and contact points, no jobs). For Carson: should A45 follow D112.2 too?
- The Warranties tab (warranty records, `closeout.read`) opens for Sales and the Project manager, while the Documents tab holds the warranty document back from them (A32's open item).
- A central refusal of every write to a deleted job (brief, "Deleted jobs").
- Not built for lack of a source: leads not filed, the clock and unpaid chips, a customer's phone and consent on the Customers tab, warranty callbacks, Repeat job, delete for good on the Archive; the Archive's "Retired by" reads "not on file" and "Kept here until" "unknown".

### Checks
CHECKS_PLACEHOLDER

Verify again: `npm run typecheck && npm test`, then `npm run test:integration` and `npm run test:e2e` with `TEST_DATABASE_URL`, `DATABASE_URL` and `BETTER_AUTH_SECRET` set; `npm run sample:build && npm run visual`.
