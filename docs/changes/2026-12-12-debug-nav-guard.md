## 2026-12-12: Debug: navigation guard and the Cream sidebar's stale links

The navigation and routing debug lane, started by the coordinator at Carson's request ("I need you to send debugging lanes" / "And find fixes", 2026-12-12). Carson had clicked Price book and Canvass on the live site and landed on old Cream screens: those nav entries were missing from `REPLACED` in `app/shell/links.ts` (fixed in PRs 165 and 170). This change adds a test that catches that class of bug, and records what the lane's walk of every route found. The walk found two stale Cream links; the same fix reached main first through the parallel [old shell links](2026-12-12-debug-old-shell-links.md) lane, so this branch takes main's version and adds only the guard. Brief: [debug-nav-guard](../briefs/debug-nav-guard.md).

### How the walk was done
- **Build and data.** The production build (`npm run build`, then `node server/index.js`) ran against a local PostgreSQL 16 with PostGIS 3.4, with synthetic data only: one company from `server/cli.js bootstrap`, one user per role (Owner/Admin, Project manager, Sales, General contractor, Crew) and two invented jobs.
- **What was driven.** Playwright opened every route in `app/routes.ts` for each role at 1280 and 390 px, followed every in-page link one level deep, and clicked every nav tab through client-side navigation. It also checked back, forward, refresh on each new route, and a new → old → back → forward trip.
- **Not checked.** The live site was never opened.

### Bugs found
1. **The old Cream sidebar sent Dashboard and Productivity to "Planned" pages.** Every remaining old screen draws this sidebar: `/map`, `/properties/:id`, `/projects/:id/agreement`, `/projects/:id/studio-import` and `/planned/*`. Its "Dashboard · Planned" led to `/planned/dashboard` and its "Productivity · Planned" to `/planned/productivity`, though the Dashboard (`/`, A25a) and Reports (`/reports`, A48b) are live.
   - Repro: sign in as the Owner, open `/map`, and click Dashboard in the left sidebar. A Cream "not built yet" page opens.
   - **Fixed on main** by the [old shell links](2026-12-12-debug-old-shell-links.md) lane: Dashboard leads to `/`, and a live Reports entry replaces Productivity.
2. **`/planned/dashboard` and `/planned/productivity` still answered with the "not built yet" page**, for a bookmark or any old link.
   - **Fixed on main** by the same lane: they redirect to `/` and `/reports` (`app/routes/planned.tsx`), as `/planned/calendar` and `/planned/planner` already redirect to Tools.
3. **The guard was too weak to catch the Pricebook and Canvass bug.** The A4 check (`tests/unit/shell-links.test.ts`) only asked whether a link's first path segment appears somewhere in `app/routes.ts`, so the old `/pricebook` and the new `/pricebook` looked the same.
   - **Fixed:** the new `tests/unit/nav-guard.test.ts` matches real route patterns from `app/routes.ts`. Where a design link's new page is live, the link must reach that page and not an old-screens route.
   - It also checks that no link 404s and that every replaced page resolves.
   - It scans the new pages and the shell for hard-coded old-screen addresses, with an allowlist that gives a reason for each entry.
   - It proves it bites: with `Pricebook` or `Canvass` taken out of `REPLACED`, it fails.

### What the walk found clean
- **Nav for each role.** The office nav shows the same eight tabs for the Owner/Admin, Project manager, Sales and General contractor, and each tab reaches its new page. Team Hub goes through `/team` to `/team/customers`. Sales' Dashboard goes to `/maps` (`app/routes/_office.tsx:50`, as designed). Crew are sent to the crew phone (`/crew`) from every office address.
- **No 404s.** No link on any page leads to a 404.
- **Phone width.** No page scrolls sideways at 390 px.
- **History.** Back, forward and refresh keep the address and the page.

