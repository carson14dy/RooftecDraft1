# Task record: A1b, the port tool, the regeneration check and the sample test build

This is the G7 record. Only measured values appear; anything not measured says so. The port report, which `npm run port` writes and `npm run port:check` keeps current, is [A1b-port-report.md](A1b-port-report.md).

| Field | Value |
|---|---|
| Task | A1b of the app plan: the port tool (`tools/port/`: converter, canvas verifier, regeneration check, port report), the generated screens, styles, design logic and sample registry, the bridge (`app/ui/dc.ts`, `app/ui/runtime.ts`), the static draft copy (`draft/`), and the sample test build (`app/sample/`, `scripts/sample.mjs`) by the dated note of 2026-11-26 under A1b in the plan |
| Approved | Carson DeYoung: working through the plan's tasks without stopping (2026-11-06; question 25, 2026-11-16); "Pin now, build app" (2026-11-25), which starts Stage 1; the goal "Real app on sample data" (2026-11-25); and "I thought that is what we have been building the last week" (2026-11-26, UTC), which made the sample test build part of this task |
| Goal | The pinned design converts into the app's own screen files with no hand editing, CI proves they match a fresh port, and all 28 screens run in a test build of the app, at the plan 1.2 addresses, on the design's sample data. The production build holds none of it |
| Files | `tools/port/` (split, attrs, template, logic, verify-canvas, report, port); `app/ui/generated/` (29 screens, the shell and the customer panel blocks); `app/ui/legacy/` (the design logic, test builds only); `app/styles/canvas-shared.css`, `app/styles/pages/`; `fixtures/canvas/registry.ts` (the pinned sample registry); `app/ui/dc.ts`, `app/ui/runtime.ts`; `draft/` (the static copy); `app/sample/` (root, routes, addresses, screen, design link, memory, the `/test` page); `scripts/sample.mjs`; `react-router.config.ts` (the `ROOFTEC_TEST_BUILD=sample` switch); `server/index.js` (`--build-dir`); `package.json` scripts and the `parse5`, `motion` and IBM Plex packages; `.gitignore`, `.dockerignore`; `tsconfig.json`; `.github/workflows/ci.yml` (`port:verify-canvas`, `port:check`, `draft:check:prod`, `sample:build`, `sample:smoke`); the tests `tests/unit/port-rules.test.ts`, `port-boards.test.ts`, `port-isolation.test.ts`, `draft-host.test.ts`, `sample-addresses.test.ts`, `design-leftovers.test.ts` (changed) and `tests/sample/smoke.mjs`; `THIRD_PARTY_NOTICES.md`; `docs/plan/rooftec-app-plan.md` (two dated notes of 2026-11-26: the measured logic table in 4.1 with the splits it forces, and the sample test build under A1b); `docs/tasks/A1b-port-report.md`; this record; `CURRENT_STATE.md`; `CHANGELOG.md` |
| Effort | Not measured |
| Commits | c465d77 (port tool, generated files, port report) and d0134a5 (bridge, draft copy, draft build and check), both work in progress on the task branch; the sample test build and these records are not committed when this record is written; the session head commits them |
| CI minutes | Not measured: no CI run of the branch's head had finished when this record was written |
| Wall clock | Not measured. The work notes' time stamps run from 2026-11-25 21:45 UTC to 2026-11-26 03:15 UTC |
| Provider wait, user wait | Not measured |
| Cost | No paid service, purchase or paid tier was used. Model usage is Carson's own (CLAUDE.md) |

## Checks (run 2026-11-26 on the working tree, before the session head's commit)

