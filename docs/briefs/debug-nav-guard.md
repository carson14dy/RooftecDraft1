# Brief: Debug: navigation guard and the Cream sidebar's stale links

Project: Rooftec
Tier guess: M (a new guard test, plus two small fixes in old-screen files)
Skill stack: Bug fix

## Goal
No office link can lead to an old (Cream) screen when its new page is live, and a test fails the moment one does. Today the old Cream sidebar, which every remaining old screen draws, still sends Dashboard and Productivity to "Planned" pages, though `/` and `/reports` are live.

## Why
Carson clicked Price book and Canvass on the live site and landed on Cream screens: those nav entries were missing from `REPLACED` in `app/shell/links.ts` (fixed in PRs 165 and 170). The existing check (`tests/unit/shell-links.test.ts:78`) only asks whether the first path segment is in `app/routes.ts`, so `/pricebook` (old) and `/pricebook` (new) looked the same. The debug lane's crawl of the production build (2026-12-12, every role at 1280 and 390 px) found the bugs below.

## Scope
- In:
  1. **Guard test**, new file `tests/unit/nav-guard.test.ts`. It imports `app/routes.ts` and matches addresses with `matchRoutes` from `react-router` (vitest can import the config: checked). A route is "new" when its match chain has no `routes/_old-screens.tsx` layout and its leaf is not `routes/not-found.tsx`. A route is "old" when the chain holds `routes/_old-screens.tsx` and the leaf is not `not-found`.
     - (a) **New page exists, link goes old.** Inputs: every `hr(v, "File", "#…")` call in `app/ui/generated/**`, plus every `FILES` entry from `app/sample/addresses.ts` with `#job=P-9`, `#doc=d-1` and `#customer=c-1` fragments and no fragment. For each input where `newAddress(file, hash)` matches a new route, `shellHref(file, hash)` must match a new route too, and the same route file. One named exception: `TeamHub` with `#chat=…` stays old until A44b (see `shell-links.test.ts:202`).
     - (b) **Replaced, so no 404.** Every file in `REPLACED`, with and without a job fragment, gives a `shellHref` that matches a route other than `not-found`.
     - (c) **No 404 at all.** Every input from (a) gives a `shellHref` that matches a route other than `not-found`.
     - (d) **The guard bites.** Write the check as a function that takes the replaced set (`shellHref`'s third argument). Run it with `REPLACED` minus `Pricebook` and expect a violation naming `Pricebook`. Do the same for `Canvass`.
     - (e) **No hard-coded old links.** Scan `app/pages/**` and `app/shell/**` for literal addresses in `href="…"`, `` href={`…`} ``, `to="…"`, `navigate("…")` and `redirect("…")`. None may match an old route, except an allowlist that gives a reason per entry. Seed the allowlist with `app/pages/canvass/CanvassPage.tsx` `/map?tab=canvass` ("Rename or reassign a territory": no new control yet, docs/briefs/maps-retire-old-map.md line 23). Strip comments before scanning.
  2. **Fix: the Cream sidebar** (`app/components/Shell.tsx` `NAV`, lines 47-65). The `dashboard` entry leads to `/`, and the `productivity` entry leads to `/reports`. Both become live entries (`planned: false`, no "Planned" chip). Keep their label and icon, and keep `current` true on `/`, `/planned/dashboard`, `/reports` and `/planned/productivity` respectively. Do not add, remove or reorder entries.
  3. **Fix: the old Planned pages of live pages** (`app/routes/planned.tsx` `MOVED`, line 10). Add `dashboard: "/"` and `productivity: "/reports"`, so a bookmark or old link reaches the live page. The existing `calendar` and `planner` redirects are the pattern.
  4. **Regression tests that fail before fixes 2 and 3:** a unit test that the Cream `NAV`'s dashboard entry has `to === "/"` and `planned === false`, and its productivity entry `to === "/reports"`; and a unit test that calls the `planned.tsx` loader with `item: "dashboard"` and `"productivity"` and gets a redirect to `/` and `/reports`. Put them in the guard file or beside the existing Shell or planned tests, wherever those live.
- Out:
  - `app/shell/links.ts` and `app/routes.ts`: no edits (shared with feature lanes). `Maps`, `Project-Payments` and `SignIn` are absent from `REPLACED` but already resolve to the right page; leave them.
  - Every deliberate Cream fallback with no new page: `/properties/:id`, `/planned/team` (People, Message team), the Agreement, Production and Closeout job tabs, `/crew`, `/l`, and studio import.
  - Console 403 and 409 responses on Settings, Tools and the Dashboard (page behaviour, not navigation).
  - No redesign, and no change to the generated design files.

## Context pointers
- `app/shell/links.ts` (`OLD`, `REPLACED`, `FIXED`, `newAddress`, `shellHref`); `app/routes.ts`; `app/ui/runtime.ts:31` (`hr`)
- `tests/unit/shell-links.test.ts` (patterns: `frameLinks()`, the `ROOT` and `read` helpers)
- `app/components/Shell.tsx:33-65`, `app/components/Planned.tsx` (`PLANNED_NAV`, `plannedItem`), `app/routes/planned.tsx:9-16`

## Constraints
- No new dependencies. Tests are Vitest. No model names anywhere. Comments in the repository's plain style.
- Any test that pins the Cream sidebar's planned entries or the Planned page's item list and changes because of this fix: update it, and list it in the report.

## Acceptance checks
- [ ] `npx vitest run tests/unit/nav-guard.test.ts` passes, and its (d) cases show the guard catches a missing `Pricebook` or `Canvass`.
- [ ] With fixes 2 and 3 stashed, the regression tests from 4 fail.
- [ ] `npm run typecheck` and `npm test` exit 0.
- [ ] `npm run words:check` exits 0 (if any visible text changed).

## Open questions
- None. Decisions sit with the coordinator.
