# A51 inventory: the old (Cream) routes still registered

The list A51 ("Retire the last of the old app", [app plan](rooftec-app-plan.md), stage 11) works from. Written 2026-12-13 as of main `1842d721`; the `/planned/:item` and `/map` rows, the item table and the Links bullet updated by A51 step 1 the same day (main `eaf77933`, [change note](../changes/2026-12-13-a51-step1.md)). File:line references drift as main moves; re-run the searches below before acting on one.

`tests/unit/a51-inventory.test.ts` fails when a route registered under the old-screens layout (`routes/_old-screens.tsx`) has no row in the table below. The check runs one way: a row may stay after its route is gone, so A33 or A41 moving a route does not break it. Remove the row when A51 or the replacing task removes the route.

## What counts as an old route

`app/routes.ts` mounts the old-screens layout three times: the office instance, `old-screens-phone` and `old-screens-public`. Together they hold seven routes, and every one is in the table.

**No other Cream route was found.** No route module outside the old-screens layout imports `app/components/Shell`, `Planned`, `PageHead`, `app/styles/old` or `app/ui/legacy`. Searched with `grep -rnE "components/Shell|styles/old|ui/legacy|components/Planned|components/PageHead" app/routes app/pages app/shell app/kit app/paper`: in `app/pages` it matches only comments, and nothing imports these modules.

## How to read the table

- **Replacement:** the live page that does the route's job today, with its task. "Partial" means a live page does part of the job; "none yet" means no live page does it.
- **Same address:** the replacement keeps the old path (A33, A39). Links from new pages to that path need no change; the replacing task only swaps the module and moves the route out of the old-screens layout.
- **Address goes away:** `/map`, `/properties/:id` and `/planned/*`. Every live (new-page) link to one of these blocks the delete until it is re-pointed, because the navigation guard (`tests/unit/nav-guard.test.ts`) fails a link that 404s.
- **References** are app code first, then tests. "(n)" after a test file means n hits, and the line given is the first.

## The table

