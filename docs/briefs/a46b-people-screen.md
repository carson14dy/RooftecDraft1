# Brief: A46b, the People screen (the first live office page)

**Parked 2026-12-09.** Carson decided that day that Rooftec is a private, single-user app for now, and the Owner's work comes first. This brief passed its advisor plan gate on 2026-12-09, and the coordinator and the screens lane agreed the pattern below. No builder has run. To resume:
- merge main;
- re-check that no other lane has set the office page pattern since;
- start at T1.

Project: Rooftec
Tier guess: L (it sets the pattern every later office screen copies; roles drive what shows)
Skill stack (DYT Brain, Skill stacks): Screen build

**Corrected 2026-12-09 (coordinator):** A49 (Settings) found that drawing a generated board in production through the sample's legacy logic fails three guards (`port-isolation`, `client-bundle`, `design-leftovers`), and would show the design's sample lines. Office pages now follow A24 (PR 88): the board goes on `tools/port/port.mjs`'s REWRITTEN list, `npm run port` retires its legacy logic, production imports the rewritten board, the sample build feeds the pure builder through a fixture client in `app/sample/` only, keys hide or override the design's sample lines, and pinned strings are allowlisted per file as A24 does. The decision below that keeps the sample on legacy logic is superseded. A49 sets the precedent, so read A49's merged page before resuming.

## Goal
`/team/people` in the real app draws the design's `TeamHub-People` page from live data, through the A46a routes. The Owner or an Admin invites people (role and language), changes roles, makes or removes an Admin (Owner only), switches the three grants, adds or removes a permission, and removes access. Each person sees their own row, devices and, for Sales, their own commission. The sample build draws exactly what it draws now.

## Why
Plan A46, done when `TeamHub-People` meets "screen done". No office body page is live yet: `app/routes.ts` has `layout("routes/_office.tsx", [])`, and `_office.tsx` holds the only popup manager and frame bag behind a bare `<Outlet />`. This task sets the pattern the later office screens (A25a, A27a, A28 and on) copy. The coordinator agreed the pattern, and the screens lane (A24) does not touch `_office.tsx`, `links.ts` or the office tree in `routes.ts` (2026-12-09).

## The pattern (agreed 2026-12-09)
- **The frame.** `_office.tsx` passes `{ bag, m }` (the frame bag and the popup manager) through `<Outlet context>`. A page reads it with `useOutletContext`. There is no second popup manager.
- **The page.** A pure values builder, `app/pages/team/people/values.ts`, takes the viewer, the page's data and the actions, and returns the `v` the generated `Page(v)` and `PageAfter(v)` read (about 58 `pg*` keys, plus `shPageOk`, `shPop` and the kit values). It is modelled on A24's `app/paper/signin.ts` and on `app/shell/popups/revenue.ts`. In production it is fed by a live client, and the sample build stays on the design's legacy logic for now (see decisions).
- **The route.** `app/routes/team-people.tsx`, inside the office layout in `app/routes.ts`. It loads its own stylesheet from its route's `links`. The generated board imports its blocks per file (A24's port change), so the page pulls no extra chunks.
- **Links.** `app/shell/links.ts` moves `TeamHub-People` from `OLD` (`/planned/team`) to `REPLACED` (`/team/people`).
- **No sample rows.** A part with no server source yet sets a `has*` flag false and draws nothing: the peddler licence, crew records and documents on this page, hand-over, photo recovery and the activity log. Each is listed as an open item, not filled with sample data.

## Scope
- In:
  - `app/routes/_office.tsx` (the outlet context only), `app/routes.ts`, `app/routes/team-people.tsx`, `app/pages/team/people/values.ts` and its live client, `app/shell/people.ts` (actions: members, permissions, devices, commission), `app/shell/links.ts`, the word rows (English and Español) through the repo's word flow, and a unit test for the values builder.
  - The server's refusal codes (`owner_locked`, `own_role`, `owner_only_admin`, `locked`) map to readable words.
  - The Admin choice shows only for the Owner. Controls a person may not use are hidden or disabled, as the design draws them. A General contractor's row shows no readiness switch, and reads that he signs readiness on his assigned jobs. A Sales person's Commission section shows only to the Owner, an Admin and that person.
