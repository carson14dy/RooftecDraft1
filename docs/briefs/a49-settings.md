# Brief: A49, Settings part 1 (the second live office page, after the Dashboard)

Project: Rooftec
Tier guess: L (settings, rates, money values, and the pattern every later office page copies)
Skill stack (DYT Brain, Skill stacks): Screen build

## Goal
`/settings` in the real app draws the design's `Settings` board from live data for six panes: Company, Roles and visibility, Rates and settings, Paperwork rules, Documents and numbering, and Payments. A value the Owner changes there is the one the quote and the clocks read. The old `app/routes/settings.tsx` is retired. The sample build draws exactly what it draws now.

## Why
Plan A49 (line 1840). Carson decided on 2026-12-09 that Rooftec is a private, single-user app for now and that the Owner's work comes first. The coordinator then made A49 the first live office page, reusing the pattern that passed A46b's plan gate (A46b is parked; its brief is on branch `claude/a46-people`).

Scope calls from the coordinator (2026-12-09):
- **Roles and visibility** shows the Owner's own role, read only. No role-rights editing is built, because that is multi-user.
- **Payments** reads "Off" until A38b lands. Do not wait for A38b.

## The pattern (agreed 2026-12-09, from A46b's plan gate)
- **Frame.** `app/routes/_office.tsx` passes `{ bag, m }` (the frame bag and the one popup manager) through `<Outlet context>`. A typed `useOffice()` hook reads it. There is no second popup manager.
- **Page.** A pure values builder, `app/pages/settings/values.ts`. It takes the viewer, the pane, the page's data and the actions, and returns the `v` the generated `Page(v)` / `PageAfter(v)` read: `pgNav`, `pgPaneName`, `pgIs.<pane>`, and the pane keys.
  - Only the route calls `useOutletContext`.
  - The page reads and writes through the client-side `/api` calls the shell uses (`authorize()`, cookies and View as all apply). There is no server-side loader that skips them.
  - After any action the page fetches its own data again.
- **Route.** It sits inside the office layout in `app/routes.ts`, with `/settings` and `/settings/:pane` as the sample uses them (`app/sample/addresses.ts:128-132`). It loads its own stylesheet from the route's `links`, and the generated board imports its blocks per file.
- **Links.** `app/shell/links.ts` moves Settings from `OLD` to `REPLACED`. The old `/settings` route in `_old-screens` is removed, and the in-app links (`Shell.tsx:64`, `pricebook.tsx:105`, the Index's `#st-backup`) still land on the right place. The backup pane is A50's, so `#st-backup` keeps working: the A50 panes show the first-use state with `has*` flags off, or the old link target stays until A50 (decide in T4 and state which).
- **No sample rows.** A pane part with no server source sets a `has*` flag false and draws nothing or its first-use state.
- **Sample build (corrected 2026-12-09, coordinator; supersedes the first plan-gate choice).** Follow A24 (PR 88) exactly, once it is merged. Settings goes on `tools/port/port.mjs`'s REWRITTEN list, and `npm run port` retires `app/ui/legacy/Settings.logic.ts`. Production imports the rewritten board. The sample build feeds `values.ts` with a fixture client that lives only in `app/sample/`. Keys hide or override the design's sample lines ("Last backup 3:17 am today", "2.1 GB of 8 GB photos", and the like). Pinned strings are allowlisted per file, the way A24 does it. The `port-isolation`, `client-bundle` and `design-leftovers` guards are right to fail until then, and are not loosened. The unchanged `settings-*` pictures prove the sample still draws the same.

## Scope
- In (server; migration 047 only if a column is truly missing):
  - **Company pane.** Read: display name, legal name, address, business form, signer, signer's title, both licence numbers ("Not set" until entered), the line "Real agreements stay practice copies until both numbers are entered.", phone, email, support contact and booking contact, and the labor warranty. The phone, email, support and booking contact have no column or route today: add them to the company record (047) and to `GET/PATCH /company`, written by the Owner or an Admin with history, the same way A18b's legal values are. Find how the labor warranty's "Not set → first set-up entry → '5 years' with Change…" works today (`company.labor_warranty_years`, `GET /company/labor-warranty`). Build the two states the plan names, storing nothing until the first entry.
  - **Rates and settings.** The A18 store (`GET /settings`, `PUT /settings/:id`, history, restore; `GET /company/rates`, `PUT /rates/:id`). `PUT /rates/:id` is safe by design (see the decisions below); prove it with a test. The seven commission lines show in the list.
  - **Roles and visibility.** The Owner's own role, read only; the revenue switch with its confirm (A16a's routes); and the "Sales commission" row as the design draws it, read only.
  - **Paperwork rules** and **Documents and numbering.** What exists on the server (numbering, clocks, rules) is live. The Spanish paperwork versions (version, approver, fingerprint, "New version…") have no server source: `has*` off and listed as an open item.
  - **Payments.** Reads "Off" and names no service.