| Old path | Module (layout) | Replacement | Still pointing at it (file:line) | What A51 must do |
|---|---|---|---|---|
| `/planned/:item` | `routes/planned.tsx` (office instance) | Partial, over 11 addresses (see the next table): 9 redirect (A51 step 1 added the 3 job tabs, Measure and inspect, and Index Documents); `aerial` has no live page; `team` waits on A46 and A44b, both parked | App: `app/components/Shell.tsx:36`, `:40` (the old Cream sidebar: `SETTINGS_PLANNED` and the Aerial entry; Documents is a live entry to `/index#tab=documents` since A51 step 1); `app/shell/links.ts:81`, `:83` (`OLD`, both still reached: `:81` by a Team Hub link into a conversation, `#chat=…`, which `shellHref` keeps on the old address until A44b, and `:83` by `TeamHub-People`; A51 step 1 re-pointed the other five, which belong to design files in `REPLACED`, to their live pages); the redirect `app/routes/planned.tsx` (`MOVED`, 9 keys). Tests: `tests/unit/shell-links.test.ts:89`, `:104`, `:141`; `tests/unit/nav-guard.test.ts:12`, `:90`, `:134` to `:156`; `tests/unit/old-shell-links.test.ts:4`; `tests/unit/a35a-materials-bag.test.ts:118` (asserts the link is gone; keep it); `tests/e2e/design-cream-shell.spec.ts:13` (12, with comments); `tests/e2e/design-cream-review-lead.spec.ts:98` (2; the second asserts the four job-tab redirects); `tests/e2e/design-cream-review-R3.spec.ts:225` (2); `tests/e2e/a23-tools.spec.ts:207` (2) | **Delete.** A51's file list names `routes/planned.tsx`, `Planned.tsx` and `Shell.tsx`. Drop the `MOVED` redirects with it: nothing was deployed for real use, so there are no bookmarks to keep. First re-point `OLD["TeamHub-People"]` (A46 is parked) and the Team Hub chat fallback (A44b is parked), then delete or re-point the tests listed |
| `/map` | `routes/map.tsx` (office instance) | Partial: `/maps` (A41b) for the map and the drawer; `/canvass` (A42b) for selection, assign, territories (save and retire), licences and export. **Not replaced:** Sales' front door `Field-Sales` (`/sales`, A40, parked). (Territory rename and reassign were never on the old tab, which only saves and retires as `/canvass` does; the link to it is gone, 2026-12-13.) | App, live links (**blocker**): `app/shell/links.ts:73` (`OLD["Field-Sales"]`, reached while A40 is parked). App, other: `app/components/Shell.tsx:60` (A51 step 1 re-pointed `OLD["Canvass"]` and `OLD["Canvass-Phone"]`, both in `REPLACED`, to `/canvass` and `/canvass/phone`); `app/routes/property.tsx:94`, `:111`; comments at `app/routes/maps.tsx:7`, `app/routes/canvass.tsx:7`, `app/routes/dashboard.tsx:9`, `app/pages/maps/values.ts:212`, `:277`. Tests: `tests/e2e/a42-canvass.spec.ts:134` (asserts no link to the old tab); `tests/unit/words-screens.test.ts:226`; `tests/unit/nav-guard.test.ts:91`; e2e `t6-property.spec.ts:40` (2), `t9-export.spec.ts:40`, `mx2-map.spec.ts:118` (4), `mx4-canvass.spec.ts:86` (3), `design-cream-shell.spec.ts:120` (11), `design-cream-2.spec.ts:239` (3), `design-cream-5.spec.ts:460`, `design-cream-review-lead.spec.ts:70` (5), `design-cream-review-R3.spec.ts:145` (2), `design-cream-review-R4.spec.ts:213`, `debug-session-switch.spec.ts:40` (4), `a29-lead.spec.ts:248` | **Delete, no redirect,** once the live link is re-pointed: `Field-Sales` needs a new fallback while A40 is parked (question 2). (The territory link was the second blocker; it went on 2026-12-13.) Re-point `mx2`, `mx4` and `t6` to `/maps` and `/canvass` (plan 5: behaviour tests are re-pointed, not deleted); delete the `design-cream-*` specs. The MapLibre code (`MapView`, `app/map/`) stays. A51 step 1 left the page's own parts that have a live home in place (the Storms tab: `/maps#storms=<day>`; `?building=` with its canvass section: the shared building drawer on `/maps#building=<id>` and `/canvass`; `?new=1`: New lead, `?new=lead`, on any office page; the property list: `/index#tab=properties`). No live link reaches them, and a redirect inside the page would also fire on its own tab and dot clicks and break `mx2`, `mx4` and `t6` before they are re-pointed, so they go with the delete |
| `/properties/:id` | `routes/property.tsx` (office instance) | **None yet.** No artboard draws a property page. Its writes (location `PATCH /api/properties/:id/location`, structures `POST …/structures`, roof history `POST …/history`; `server/properties.ts:221`, `:239`, `:397`) have no new screen | App, live links (**blockers**): `app/pages/shared/building-drawer.ts:210` (`propHref`); `app/pages/maps/values.ts:233`, `:336` (Maps cards); `server/search.ts:153` (header search hit). App, old: `app/components/BuildingPanel.tsx:93`, `:118`; `app/components/PropertyPanel.tsx:88`; `app/routes/map.tsx:252`; `app/components/Shell.tsx:60`. Tests: `tests/unit/building-drawer.test.ts:240`; `tests/unit/maps-values.test.ts:440`; e2e `design-cream-shell.spec.ts:166`, `design-cream-2.spec.ts:315` (2), `design-cream-5.spec.ts:474` | **Delete,** after (1) the property writes get a home on a new screen (A41 owns them; `open-items.md:293` holds Sales' and the Project manager's writes until then), and (2) the four live links point there, or to `/maps` or `/index#tab=properties`. Re-point the two unit tests. A51 cannot finish while this has no home |
| `/projects/:id/studio-import` | `routes/project-studio-import.tsx` (office instance) | **None yet.** No artboard and no plan task: Roof Layer Studio intake is a side task (draft 1 and follow-up, 2026-12-10, `docs/tasks/studio-intake-draft1.md`, `studio-intake-followup.md`). The Measure tab (A30) shows the confirmed lines ("Studio model total", `app/pages/project/measure/bag.ts:535`) but has no import control | App: nothing links to it; it is reached only by typing the address. `tests/unit/client-bundle.test.ts:290`; `tests/unit/debug-field-words.test.ts:214`; `tests/e2e/studio-intake.spec.ts:75` | **Keep the function, re-home it.** The old-screens layout goes in A51, so this page must move into the office layout (dressed in the kit) or become a control on the Measure tab. Which one is a question for Carson (below). Its server routes (`server/studio-intake.ts:250` to `:323`) stay |
| `/projects/:id/agreement` | `routes/project-agreement.tsx` (office instance) | **None yet** (same address): A33. The engine (A33a) and papers (A33b1 to A33b3) are merged; the screen parts (A33c, A33d) are not. A33 "retires `project-agreement.tsx` and the agreement components" | App, all on the same address and fine as they are: `app/shell/ProjectFrame.tsx:113`; `app/pages/project/payments/bag.ts:224`; `server/paperwork-dates.ts:65` (Dashboard and Reports date rows); `app/sample/addresses.ts:166`; `app/shell/links.ts:97`, `:120` (`OLD_JOB_TAB`, `PROJECT_TAB`); old: `app/components/ProjectTabs.tsx:24`. Tests: `tests/visual/cases-a7b.ts:19`; `tests/e2e/canvas-gate/pages.ts:50`; `tests/e2e/t13-agreement.spec.ts:257`, `t13-review-agreement.spec.ts:184`, `design-cream-review-R1.spec.ts:255` (5), `design-cream-4.spec.ts:342` (2), `design-cream-7.spec.ts:185`, `design-cream-shell.spec.ts:169`; unit and integration tests that assert the href (`a28-overview-bag`, `a31a-quote-bag`, `dashboard-bag`, `reports-values`, `a26-dashboard`) need no change | **Nothing, if A33 lands first:** A33 moves the route into the office layout and deletes the old module. A51 checks it is gone and drops `"Project-Agreement"` from `OLD_JOB_TAB` (`links.ts:97`). If A33 has not landed, A51 waits for it (A33 is in A51's dependency range) |
| `/crew` | `routes/crew.tsx` (`old-screens-phone`) | **None yet** (same address): A39. **A39 is parked** ("Owner first", Carson 2026-12-09), and A51's dependency line excludes A39 | App, same address: `app/shell/links.ts:71`, `:130`; `app/sample/addresses.ts:73`; `app/paper/landing.ts:6`; the redirects `app/routes/_office.tsx:49` and `app/routes/document.tsx:24` (crew role to `/crew`), `app/components/Shell.tsx:116`; `app/components/ProjectCrew.tsx:83`; offline: `app/lib/offline.ts:46`, `:117`, `app/lib/launch.ts:19`, `public/sw.js:79`. Tests: `tests/visual/cases-a8b.ts:42` (4); unit `pwa-launch-sw.test.ts:57` (9), `pwa-launch.test.ts:24` (3), `a24-landing.test.ts:19`, `words-screens.test.ts:145` (3), `shell-links.test.ts:186`, `a8b-cases.test.ts:74` (2); e2e `t8-photos.spec.ts:188` (7), `pwa-launch.spec.ts:86` (8), `design-cream-5.spec.ts:312` (6), `design-cream-review-R4.spec.ts:85`; `tests/e2e/canvas-gate/pages.ts:32` | **Keep** while A39 is parked. A51's delete list removes the old-screens layout and the old styles, which this screen still uses. That conflict is a question for Carson (below). Whatever he decides, `/crew` keeps its address and its offline engine |
| `/*` | `routes/not-found.tsx` (`old-screens-public`), with the layout's `ErrorBoundary` (`app/routes/_old-screens.tsx`) | **None yet.** No artboard draws a 404 page, and no plan task names one | Every unknown address. Tests: `tests/unit/nav-guard.test.ts:18` (its `where()` treats this leaf as "none"); `tests/unit/paper-layout.test.ts:19` to `:21` (route order); `tests/unit/debug-error-words.test.ts:7` (the old boundary) | **Keep the function, re-home it.** The 404 today is the plain status line `StatusLine` from `app/shell/route-error.tsx` (the same line the office frame's `RouteError` draws), shown under the old fonts. A51 must give the catch-all and the error boundary a layout that survives (the paper layout, `routes/_paper.tsx`, draws no shell, so it is the nearest fit), then delete the old-screens layout. No artboard draws a 404, so its look is question 3. Update `paper-layout.test.ts` and `debug-error-words.test.ts` with it |

