# Task record: Debug: the home-screen icon opens the page for the signed-in role

This is the G7 record. It holds measured values only; anything not measured says so.

| Field | Value |
|---|---|
| Task | The installed iPhone app (Owner/Admin) opened the old cream crew page on a second launch, after about a second of white screen. |
| Approved | Carson DeYoung, 2026-12-12 (screen recording), through the coordinator's debug lane brief. |
| Branch | `claude/debug-pwa-landing`, from main at `0b098210`; PR 198. |
| Tier | L: it touches role landing and the offline service worker (photo-contract.md). The advisor plan gate was used before building, and the done gate before the PR was marked ready. |
| Goal and files | See the [change note](../changes/2026-12-13-debug-pwa-landing.md). Files: `public/manifest.webmanifest`, `public/sw.js`, `app/lib/launch.ts` (new), `app/lib/offline.ts`, `app/routes/crew.tsx`, `app/components/Shell.tsx`, `app/shell/signout.ts`, `tests/unit/pwa-launch.test.ts`, `tests/unit/pwa-launch-sw.test.ts`, `tests/e2e/pwa-launch.spec.ts`, this record, the change note, CURRENT_STATE.md. |
| Effort, provider wait, user wait | Not measured |
| Wall clock | Not measured |
| Cost | $0: no paid service and no package added. |

## Checks and defects

| Check | Result |
|---|---|
| `tests/unit/pwa-launch-sw.test.ts` before the service-worker change | 7 failed, 1 passed |
| `tests/unit/pwa-launch.test.ts` before the app change | failed (the module did not exist) |
| Reviewer, round 1 | BLOCKER: `saveShell` deleted the crew marker right after it was written, so an offline launch at `/` never opened the crew page. SHOULD-FIX: the sign-outs did not clear the marker. NIT: the redirect path did not clear it. |
| Marker tests before the fix | 5 failed, 8 passed |
| Reviewer, round 2 | all three findings fixed; no new issue |
| `npx vitest run` on the launch, launch-sw, canvass-phone-sw and shell-signout tests | 33 passed |
| `npm run typecheck` | exit 0 |
| `npm test` | 298 files passed, 1 skipped; 5,580 tests passed |
| `npm run secrets:check` | no credentials found (2,503 files) |
| `npm run licenses:check` | 182 production packages, no copyleft |
| `npm run constants:check` | 4 generated files match |
| `tests/e2e/pwa-launch.spec.ts` | not run locally (no PostGIS, no Docker daemon). CI on `3213474`: 6 passed, the offline crew launch among them; the whole end-to-end job had 249 passed and 1 skipped |
| CI on `3213474` | every job passed or was skipped by path; the PR is mergeable |
| White flash on the iPhone | not run: needs Carson's phone |

## Exit lines

No rev 17 exit line is touched. The offline open of the crew page (photo-contract.md, items 8 and 9) is kept: the `/crew` handler, the cache name and the photo queue are unchanged.