- In (app): `app/routes/_office.tsx` (outlet context only), `app/routes.ts`, the new route file, `app/pages/settings/values.ts` and its live client, `app/shell/links.ts`, the word rows (English and Español), and the removal of `app/routes/settings.tsx`.
- Out:
  - A50's panes (data and backups, getting ready, lists, notifications, storm and map data, words, data sources), beyond keeping their links from breaking.
  - Role-rights editing.
  - A38b.
  - Spanish paperwork versioning.
  - New reference pictures: add cases only; the coordinator makes the pictures.

## Acceptance checks
- [ ] Integration tests (new `tests/integration/a49-settings.test.ts`):
  - only the Owner or an Admin writes any Company, Rates or Settings value, and every other role is refused;
  - a rate or setting written through the pane's routes is the value the quote (`effectiveEngineSettings`) and the clocks (`seamSettingsFor`) read next;
  - the new company contact fields round-trip with history;
  - the labor warranty's two states;
  - licence numbers read "Not set" until entered;
  - the revenue switch needs its confirm.
- [ ] Unit test for `values.ts`:
  - each of the six panes' keys from fixture data;
  - Payments reads "Off";
  - Roles shows the Owner's own role read only;
  - `has*` off gives no sample rows;
  - the status words come through the one mapping.
- [ ] `npm run typecheck`, `npm test`, `npm run words:check`, `npm run test:integration`, `npm run secrets:check` and `npm run licenses:check` pass.
- [ ] `npm run sample:build` succeeds, and the canvas gate's Settings case and the `settings-*` and `role-settings-*` pixel cases pass unchanged.
- [ ] An end-to-end test on the live app: the Owner opens `/settings`, changes a rate, sees it in history, and restores it; the Company pane shows "Not set" licence numbers; Payments reads "Off".

## Decisions from the plan gate (2026-12-09, under "just do recommended")
- **`PUT /rates/:id` is safe by design.** It is gated by `company.read` because any role may set a custom price on a price its role can see (CLAUDE.md, question 21(e), 2026-11-17). `checkRateRole` (`server/settings.ts:168-174`) keeps the owner-only price lines to the Owner or an Admin, and refuses lines the role does not see. A49's test proves both. It is not a hole.
- **Nothing the Owner has today disappears.** The old screen shows the backup notice (`GET /api/system/backups`) and the export. The live page's "Data and backups" pane (`pgIs.backup` or its design name) shows the same notice and export through those same routes until A50 replaces the pane. `#st-backup` and the Index link keep landing there. The rest of A50's panes show their first-use state, with `has*` off.
- **Dropped plan tests (the coordinator, 2026-12-09, single user):** A49's row tests "a change to a role's rights applies at each member's next action and cannot open a fixed lock" and "the pane's link 'Add a permission for one person' opens the same sheet as People". With the Roles pane read only, neither is built. Both are deferred to when multi-user resumes (A46b, then a later A49 step). They are not counted as missing at the done gate.
- **The new company fields (coordinator, 2026-12-09).**
  - The support contact (`supportEmail`, `supportPhone`) comes from the job-track lane's A20c (migration 063: append-only, Owner/Admin write, beside A18b's legal values). A49 reads and edits that shape and makes no columns for it. If A20c hasn't merged when T2 or T4 reach the Company pane, build against A20c's shape (from its branch) and say so here.
  - The booking contact stays with A22: `has*` off on the pane.
  - The company phone and email: if A20c's shape doesn't cover them, they go in A18b's store (`company_legal_value`, `LEGAL_FIELDS` widened). Migration 047 only if the store's field check must widen.
  - No real values are seeded. Tests use synthetic values (`example.test`).
- **The labor warranty** stays a company column (`company.labor_warranty_years`), with its two states as the plan names them.
- **The full and empty seeds.** T4 finds out whether the pixel gate can render the live app with a seed, as A16b's role cases may. If it can, it adds Owner cases on the full and empty seeds (cases only; the coordinator makes the pictures). If not, the done gate says this is proven by the sample pictures and the end-to-end test only.
- **The old screen.** T4 updates any end-to-end test that opens the old `/settings`, and removes the old screen's word rows if `words:check` flags them as unused.
- **Test databases.** Each worktree uses its own test database (`rooftec_a49`, with postgis), so runs do not interfere.

