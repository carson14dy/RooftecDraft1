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
- The notice of cancellation is now held back from Sales and the Project manager on the Index as on A32's lists; whether those roles should read it at all is A32's open item (permissions.md names no rule).
- The customer panel change applies to A45's Team Hub panel too, not only to rows opened from the Index: outside the brief's "Out" line, made so a listed row never opens an unassigned job. Recorded for Carson with the A45 item above.
- Español: the page's own sentences, counts and messages have word rows, but the board's fixed text (for example "Reports and exports", the tab and filter names, the column headers, "Possible duplicates") has none, so it stays English on the Español page. Team Hub and the other live boards have the same gap: the board-text rows belong with A50's move of each board. A45's job status reads "Abrir" (the verb) where "Abierto" is meant, and the shell's date pattern reads "sábado, diciembre 12". Seen on screenshots of the real page on seeded data, 2026-12-12.
- The General contractor's Customer cells are blank on jobs not assigned to him (D112.2): no dash or note, as the design has none.
- The duplicates rail pairs customers whose names match exactly, and "Not a duplicate" lasts only the visit (nothing stored).
- Not built for lack of a source: leads not filed, the clock and unpaid chips, a customer's phone and consent on the Customers tab, warranty callbacks, Repeat job, delete for good on the Archive; the Archive's "Retired by" reads "not on file" and "Kept here until" "unknown".

### Checks
Measured 2026-12-12 on `ab483e3` (main `aced8bf` merged in), local PostgreSQL 16 with PostGIS and Playwright 1.63.0's Chromium outside the pinned image:
- `npm run typecheck`: pass. `npm test`: 265 files, 4,967 tests pass (5 skipped, 1 todo). The first run failed `no-trigger-bypass` only because two agent worktrees sat under `.claude/worktrees/`; after removing them, 6 of 6 pass.
- `words:check` (5,973 keys each), `port:check` (131 files), `secrets:check`, `constants:check`, `licenses:check`: pass. `npm run build`, then `client-bundle`: 50 pass, no new allowlist entry.
- `npm run test:integration`: 176 files, 2,414 tests pass. The A47 files: `a47-index-screen` (13 tests, among them the General contractor's documents, customers and panel, W5, CSV escaping, another company's rows, each role opening each listed row), `a47-index`, `a47-lists`, `a47-purge`, `a45-customers`, `a45-search`, `a15-sweeps`, `a16a-visibility`.
- `npm run test:e2e`: 210 pass, 1 skipped. `a47-index.spec.ts`: as the Owner, the seeded jobs, search, tabs, CSV, delete, reload, Deleted with the server's date, restore, compare and merge; as the General contractor, no Deleted tab and no actions.
- Pixel gate (`npm run sample:build && npm run visual`): the 11 Index cases at 0 different pixels. Over all 377 cases, 27 differ, the same cases by the same counts on a build of main `aced8bf` in the same browser (the Crew and Canvass phones, three popups, `maps-pin`, `quote-history`, and the browser-build line): this local browser, not the change. CI's pinned image is the source of truth.
- Canvas checks: 248 pass, 58 skipped.
- Hole audit: no CSS and nothing under `app/styles/`, `design/` or `app/ui/generated/` changed after the re-pin; no page-CSS rule reaches the five hole wrappers; the page imports nothing from `app/ui/legacy`, `fixtures/canvas` or `app/sample`.

Re-measured after the done gate (two more merges of main, through `b6d2290`, the review fixes and the overview test):
- **On `cd7f682`:** typecheck; unit 5,051; the document checks; `port:verify-canvas`; build plus `client-bundle`; `npm run test:integration` 177 files, 2,435 tests; `npm run test:e2e` 214 passed, 1 skipped. All pass.
- **On the merge `edbdad7`:** typecheck; unit 5,083; words, port, `port:verify-canvas`, secrets, constants and licences; build plus `client-bundle`; the A47 and A45 database files, 105 tests. All pass.
- Only `Index.dc.html`'s pin differs from main.

Verify again: `npm run typecheck && npm test`, then `npm run test:integration` and `npm run test:e2e` with `TEST_DATABASE_URL`, `DATABASE_URL` and `BETTER_AUTH_SECRET` set; `npm run sample:build && npm run visual`.
