# Brief: A45 screen, Customers and the customer panel (the fifth live office page)

Project: Rooftec
Tier guess: L (customer contact data by role, do-not-contact, merge and undo; the search group's role scoping)
Skill stack (DYT Brain, Skill stacks): Screen build

## Goal
`/team/customers` in the real app draws the design's `TeamHub-Customers` board as the Customers list, and `/team/customers?customer=<id>` opens the customer panel (`CustomerDrawer`, the `_panels/PanelCustomer` block) from live data: the customer's name, contact points as the viewer's role may see them, their jobs, the do-not-contact stops, sent documents (the delivery log), and merge with undo. The search's customers group opens that panel and shows Sales only their own jobs' customers. The sample build draws exactly what it draws now.

## Why
Plan A45 (`docs/plan/rooftec-app-plan.md:1805`). The engine merged in PR 93 (migration 072, `server/customers.ts`). A21 (PR 110) and A49 (PR 100) set the office-page pattern this copies.

## The pattern (A21's: `docs/changes/2026-12-10-A21-screen.md`)
- A thin route `app/routes/team-customers.tsx` (its own stylesheets: the page's and `CustomerDrawer`'s, as the sample loads them), the page `app/pages/team/customers/CustomersPage.tsx`, one client `client.ts`, a pure values builder `values.ts`, a parity test against the design logic. `app/routes.ts`: one `route("team/customers", …)` in the office layout.
- `app/shell/links.ts`: `TeamHub-Customers` and `CustomerDrawer` join `REPLACED`. `TeamHub` (conversations, A44b) and `TeamHub-People` (A46, parked) stay on their old addresses.
- The boards stay off REWRITTEN; the sample keeps the design logic.
- Parts with no server source are off and draw no sample rows. Parts the markup draws unconditionally with no live meaning are hidden by their place in the markup (never by label or text: the Spanish walker rewrites both), on the page root, as A21 does (`TOOLS_UNDRAWN`).

## Decisions (lane coordinator, 2026-12-10, "just do recommended")
- **Single user (Carson, 2026-12-09).** No conversations, threads, composer, drafts, new chat, "Message everyone", Folders, Teams or Channels: off or hidden. The tab strip shows Customers only. The "People" link keeps its old address (`OLD["TeamHub-People"]`). The Sales reply-draft test of the plan row is deferred with threads (no thread store); not counted as missing at the done gate.
- **Contact data by role.** The panel shows what `GET /customers/:id` returns for the viewer and nothing else; the list row's second line is the first job's address (never a phone number for a role the server would not give one). The General contractor's view is read only and shows no thread and no sent document (the server omits `deliveries` for him). The `cp.ro` line is hidden by place (see the plan-gate closures).
- **Do not contact.** Anyone who may read may record a stop (`customer.stop`); only the Owner or an Admin clears one (`customer.manage`); a recorded opt-out cannot be cleared (409 is said, not hidden). Each change sends the revision; a stale revision is refused and said, then the panel reads again.
- **Merge and undo.** Owner or Admin only. Merge picks another customer through the design's picker; the result toast has Undo calling `/merge/undo`.
- **Sent documents** come from the delivery log (`deliveries`: purpose, channel, status, sent time). No document body is shown. If the design's row needs a field the log lacks, that field is off.
- **Calls and texts:** off in A45 (see the plan-gate closures).
- **Search group.** `server/search.ts` customers group gets the actor: Sales see only customers on their own jobs (`JOB_SCOPE`), the General contractor and Crew as `customer.read` allows; each row opens `/team/customers?customer=<contact id>`.
- **"As of 10:12 am"** (`pgAsOf`): always false (no offline cache).
- **No re-pin** unless a guard forces one; if it does, follow A21's: one hole per sample string, a separate worktree, pinned-image before and after on the `teamhub-customers-*` and `customer-panel-*` cases, and record it.

## Plan-gate closures (lane coordinator, 2026-12-10, after the advisor's plan gate)
- **Which board draws what.** As the sample does (`app/sample/addresses.ts:181,212-214`): `/team/customers` draws the `TeamHub-Customers` board (its page mounts `PanelCustomer` for the selected row, `_pages/TeamHub-Customers.tsx:616`); `/team/customers?customer=<id>` draws the `CustomerDrawer` board (`_pages/CustomerDrawer.tsx`, `PanelCustomer` at `:75`, the switcher PG-SWITCH, the close link). One route module, one values builder for both.
- **`app/kit/CustomerPanel.tsx` (plan file list):** deviation recorded. The panel's values are a pure module (`app/pages/team/customers/panel.ts`) so a later page can open the panel; the kit file comes with the first second page that opens it.
- **Navigation.** `/team` redirects to `/team/customers`, and `TeamHub` joins `REPLACED` with `TeamHub-Customers` and `CustomerDrawer`, so the sidebar's Team Hub reaches Customers (as `/tools` opens Notes) until A44b. `TeamHub-People` keeps its old address.
- **Calls and texts: off in A45.** The only hand-over route is `POST /api/deliveries/:id/handoff` (`server/deliveries.ts:678`, for queued deliveries, Owner/Admin), already on the Agreement page's delivery log. The 8 a.m. to 9 p.m. window has no code and no `constants.md` line (only the plan, question 57). The panel's call and text controls (CP-CALL and the like) are off; no bare `tel:`/`sms:` link. Open item for Carson: the window needs a constants line.
- **Customer id** is the `contact` id; a merged id resolves to its survivor (`readable()`/`survivorOf()`, `server/customers.ts:182-185`). Export `JOB_SCOPE` for the search group.
- **Merge body:** `{ into, revision, idempotencyKey }`; undo `{ revision }`.
- **Sample-text scan:** no `client-bundle` sentinel and no `design-leftovers` word in the two pages, `_panels/PanelCustomer.tsx` or its popups (scan of 2026-12-10). No re-pin planned.
- **The read-only line** (`_panels/PanelCustomer.tsx:162`, "Customer messages are for Carson, Allen and Sales.") names the design's sample Project manager: hidden by place on the live page; open item.

## Rules carried from A21's reviews
- Hide by place in the pinned markup, never by label or text; mark user text (`data-sh-nw`) so the Spanish walker leaves it; word rows in English and Español for every new line.
- Ignore stale loads (a request counter); a failed read never draws as empty; unknown consent shows as unknown.
- One idempotency key per stop or merge attempt, kept across a retry; a stale revision (409) is refused and said, then the panel reads again.
- "Documents sent" lists only deliveries whose `purpose` names a document (check the values in `server/deliveries.ts`).

- **2026-12-10 (done gate):** the General contractor's read-only panel is proven by the engine and unit tests, not end to end; A44b takes REWRITTEN, the legacy files and "screen done" for both boards.

## Tickets
- **T1, search group** (`server/search.ts`, a test in `tests/integration/`): scoping and href. Parallel.
- **T2, values** (`app/pages/team/customers/values.ts`, `tests/unit/customers-values.test.ts`, `tests/unit/customers-parity.test.ts`): the list keys (`pgList`, `pgPn`, `pgTabs` with Customers only) and the panel keys (`cp.*`, the drawer's `pgSw*`, `pgSub`, `pgStill*`). Static render of `Page`/`PageAfter` (both boards) and the panel for Owner, Sales and GC, empty and filled, with no sample strings. Parallel.
- **T3, page** (`CustomersPage.tsx`, `client.ts`, `app/routes/team-customers.tsx`, `app/routes.ts`, `app/shell/links.ts`, guards, words, `tests/e2e/a45-customers.spec.ts`). Depends on T2.

## Acceptance checks
- [ ] `npm run typecheck`, `npm test`, `words:check`, `port:check`, `secrets:check`, `licenses:check`, `constants:check` pass.
- [ ] Integration: `a45-customers`, the search group test (Sales see only their jobs' customers; the row opens the panel), `a20b-search`.
- [ ] Unit: values, parity, static render without sample strings.
- [ ] e2e: the Owner opens `/team/customers`, finds a customer made in the test, opens the panel, sees the job linking to `/projects/<id>`, records a text stop, sees it, clears it; merges two test customers and presses Undo; search opens the panel. An estimator (Sales) sees only own-job customers. The General contractor's panel is read only with no sent documents.
- [ ] CI: pixel gate, canvas checks and integration green on the same head; `teamhub-customers-*` and `customer-panel-*` pictures unchanged.

## Open questions
- None blocking. Threads and the Sales reply draft wait for a thread store (multi-user).