- **T4 waits for A24** (coordinator, 2026-12-09): A24 is not copied into this branch, because it would duplicate 29 regenerated files. After A24 merges, merge main, then do T4 A24's way.

## Tickets
- **T1, the frame.** `app/routes/_office.tsx` (outlet context `{ bag, m }`), the `useOffice()` hook and its unit test. Goes first. Check: `npm run typecheck`, `npm test`, `npm run sample:build`, and the canvas gate's _Shell and Settings cases.
- **T2, the server.**
  - Owns `server/settings.ts` (LEGAL_FIELDS widened; the contact fields in `GET/PUT /company/legal` or a sibling), `server/api.ts` (only if the company or labor-warranty routes need the two states), migration `047_company_contacts.sql` (only if needed), and `tests/integration/a49-settings.test.ts`.
  - Check: `TEST_DATABASE_URL=…/rooftec_a49 npx vitest run --config vitest.integration.config.ts tests/integration/a49-settings.test.ts tests/integration/a18*.test.ts tests/integration/a16a-visibility.test.ts`.
  - Parallel with T3.
- **T3, the builder.**
  - Owns `app/pages/settings/values.ts` and its unit test, and reuses `app/shell/popups/revenue.ts` for the P-118 confirm.
  - Check: `npx vitest run` on its test, plus `npm run typecheck`.
  - Parallel with T2.
- **T4, the live page.**
  - Owns the route file, `app/routes.ts`, the removal of `app/routes/settings.tsx`, `app/shell/links.ts`, the word rows, the end-to-end test, and any visual case.
  - Depends on T1 to T3.
  - Check: everything in "Acceptance checks".

## When A24 lands (the screens lane, 2026-12-09)
- **Regenerate.** After merging main, run `npm run port`: all 29 files in `app/ui/generated` are regenerated with one import per shell block.
- **REWRITTEN list.** `tools/port/port.mjs` gains a REWRITTEN list. Expect a small conflict on its Settings line. Adding Settings there means the legacy logic file is retired, and `port:check` fails if it comes back. That clashes with this brief's decision to keep the sample build on `Settings.logic.ts`. Settle it at that merge, with the coordinator. Either:
  - move the sample onto `values.ts` with a fixture client (A24's model, proven by the unchanged `settings-*` pictures); or
  - keep Settings off the REWRITTEN list until A50.
- **Sign-in.** An e2e spec that signs in by form uses `getByLabel("Password", { exact: true })`.

- Spanish paperwork versions: no server source yet. `has*` off; this is an open item for Carson or a later task.
- None that blocks the build.

## State at c801b64 (2026-12-09), waiting for A24
- **Built:**
  - T1 to T3, reviewed and fixed;
  - the T4 live page;
  - Company Edit, which opens P-60 (the shell's `KIT:SHEETS`), with display name, legal name, address and licence numbers through `PATCH /company`, and phone and email through `PUT /company/legal`;
  - Applies to, read only;
  - the Custom prices list, kept, because PG-119 has no restore slot and custom lines open PG-SET.
- **Passing:**
  - typecheck;
  - the settings-values and office-context unit tests;
  - a49-settings integration (9);
  - five e2e specs, 21 tests (needs `BETTER_AUTH_URL=http://127.0.0.1:3100`);
  - `words:check`.
- **Failing until A24's pattern:**
  - `port-isolation`: `ui/generated/Settings` and `ui/generated/_shell/Sheets`, the latter imported by `app/routes/settings.tsx` for P-60;
  - `client-bundle`;
  - `design-leftovers`: "bell" and "Carson DeYoung edited it" in the generated Settings, Kit and Sheets.
- **After A24:**
  - merge main and run `npm run port`;
  - put Settings on the REWRITTEN list;
  - P-60 also has to enter production the A24 way;
  - the sample moves onto `values.ts` with a fixture client;
  - keys override the design's sample lines;
  - allowlist pinned strings per file.

  Then the done gate, the task record, `docs/changes/2026-12-09-A49.md`, `CURRENT_STATE.md`, and the PR.

## Open questions
- Spanish paperwork versions have no server source: `has*` off; an open item for Carson or a later task.
- The Company P-60 sheet has no business form, signer or title fields. Those stay with A18b's legal sheet.