### Routes still under `_old-screens`, and whether a new screen exists
| Route | New screen? |
|---|---|
| `/planned/dashboard`, `/planned/productivity` | Yes (`/`, `/reports`): now redirect there |
| `/planned/calendar`, `/planned/planner` | Yes (Tools): already redirect |
| `/planned/aerial`, `/planned/documents`, `/planned/inspection`, `/planned/production`, `/planned/closeout`, `/planned/team` | No |
| `/planned/materials` | Only per job (`/projects/:id/materials`); the planned page names no job, so it stays |
| `/map` | Partly: `/maps` and `/canvass` are live, but territory rename and reassign have no new control. The new Canvass page's "Rename or reassign a territory" link goes here on purpose ([maps-retire-old-map](../briefs/maps-retire-old-map.md), step 2) |
| `/properties/:id` | No (the new Maps page's "Open property" goes here) |
| `/projects/:id/agreement`, `/projects/:id/studio-import` | No |
| `/crew` (the crew phone) | No (A39) |
| `/l` (the customer's link) | No (A34) |

### Open items for Carson (not fixed: page behaviour outside navigation, or a product decision)
- **Console errors on page load** (no broken screen; each is an expected "no" that the page logs as an error):
  - `GET /api/tools/booking-contact` returns 409 on Tools and on Settings → Rates for the Owner, Project manager and Sales.
  - `GET /api/company/rates` returns 403 on Settings → Rates for the Project manager, Sales and General contractor.
  - `GET /api/home/leads` returns 403 on the Dashboard for the General contractor.
- **Nav entries that are the same for every role.** All eight tabs show for the General contractor, Canvass and Pricebook among them; each page then says what the role may see. Whether a tab should be hidden by role is a product decision, not a navigation bug.
- **`SignIn#state=invite` leads to `/sign-in`, not `/set-password`.** Only the unbuilt People page (`TeamHub-People`) draws that link today, so nobody can reach it. The fix is to add `SignIn` to `REPLACED` in `app/shell/links.ts`, a shared file this lane leaves to the feature lane that builds People (A44b).
- **Stale entries in `links.ts`.** `Maps`, `Project-Payments` and `SignIn` are absent from `REPLACED` but already resolve to the right page, so they were left alone: `links.ts` is shared with feature lanes. The new guard will fail if one of them stops reaching its live page.

### Dated lines (the debug lane, 2026-12-12)
- 2026-12-12. **Merged with the parallel fix.** Main's `Shell.tsx`, `planned.tsx` and e2e specs were taken whole. The only change kept here outside the tests is `export` on `MOVED` in `app/routes/planned.tsx`, so the guard can read it. This branch's own regression test was dropped in favour of main's `tests/unit/old-shell-links.test.ts`.
- 2026-12-12. **Tests:** new `tests/unit/nav-guard.test.ts`, which also checks the Cream sidebar's `NAV` against the routes and against `MOVED`. No existing test edited.
- 2026-12-12. **The guard's allowlists.** `SAME_ADDRESS` lists `Maps`, `SignIn` and `Project-Payments`, which reach their live page without being in `REPLACED`. `KNOWN` lists `SignIn#state=invite` (see the open items). The hard-coded-link list holds only the Canvass territory link. Each entry gives its reason, and the test fails once an entry stops being needed.

### Checks (local, Node 22; CI on Node 26 is the evidence)
- `npx vitest run tests/unit/nav-guard.test.ts`: 6 passed, including the cases where `Pricebook` and `Canvass` are taken out of `REPLACED` and the guard must fail.
- `npm run typecheck`: clean. `npm run words:check`: 6332 keys, each with its twin.
- After merging main: `npx vitest run tests/unit/nav-guard.test.ts tests/unit/old-shell-links.test.ts tests/unit/shell-links.test.ts`: 29 passed. `npm run typecheck`: clean. `npm test`: 286 files passed, 1 skipped; 5382 tests passed, 5 skipped, 1 todo..
- `npm test`: 286 files passed, 1 skipped; 5374 tests passed, 5 skipped, 1 todo.
- e2e against the production build: `a4-office-links` and `mx2-map`: 6 passed.
- **Production build, after the fixes.** For the Owner/Admin, Project manager, Sales and General contractor, `/map`'s sidebar links Dashboard to `/` and Productivity to `/reports`. `/planned/dashboard` lands on `/` (Sales: `/maps`), and `/planned/productivity` lands on `/reports`.