- Out:
  - Server changes (A46a).
  - Role rights in Settings (A49).
  - Making any other office page live.
  - New reference pictures: add cases only, and the coordinator makes the pictures.

## Constraints
- The sample build's pictures stay identical. It uses its own `app/sample/routes.ts`; confirm it doesn't render `_office.tsx`'s new context in a way that changes a pixel.
- No new dependency. Words in both languages.
- Merge main before touching `routes.ts` if A24 has landed.

## Acceptance checks
- [ ] The unit test for the values builder covers:
  - Owner, Admin, Sales, PM, GC and Crew views (which controls show);
  - the GC row with no readiness switch;
  - the Commission section only for Owner, Admin or self;
  - the Admin option only for the Owner;
  - refusal codes mapped to words;
  - `has*` flags off giving no sample rows.
- [ ] `npm run typecheck`, `npm test`, `npm run words:check` pass.
- [ ] `npm run sample:build` succeeds. The canvas gate case for TeamHub-People and the `teamhub-people-*` pixel cases pass unchanged.
- [ ] An end-to-end test (Playwright, the live app): the Owner opens `/team/people`, invites a Sales person with Spanish, sees the one-time link once, changes the role to Project manager, and removes access. Sales opens `/team/people` and sees only their own controls.

## Decisions from the plan gate (2026-12-09, under "just do recommended")
- **The sample build.** (Superseded 2026-12-09, see the correction at the top.) It keeps drawing TeamHub-People from the design's legacy logic, unchanged, for now. Moving it onto `values.ts` with a fixture client (A24's model) would have to match about 58 keys pixel for pixel. That is left as a later, separate change. `Page(v)` and `PageAfter(v)` stay pure; only `app/routes/team-people.tsx` calls `useOutletContext`. So the sample does not depend on `_office.tsx`, and the `teamhub-people-*` pixel cases and the canvas gate prove nothing moved.
- **Data.** The page reads and writes only through the client-side `/api` calls the shell already uses (`app/shell/people.ts` with the shell's `call`). So `authorize()`, the session cookie and View as all apply. There is no server-side loader that skips them. After any action the page fetches its own data again (members, permissions, devices, commission), not only the viewer.
- **Refusal words.** Besides `owner_locked`, `own_role`, `owner_only_admin` and `locked`, the View as read-only refusal (A16b, `view_as_read_only`, or whatever code A16b's middleware sends) maps to readable words.
- **Order.** The work is on its own branch, cut from A46a's final head. T3 starts only after A16b (PR 80, which also edits `app/shell/people.ts`) has merged and main is merged in. Main is also merged before `routes.ts` is touched if A24 has landed.

## Tickets
- **T1, the frame contract.** `app/routes/_office.tsx` passes `{ bag, m }` through `<Outlet context>`, with a typed hook (`useOffice()`) and its unit test. Check: `npm run typecheck`, `npm test`, `npm run sample:build`, then the canvas gate's _Shell and TeamHub-People cases.
- **T2, the builder.** `app/pages/team/people/values.ts` (pure) and its unit test, covering every role's view, the GC row, the Commission visibility, the Admin option, the refusal words and the `has*` flags. Depends on T1 for types only. Check: `npx vitest run` on its test.
- **T3, the live page.** `app/routes/team-people.tsx`, the `app/routes.ts` entry, the live client and actions in `app/shell/people.ts`, `app/shell/links.ts` (OLD to REPLACED), the word rows, and an end-to-end test. Depends on T1, T2, A16b merged and A46a's routes. Check: `npm run typecheck`, `npm test`, `npm run words:check`, the end-to-end test, and the `teamhub-people-*` pixel cases unchanged.

## Open questions
- The parts with no server source: peddler licence, crew documents on this page, hand-over, photo recovery, activity log. They stay off, so "screen done" is partial until their tasks land.
