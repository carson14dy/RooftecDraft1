# The pixel gate and the canvas checks

Two of the three gates of app plan 1.5, built in task A3. Both run on the sample test build (`npm run sample:build`): the app's own server and router serving the generated design screens at their app addresses, on the design's sample data, with no database (plan 1.3, Stage 1). That build is a production build of the test build, so a build step that alters a style is caught. The production build (`build/`) holds none of it, and `tests/unit/client-bundle.test.ts` fails if a test page or a sample name reaches it.

| Gate | Command | What it checks |
|---|---|---|
| Pixel gate | `npm run visual` | Each case's app page equals its committed reference picture with **0 different pixels** |
| Canvas checks | `npm run canvas-gate` | The ten canvas checks and the word list, on the app's pages (`tests/e2e/canvas-gate/`) |

Both need `npm run sample:build` first. CI runs both in the `visual` job (`.github/workflows/ci.yml`): on a pull request only when a screen, design, port-tool or style file changed (the `visual` group of `scripts/ci-changes.mjs`), and always on main.

## The pixel gate

- **Cases** are listed in `capture.ts` (`CASES`): an id, the pinned design file the reference picture is rendered from, the app address compared with it, and any browser storage set before the page's first script on both sides (`storage`). A3 has the shell template, `_Shell`, at `/shell` (a test-build-only address), at 1440 x 900 and 390 x 844. A4 has the Dashboard, `Artboard-brj7`, at `/` inside the real office frame (`app/shell/`): at 1440 x 900 with the sidebar open, at 1440 x 900 with it collapsed (`rooftec.side` set to `closed`, the key the design and the frame share), and at 390 x 844, the phone header. Since A4 the sample build draws every office page, the shell template included, inside that frame, with the frame's own values (`app/shell/bag.ts`) and the page on the design's logic. A5 adds 33 popup states on the Dashboard (`popup-…`): P-01 to P-14, the company and team sheets with an empty name and the discard question, the profile menu with View as open, a rail mini popup dragged free, the toast with Undo, the Dashboard's period and leaderboard menus, the role-limited popups as Gabe (Sales) and the General contractor (`rooftec.viewAs`, View as's own key), and three at 390 x 844. A case's `steps` (presses, keys, typing, a drag on selectors the markup and the app share) run on the still page on both sides before the picture; the popups are the frame's own (`app/shell/popups/`), what they list is still the design's logic (plan 4.1, A5). Each screen task adds its own cases.
- **Whole pages.** Each picture is a full-page picture: the page laid out at the case's viewport and captured top to bottom (`shoot()`, `fullPage`), on both sides. For the shell template that is 1440 x 4,876 and 390 x 7,236 pixels, the whole template down to the paper frame. `goldens/manifest.json` records each picture's height (`pictureHeight`); a page that grows or shrinks fails the gate by name.
- **Same conditions on both sides** (`capture.ts`): the same pinned browser, the same fonts (the design's font link is answered with the app's own bundled IBM Plex files), a frozen clock (2026-11-25 15:00 Central, the sample clock), reduced motion and animations stopped, the caret hidden, device scale 1, US English, Central time, no outside request, and Chromium flags for repeatable rasterizing.
- **Zero tolerance.** A pixel differs when any of its four bytes differs (`png.ts`). On a failure the gate writes the app's picture and a difference picture (magenta where it differs) into `test-results/visual/`.
- **Self-test.** The same page with one colour token (`--ink`) moved by one step must fail. It differs by 75,683 pixels on the full 1440 page, so the gate is not blind.
- **The pinned browser.** The pictures are made, and CI compares, inside one image: `mcr.microsoft.com/playwright:v1.63.0-noble`, pinned by digest (`capture.ts`, `PINNED`), with the Playwright release `package.json` pins. `goldens/manifest.json` records the browser build that made them (Chromium 153.0.8010.12); the gate fails by name if it runs in another.
- **Running it locally** in the same image, with the repository mounted:

  ```
  npm run sample:build
  docker run --rm --ipc=host -v "$PWD:$PWD" -w "$PWD" mcr.microsoft.com/playwright:v1.63.0-noble@sha256:eff16c30e6f3f4af0a03fa4b706120d5e9b0891c344a27d64559aff5900a4a27 npm run visual
  ```

  The same browser build outside the image (Playwright 1.63.0's own Chromium on Ubuntu 24.04) matched too on 2026-11-26, but CI's image is the source of truth.

## Reference pictures

- **Where they are:** `goldens/<case>.png`, with `goldens/manifest.json` (what made each: the image, the browser, the SHA-256 of the design file and of the design tool's runtime). Sample data only.
- **Size cap:** 40 MB in total (plan 1.5). `tests/unit/visual-gate.test.ts` fails above it. With A5's 33 popup pictures the 38 pictures hold 20,020,948 bytes (2026-11-28). Every re-make adds to the repository's history for good, so a re-make is rare and deliberate.
- **Changing one** follows the rule for a golden fixture: Carson's sign-off on a dated `CHANGELOG.md` line, before the picture is replaced.
- **Allowed differences** are listed in `allowed-differences.md`, each with Carson's dated words. It has no line yet; the first expected is the data-credit line A41 writes.

### Who holds `design-ref/`, and how a picture is re-made

The reference pictures are rendered from the pinned design (`design/canvas/v1/`) with the design tool's own runtime script, `support.js`. That script is not ours. It is never committed, built or shipped.

- **`design-ref/`** is an untracked folder at the repository root, ignored by git and by the Docker build. It holds:
  - `support.js`, the design tool's runtime;
  - `_blob/4d93cdca9ad76376d94d45faa457df1b`, the design's Motion script, as the design files load it.

  **Carson holds it** and hands it to a session when a re-make is needed. `goldens/manifest.json` records the SHA-256 of both files, so a re-make with another runtime shows in the diff.
- **The re-make**, with `design-ref/` in place and Docker available:

  ```
  npm run visual:remake              # writes missing pictures and the manifest
  npm run visual:remake -- --check   # writes nothing: each committed picture must be what the design renders now
  npm run visual:remake -- --replace # replaces pictures that differ; only after Carson's dated CHANGELOG line
  ```

  `tools/port/render-canvas.mjs` checks `design-ref/`, the pinned design's `SHA256SUMS` and the logo, starts itself in the pinned image, builds the sample test build, and copies the pinned design files, the runtime and the two blobs into a temporary folder outside the repository (removed afterwards). For each case it renders the design file with the runtime and the app's page beside it, in the same browser. **The app must equal the design with 0 different pixels before any picture is written.** It refuses to replace a picture that differs unless `--replace` is given.
- **Without `design-ref/` the re-make refuses.** It prints what is missing, renders nothing and writes nothing. A session without the folder never guesses a reference picture. CI never needs the folder: it only compares with the committed pictures.

## The canvas checks (`tests/e2e/canvas-gate/`)

The ten checks the canvas build ran on every artboard, pointed at the app (`run.ts`; plan 1.5, gate 2):

1. and 2. the design detector at 1440 and 390: an outside tool, not in the repository or in CI. It runs only where `CANVAS_DETECTOR` names its command, and is reported as skipped otherwise;
3. touch targets: 24 px with a mouse, 44 px with touch, popups included;
4. contrast: 4.5 to 1, or 3 to 1 for large text;
5. every control has a name;
6. no sideways scroll, with inner scrollers scrolled to their end;
7. no page or console error through load, click-through and popups;
8. every popup closes on Esc, on its Close button and on an outside click, and gives focus back; sheets keep Tab inside;
9. every control does something, one level into each popup, and no `href="#"`;
10. the word list (`words.txt`): no third-party name (list B, stored encoded so the names appear in no file) and no unfinished wording.

The pages it checks are listed in `pages.ts` (`PAGES`), each with the deepest it is crawled. A3 checks the shell template at `/shell`; A4 adds the Dashboard at `/`, in the office frame, at depth top on main too until A7a; each screen task adds its page.

**Depth, and the CI minutes.** `CANVAS_GATE_DEPTH=full` (the default, and main in CI) crawls as the canvas build did: every control, then one level into each popup it opens, and every popup, then the popups inside it. `CANVAS_GATE_DEPTH=top` (a pull request in CI) stops at the page's own controls and popups, with the measurements inside each popup it opens. Measured for the shell template in the pinned image limited to 2 cores (a private repository's runner has 2): full 1,138 presses and 148 popups in 13.3 and 14.1 minutes on 2026-11-28, two runs of the committed code in a copy without `design-ref/` and with `CI=true` (9.4 minutes on 2026-11-26 was a run before the code was last changed); top 171 presses and 103 popups in 2.3 minutes. GitHub's runner speed is not measured. Since A4 the suite checks two pages, one after the other (`workers: 1`); each page's crawl runs in its own `beforeAll`, capped at 25 minutes (`CRAWL_TIMEOUT_MS` in `canvas-gate.spec.ts`), and all of them run inside the visual job's 30-minute cap in `ci.yml`, with `npm ci`, the builds and the pixel gate. Two crawls at depth full would not fit (the Dashboard at full took 7.9 minutes, so about 21 to 22 with the shell template), so main crawls only the shell template at depth full and the Dashboard at depth top until A7a (`depth: "top"` in `pages.ts`; `tests/unit/visual-gate.test.ts` fails if a second page crawls at full on main before the job's cap and this budget are raised). Measured on 2026-11-28 in the pinned image on 2 cores with `CI=true`: both pages at top (a pull request) 5.1 and 5.4 minutes, 16 passed and 4 skipped; main's setting 16.2 minutes (21:14:52 to 21:31:03 UTC), 16 passed and 4 skipped, the shell template at full 1,138 presses and 148 popups (click-through 580 s, popups 256.5 s) and the Dashboard at top 146 presses and 44 popups (128 s). Main's visual job is estimated from these at about 19 to 21 billed minutes, up from A3's 16 to 18; main's measured A3 visual-job time is recorded by the session head. A5 (measured 2026-11-28 in the pinned image on 2 cores with `CI=true`): the 38 pixel cases and the self-test take 1.8 minutes; the canvas checks also run `a5-popups.spec.ts` (the popups' behaviour on the Dashboard, 7 tests, about 16 seconds); both pages at top 5.5 minutes, 23 passed and 4 skipped; main's setting 15.6 minutes (23:35:23 to 23:50:57 UTC), the shell template at full 1,138 presses and 148 popups (click-through 536.9 s, popups 251.4 s), the Dashboard at top 146 presses and 44 popups. So a pull request's visual job is estimated at about 9 to 10 billed minutes and main's at about 19 to 21, inside the 30-minute cap; GitHub's runner is not measured. The crawl waits more than it computes, so it runs 8 pages at once (`CANVAS_GATE_WORKERS`). It makes no request interception: Playwright turns the browser's cache off on an intercepted context, which made every load fetch the whole screen again (14 minutes before, 10 after, on 4 cores, at the canvas build's waits).