### `/planned/:item`, item by item

The items are `PLANNED` in `app/components/Planned.tsx` and the keys of `MOVED` in `app/routes/planned.tsx:10`. The `task` values in `Planned.tsx` (T15 to T17) are IDs from the old plan, not app-plan tasks.

| Item | Today | Live home and task |
|---|---|---|
| `/planned/dashboard` | Redirect to `/` | Dashboard, A25a |
| `/planned/productivity` | Redirect to `/reports` | Reports, A48b |
| `/planned/calendar` | Redirect to `/tools/cal` | Tools, Calendar, A22/A23 |
| `/planned/planner` | Redirect to `/tools/tasks` | Tools, Tasks, A21/A23 |
| `/planned/materials` | Redirect to `/pipeline` (A51 step 1) | `/projects/:id/materials`, A35a. The address names no job, so it goes where `newAddress` sends a project link without one |
| `/planned/production` | Redirect to `/pipeline` (A51 step 1) | `/projects/:id/production`, A36a-1 (same) |
| `/planned/closeout` | Redirect to `/pipeline` (A51 step 1) | `/projects/:id/closeout`, A37 (same) |
| `/planned/inspection` | Redirect to `/pipeline` (A51 step 1) | `/projects/:id/measure`, A30 ("Project: measure and inspect"; the checklist is drawn there, `app/pages/project/measure/writes-inspection.ts`) (same) |
| `/planned/documents` | Redirect to `/index#tab=documents` (A51 step 1) | `/index`, Documents tab, A47. The Cream sidebar's Documents entry leads there too |
| `/planned/aerial` | Planned page ("an internal draft panel from public aerial imagery", old-plan T16) | **No live page found.** `/maps` (A41b) shows the aerial photo for viewing only, which is not the draft panel. No app-plan task names the panel |
| `/planned/team` | Planned page | Team Hub People, A46 (**parked**, Owner first). `/team` (A45) is live for Customers only |

