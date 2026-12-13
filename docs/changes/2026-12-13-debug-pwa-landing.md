## 2026-12-13: the home-screen icon opens the page for the signed-in role

- **Bug (Carson, 2026-12-12, screen recording; debug lane):** signed in as Owner/Admin on the iPhone home-screen app (app.rooftecstudio.com), the first launch showed the Dashboard. After the app was swiped away and opened again, a white screen showed for about a second, then the old cream crew page appeared: "Your jobs: No jobs assigned", "Photos on this phone". An Owner should never land there.
- **Root cause:** `public/manifest.webmanifest` had `"start_url": "/crew"`, so every launch from the icon opened the crew page whatever the role. The crew page is client-rendered and let an Owner in, because `owner_admin` holds `job.read`. Nothing in the repository explains why the first launch showed the Dashboard. A likely cause is iOS opening the address the icon was added from, but that is not proven; nobody checked the phone or the live site.
- **Fix:**
  - **Manifest.** `start_url` is `/`. The office layout already lands each role there (`app/routes/_office.tsx:44-52`):
    - signed out: `/sign-in`;
    - Crew: `/crew`;
    - Sales: `/maps`;
    - the Owner, an Admin, the Project manager and the General contractor: the Dashboard.

    `background_color` is `#F4F5F8`, the Dashboard's first paint (`--page-bottom`). Before, it was `#fdead2`, which matched no page.
  - **Service worker** (`public/sw.js`). A navigation to `/` goes to the network and is never cached (FX02). With no answer, a crew phone is sent on to the saved `/crew` page. A crew phone is one where the crew page left the marker `crew` under `/__rooftec-home` in `rooftec-shell-v3` and `/crew` is saved. Any other phone gets an office offline page. The cache name is not bumped, so the pages crew phones have already saved stay.
  - **Marker.** The crew page writes the marker for Crew and removes it for anyone else (`setLaunchHome`, `app/lib/offline.ts`). `saveShell` keeps it. All three sign-outs clear it: the crew page, the old shell (`app/components/Shell.tsx`) and the office frame (`app/shell/signout.ts`, only after the server says OK).
  - **Old icons.** An icon added before this fix keeps `/crew`, because iOS may keep the start address it read at install (not verified; the guard covers both cases). The crew page sends a non-crew person to `/` only when the page was opened straight from the icon: standalone display, a fresh navigation, no referrer, loaded at `/crew` (`app/lib/launch.ts`). A deliberate visit stays, such as the office link on a job (`app/components/ProjectCrew.tsx:83`) or a reload. A signed-out cold launch goes to plain `/sign-in`, which lands by role.
- **Decision for Carson (the lane chose, per the brief):** the General contractor keeps the Dashboard at launch. The brief suggested the phone page for the General contractor, but the role does not hold `job.read` (`server/authorize.ts:54,210`), so `/crew` would show "Your role has no crew jobs." The existing reading also sends them to the Dashboard (`app/routes/dashboard.tsx:9-11`). A General contractor phone page waits for its own task.
- **Tests:**
  - `tests/unit/pwa-launch.test.ts` pins the manifest (`start_url`, scope, display, background), the office loader's role landing, the cold-launch table, and that the marker survives `saveShell`. The new tests failed before the fix.
  - `tests/unit/pwa-launch-sw.test.ts` covers the service worker at `/`: online pass-through with nothing cached; offline on a crew phone goes to `/crew`; offline on an Owner's phone that has a saved `/crew` gets the office page; `/crew` and the canvass phone are unchanged. 7 of 8 failed before the fix.
  - `tests/e2e/pwa-launch.spec.ts` runs at iPhone size (390×844, iPhone user agent, standalone emulated by a `matchMedia` stub, start address read from the manifest). It checks:
    - the Owner lands on the Dashboard;
    - Crew lands on `/crew`;
    - the Owner cold-launching `/crew` goes to the Dashboard;
    - the Owner's deliberate visit to `/crew` stays;
    - Crew offline at `/` opens the crew page.

    It was not run locally (no PostGIS or Docker in this container). In CI it ran: all 6 `pwa-launch` tests passed on `3213474`, the offline crew launch among them.
- **Spec check:** `docs/spec/photo-contract.md:52` asks for home-screen install on the iPhone, and that still holds: a crew phone's icon opens the crew page, online and offline. No spec or plan line says the installed app opens the crew page for every role, so no product rule changes.
- **Open items for Carson:**
  - (a) **Re-add the icon.** Delete the Rooftec icon from the home screen, open app.rooftecstudio.com in Safari, and add it again, so the icon starts at `/`. Until then the old icon still opens `/crew`, and the crew page moves the Owner on to the Dashboard. Expect a cream flash on the way.
  - (b) **The white flash is not proven fixed.** As far as the lane knows, iOS paints its own launch screen (white unless the page sets startup images) until the first page arrives from the network. `background_color` only affects Android's splash screen. The lane removed the extra page on the way (`/crew` before the Dashboard) and matched the colour, but only a check on the phone can say what remains.
  - (c) **An Owner offline with an old icon** still sees the saved crew page: the page cannot ask the server for the role with no connection.
  - (d) **Check redirects on the phone.** The service worker now answers every `/` navigation on a phone that has it. Passing a redirect through is proven in Chromium only. After re-adding the icon, try a signed-out launch and a Crew launch with a connection.
  - (e) **Weak signal.** A crew phone on a weak signal can wait up to 4 seconds at `/` and another 4 at `/crew` before the saved page opens.
  - (f) **Theme colour.** `theme-color` is still cream `#FFF4E2` (`app/root.tsx`, manifest) while the landing page is `#F4F5F8`. Left as is because the crew page is cream. Change it if the status bar should match the Dashboard.
