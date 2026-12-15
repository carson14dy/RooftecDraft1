# Brief: Owner 7: the installed app opens straight to the new Dashboard, no cream screen

Project: Rooftec
Tier guess: M
Skill stack (DYT Brain, Skill stacks): Bug fix

## Goal
When the Owner opens the installed home-screen app (or loads its start address, or an old icon's `/crew`), the first page drawn after the iOS splash is the new office-frame Dashboard (or the job's Production tab). No Cream-design page ("Today", "Opening today's jobs…") is ever drawn on the Owner's way in.

## Why
Carson, 2026-12-15, screen recording on his iPhone: "The cream still shows up right away. I don't want that." The recording shows the iOS splash in cream, a blank cream screen, the old crew "Today" page fading in, and only then the Dashboard.

What the code shows:
- `public/manifest.webmanifest` already starts at `/` (debug lane, `docs/changes/2026-12-13-debug-pwa-landing.md`). Carson's icon was added before that, so it still opens `/crew`.
- `/crew` (`app/routes/crew.tsx`) is drawn on the server for everyone. It moves the Owner on (`ownerCrewHome`, PR 250) only after `/api/me` answers in the browser. That is a client hop after the Cream page has painted.
- `theme_color` (manifest) and the `theme-color` meta (`app/root.tsx`) are still cream `#FFF4E2`.

## Scope
- In:
  - The server answers the Owner's document request for `/crew` with a 302 to `ownerCrewHome`'s target (Dashboard `/`, or `/projects/<id>/production` for a UUID `?job=`), before any HTML. This is an Express `GET /crew` handler ahead of the React Router handler, so the crew route gets no loader and offline crew phones are unchanged.
  - PR 250's exception stays. The browser cannot tell the server about photos waiting in IndexedDB, so a small cookie (`rooftec_photos_waiting=1`, not HttpOnly, path `/`) is kept in step:
    - by the crew page whenever it lists the phone's photos;
    - once by the office layout on load, which covers phones that already hold photos at deploy.

    While the cookie is set, the server lets `/crew` draw, and the page's own check decides as before. When that check sends the Owner on, it clears a stale cookie.
  - `theme_color` and the root `theme-color` meta use the new frame's page colour (`--page-bottom`, `#F4F5F8`), the same as `background_color`.
  - Tests:
    - Unit: the manifest colours, the root meta, the cookie helpers and the server redirect decision.
    - Playwright: the Owner's `GET /crew` is a 302 with the right `Location` and no redirect while the cookie is set. A context with JavaScript off shows the Dashboard, no "Opening today", and a body that is not cream, for both the start address and `/crew`. Crew still gets 200 at `/crew`.
- Out:
  - Deleting crew code.
  - Other non-crew roles on an old icon, which keep the client hop.
  - `apple-touch-startup-image` (per-device PNGs).
  - The service worker cache name.
  - Pixel references.

## Context pointers
- Files and folders:
  - `public/manifest.webmanifest`, `app/root.tsx`;
  - `app/routes/crew.tsx`, `app/lib/launch.ts`;
  - `app/routes/_office.tsx`;
  - `server/app.ts` (`createRequestHandler`, `viewerSource`, `readViewer`, `headersOf`);
  - `public/sw.js`;
  - `tests/unit/pwa-launch.test.ts`, `tests/e2e/pwa-launch.spec.ts`.
- Prior decisions:
  - `docs/changes/2026-12-13-debug-pwa-landing.md`;
  - PR 250 (Owner finish: crew parked, `ownerCrewHome`).
- Pattern to follow: the office layout's role redirects in `app/routes/_office.tsx` loader.

## Constraints
- No new dependencies. No migration. No change to the service worker's cache name or to the crew phone's offline path.
- Crew code stays. Other roles' behaviour stays.
- No customer data, screenshots or video frames in git. Commit messages name no AI model.

## Acceptance checks
- [ ] `npm run typecheck` exits 0
- [ ] `npm test` exits 0, `tests/unit/pwa-launch.test.ts` included
- [ ] `npx playwright test tests/e2e/pwa-launch.spec.ts` passes in CI (needs DATABASE_URL)
- [ ] The Owner opening the start address or `/crew` sees the Dashboard as the first document, with no cream page in between

## Open questions
- None blocking. iOS keeps the splash colour and start address it read at install, so Carson re-adds the icon once after the deploy.