## Routes with no replacement yet

| Route | Task that would build it | Holds |
|---|---|---|
| `/properties/:id` | A41 (its "done when" line retires `property.tsx`; CURRENT_STATE: "waits for A42 and for a home for the property writes") | **Waits on an open item** at `docs/plan/open-items.md:293` (under "Questions for Carson from the second pass", A15 review round 2): Sales' and the Project manager's property writes stay refused until A41 builds the property edit screens. No artboard draws those screens |
| `/projects/:id/studio-import` | **No plan task found.** Studio intake was approved as a side task (2026-12-10) | Where it lives after A51 is undecided: question 1 below |
| `/projects/:id/agreement` | A33 (screen parts A33c, A33d) | None. A33 is in A51's dependency range |
| `/crew` | A39 | **Parked** (Owner first, 2026-12-09); A51 does not wait for it: question 2 below |
| `/*` | **No plan task found.** It falls to A51, which deletes the layout it sits in | Its look: question 3 below |

And the parts of partly replaced routes that have no new home:

| Part | Route | Task | Holds |
|---|---|---|---|
| ~~Rename and reassign a territory~~ | ~~`/map?tab=canvass`~~ | **Not a part of `/map` (2026-12-13, A42 follow-up).** The old Canvass tab (`app/components/CanvassPanel.tsx`) only saves and retires a territory, as `/canvass` does; it never renamed or reassigned one. The link that sent people there is gone. A rename and reassign control is new work that needs Carson's design (the server's `PATCH /territories/:id` already takes `name` and `assignedTo`) | Carson's design for the control; nothing in A51 waits on it |
| Sales' front door (`Field-Sales`) | `/map` | A40 | **Parked** (Owner first, 2026-12-09) |
| Team and permissions | `/planned/team` | A46 | **Parked** (Owner first, 2026-12-09) |
| Team Hub conversations (`#chat=…` links) | `/planned/team` | A44b | **Parked** (Owner first, 2026-12-09) |
| Internal aerial draft panel | `/planned/aerial` | **No plan task found** (old-plan T16) | None: the Planned page only describes it, so deleting it loses no function |

