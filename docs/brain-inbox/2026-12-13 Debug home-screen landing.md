---
publish: false
type: session
project: Rooftec
date: 2026-12-13
tier: L
status: parked
---
# 2026-12-13 Debug home-screen landing

**Who:** Explore (recon), builder x3 (app, service worker, e2e), checker x3, reviewer x2, fixer x1. Advisor gates: plan gate used. Coordinator reported the done gate status as not stated (unchecked).
**What:** A home-screen icon launch now opens the page for the signed-in role. Before, every icon launch opened the crew page. The offline service worker answers "/" network-first and never caches it. Offline, only a crew phone is sent to its saved /crew page. Old icons that cold-launch /crew send non-crew roles to "/" (app/lib/launch.ts).
**When:** 2026-12-13. Commits on claude/debug-pwa-landing, newest first (git log --oneline -5): c0c8c2c4 task record; 5bd577de CURRENT_STATE line; 3a07530c keep the crew launch marker through saveShell and forget it at every sign-out; 93f9cba6 iPhone-size launch test and change note; 264da319 launch opens the page for the signed-in role. Pull request 198 (coordinator's report; CI state unchecked).
**Where:** Repo /home/user/RooftecDraft1, branch claude/debug-pwa-landing. Files named by the coordinator: public/manifest.webmanifest (start_url "/" instead of "/crew"), public/sw.js, app/lib/launch.ts, app/routes/_office.tsx (office layout lands roles), the crew page (writes the marker "/__rooftec-home"="crew" into cache rooftec-shell-v3), saveShell (keeps the marker), and the three sign-out paths (clear the marker). Remaining file list (unchecked).
**Why:** public/manifest.webmanifest had start_url "/crew", so every home-screen icon opened the old crew page for every role.
**How:**
- Cause: the manifest start_url was "/crew".
- Fix: start_url "/"; the service worker answers "/" network-first and never caches it; offline, a crew phone with the marker goes to its saved /crew page; old icons are redirected by app/lib/launch.ts. The cache name was not bumped, so crew phones keep their saved pages.
- Lesson: a cache "keep set" cleanup (saveShell) silently deletes any new cache key that is not in the keep set. Review caught it; the offline e2e test would have caught it too.
- Checks that ran (coordinator's report): unit tests 5,580 passed; typecheck clean; secret scan, licence list and constants check pass.
- Not run: end-to-end tests (no PostGIS locally). First e2e run is on CI (unchecked).
- Verify again: npm test; npm run typecheck; npm run test:e2e (needs DATABASE_URL and BETTER_AUTH_SECRET).

## Decisions for Carson's yes
- General contractor keeps the Dashboard as landing. Reason: the role lacks job.read, so /crew refuses it. Proposed by the coordinator's lane; Carson to confirm.
- No cache-name bump. Reason: keeps crew phones' saved pages. Proposed by the coordinator.

## Next
- Carson re-adds the home-screen icon (old icons keep the install-time start_url on iOS).
- Check the white flash on the phone at launch. The iOS launch screen cannot be proven in Chromium.
- Open: an Owner who is offline with an old icon still sees the saved crew page.
- Wait for CI on PR 198 (first run of the e2e suite); merge only on green.