| Check | Result |
|---|---|
| `npm run port` | 106 files, 0 written, 0 stale removed: the committed files are what the tool writes |
| `npm run port:check` | Passed: 106 generated files match a fresh port of `design/canvas/v1` |
| `npm run port:verify-canvas` | Passed: hashes, shared blocks, layouts, grammar, preview, blobs, logic |
| `npm test` | Passed: 89 files passed, 1 skipped; 1,404 tests passed, 5 skipped, 1 todo |
| `npm run typecheck` | Passed |
| `npm run licenses:check` | Passed: 154 production packages, no copyleft |
| `npm run secrets:check` | Passed: 841 files, no credentials |
| `npm run constants:check` | Passed: the generated files match `docs/spec/constants.md`, version 0.5, rules pack 0.1 |
| `npm run build`, then `npm run draft:check:prod` | Passed: 74 production files scanned for 11 sentinels (the sample names "Lindgren", "P-1039" and "Larkspur", the design runtime's names, the draft and sample-build markers), none found |
| `npm run draft:build` (static copy) | Passed: 172 files, 3.88 MB; every reference relative, no outside request |
| `npm run sample:build`, then `npm run sample:smoke` | Passed: 31 addresses at 1440 x 900 and 390 x 844 show their design file, one page sheet each and no production sheet, with no page error; nine design file names sent to the server end at their addresses with the hash kept; a link click on four screens loads the linked file's address; a job, pane, tool and the invite state in the address reach the screen, and a hash link updates the path; an unknown path answers 404 |
| Click sweep of the sample test build (scratch harness, outside the repository) | 28 screens at both sizes: every button visible on load clicked once, then the buttons the clicks revealed: 0 page errors |
| Pixels against the design (scratch harness, outside the repository; the design rendered with the design tool's own runtime, which is not in the repository; viewport only; not the A3 gate) | Sample test build, 1440 x 900: 24 of 28 screens 0 different pixels; `Maps` 205, `Canvass-Phone` 93, `TeamHub` 14, `TeamHub-Customers` 14. 390 x 844: 26 of 28 at 0; `Index` 761 (one select's text sits 1 pixel lower), `Canvass-Phone` 82. The other differences are anti-aliasing on rounded corners, with the same boxes and computed styles. Runs differ by a few such pixels: a second run of the final build at 1440 x 900 also found `Canvass` 4 and `CustomerDrawer` 14, and one at 390 x 844 `Project-Lead` 3, which was 0 on a rerun. The static copy (`draft:smoke`: 28 screens at both sizes, every visible button clicked, 0 page errors) measured the same numbers |
| `npm run test:e2e` | 12 passed, 1 failed, 135 skipped. The failure is `t13-frame-guard.spec.ts` line 24, the public link's headers, which need `DATABASE_URL`; this container has no database. It failed the same way before this task's changes. CI runs it with a database |
| `npm run test:integration` | Not run: this container has no PostgreSQL with PostGIS. CI runs it |
| Exit lines | None of the rev 17 exit lines is touched. F.8 ($0 new spend): no spend |

## Defects found by review, and their fixes

- The bridge copied two internal names of the design tool's runtime: renamed, and the logic now reaches its component through a private map (fix round 1).
- Every generated file carried `@ts-nocheck`: the converter now writes typed files and `app/ui/generated/` type-checks (fix round 1). The design logic and the sample registry keep `@ts-nocheck`; they are deleted task by task in Stage 2.
- `draft:check --prod` did not run in CI: added (fix round 1).
- The design-leftovers test left the generated screens out without saying so: their hits are now listed file by file in the port report, which the test checks, and a generated file that an app file imports is scanned like the rest (fix round 1).
- The static draft was a separate site, not the app's addresses, server or router: the sample test build serves the 28 screens at the plan 1.2 addresses through `server/index.js`, `server/app.ts` and React Router (fix round 2). The static copy stays, for a host with no server.
- `draft/` and its test were untracked while CI used them: committed in d0134a5.
- The A1b records (the measured table in the plan, this record, `CURRENT_STATE.md`, `CHANGELOG.md`) were missing: written (fix round 2).

## Open for the session head

- The measured table forces splits of A28, A29, A30, A33, A34, A35, A36a and A36b, A42, A45 and A46 (plan 4.1, dated note of 2026-11-26), and the document logic shared by three files (73,501 bytes) has no task yet.
- Sign-in and saved data are not wired to the sample test build's screens (Stage 1 of plan 1.3). The old screens are not in the test build.
- The sample test build needs a running server, so a static artifact link can carry only the static copy (`draft/`), which does not use the 1.2 addresses.