**"Needs Carson decision":** no row in the app plan carries that phrase (`grep -n "Needs Carson decision" docs/plan/rooftec-app-plan.md` finds nothing; the only "Needs Carson" row is A54). The real holds on this list are the parked tasks (A39, A40, A44b, A46), the open item at `open-items.md:293`, and the three questions below.

## Questions for Carson

1. **Studio import after A51.** `/projects/:id/studio-import` has no artboard and no app-plan task: the plan does not name it, and the decision register records only the side task (2026-12-10, `docs/decisions/decision-register.md:2497`). The layout it sits in goes away in A51. Should it become a control on the Measure tab, or a page of its own inside the office frame?
2. **Parked tasks and A51.** A51 does not wait for A39, A40, A44b or A46 (Owner first, 2026-12-09), yet four old addresses stand in for them, and three of those addresses go away in A51:
   - `/crew` (A39) uses the old-screens layout and the old style files, which A51 deletes;
   - `Field-Sales` falls back to `/map` (A40);
   - `TeamHub-People` and Team Hub chat links fall back to `/planned/team` (A46, A44b).

   Either A51 keeps a small old-screens remnant for these until each task lands, or A51 points each one at a live page (for example `/maps` and `/team`) and drops the old screen, or A51 waits. Which?
3. **The 404 page.** No artboard draws one. Is the plain status line ("404 Not found") under the new base styles enough, or should the design draw a 404 first?

## Other A51 preconditions (not routes)

These are A51 gates from the plan that this table does not cover. Today's state:

- **The access matrix** (plan 1.4, near line 235: "A51 fails if any area is still without a row"). `tests/unit/access.test.ts:75` `PENDING` holds 5 cells (four Sales "own" cells and `general_contractor:pricebook`); A51 fails while one remains.
- **The server-route sweeps** (plan 4.1, near line 1099: "A51 fails if any registered route is left out of the sweep"). These sweeps cover server API routes, not the page routes in this file. The General contractor and Crew sweeps are in `tests/integration/a15-sweeps.test.ts`.
- **Open items.** `docs/plan/open-items.md` holds 291 list lines today; A51 cannot start while it has one (plan 4.1).
- **Links.** Delete the old-screen addresses in `app/shell/links.ts` (`OLD` and `OLD_JOB_TAB`). A51 step 1 added `Project-Payments` to `REPLACED`, removed its `OLD_JOB_TAB` entry and its `SAME_ADDRESS` line in `tests/unit/nav-guard.test.ts` (the guard's bite test now covers it), and re-pointed every `OLD` entry of a replaced file that named an old Planned page or the old map. Left: `OLD_JOB_TAB["Project-Agreement"]` (add `Project-Agreement` to `REPLACED` once A33 lands, then remove the entry) and the three `OLD` entries that still lead to an old screen (`Field-Sales`, `TeamHub` chat links, `TeamHub-People`). After that the navigation guard has no "old" kind left to test.
- **Other places searched.** `.github/`, `scripts/` and `public/` hold none of the seven paths, apart from the `/crew` lines in `public/sw.js` cited in the table; `public/manifest.webmanifest` starts at `/`.

## Discrepancy found

`CURRENT_STATE.md:325` lists "Roof Layer Studio intake, draft 1 … not merged", but `/projects/:id/studio-import` is registered on main (`app/routes.ts:22`). The clone used here is shallow, so where the route came from was not confirmed. Left for the coordinator to correct.

## Searches used

Run from the repository root; each skips `docs/`.

- Old routes: read `app/routes.ts`.
- `/planned`: `grep -rnE "/planned(/|\b)" app server tests scripts public`
- `/map` (not `/maps`): `grep -rnP "/map(?![s\w])" app server public` and the same over `tests`
- `/properties/`: `grep -rn "/properties/" app server tests | grep -v /api/properties`
- `/agreement`, `studio-import`, `/crew`: the same pattern for each
- Redirects: `grep -rnE "(redirect|navigate)\(" app server`, filtered to the paths above
