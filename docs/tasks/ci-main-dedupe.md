# Task record: ci-main-dedupe, main skips the jobs its pull request already passed

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | ci-main-dedupe |
| Approved | Carson DeYoung, 2026-11-29 ("just do recommended"), relayed by the coordinating session |
| Goal | A push to main skips the jobs a pull request runs when its pull request already passed that exact code; main keeps Node 24, the stack and the arm64 stack; the canvas crawl at full depth moves to pull requests |
| Files | `.github/workflows/ci.yml`; `scripts/ci-main-dedupe.mjs` (new); `scripts/ci-changes.mjs`; `tests/unit/ci-workflow.test.ts`; `tests/e2e/canvas-gate/pages.ts` and `run.ts` (comments); `CLAUDE.md` (CI paragraph); `CURRENT_STATE.md`; `CHANGELOG.md`; this record |
| Effort | Not measured |
| Checks and defects | See "Checks" below |
| Exit lines | None of the rev 17 exit lines is touched |
| Wall clock | Not measured |
| Provider wait, user wait | Not measured |
| Cost | No paid service or purchase. Model usage is Carson's own |
| Billed minutes before and after | Not measured (the coordinating session fills these in) |

## What changed

- **Decision.** On a push to main the `changes` job finds the pull request this push merged (`GET commits/{sha}/pulls`: merged, into main, merge commit equal to the push), takes the newest CI run of this workflow for event `pull_request` and the pull request's head SHA, and compares `git rev-parse HEAD^{tree}` with the head commit's tree from `GET git/commits/{head}`. All must hold: one pull request, run completed and `success`, trees equal. Anything else (no or several pull requests, no run, a failed or cancelled run, trees that differ, an API or git error) prints `deduped=false` and main runs every job. The decision is the pure function `decide`; `check` makes the calls through an injected `api`, so tests stub them. Plain Node and `gh api`, no package.
- **Plan.** `plan({ event, files, deduped })`: on a push with `deduped`, `nodes` is `[24]`, and end-to-end, database, visual, canvas and infra are off. Port steps, the stack and the arm64 rule are unchanged.
- **Permissions.** Only the `changes` job has `actions: read`, `pull-requests: read`, `contents: read`; the workflow default stays `contents: read`.
- **Canvas job.** The crawl left the visual job and is the `canvas` job, gated on the visual group, `CANVAS_GATE_DEPTH: full` on pull requests and on main. Reason: the shell template at full measured 13.3 to 17.3 minutes (all three pages 17.3, A6 review) plus install, build and the pixel gate (about 3 minutes) is close to one 30-minute cap on a runner that is not measured. Pages with `depth: "top"` stay at top.
- **Why the chain stays sound** (also in a comment in `ci.yml`): a pull request run skips only jobs whose files did not change, and each pull request's base was a main commit that was itself fully tested or deduped from a pull request that was.
- **Known edge.** A pull request run tests GitHub's merge of the head with the base at that time. The tree test compares main with the head commit, so a pull request whose head lacked newer main content makes the trees differ, and main then runs everything. This errs toward running.
- **Review fixes.** Dedupe also requires that main's previous commit (`github.event.before`, 40-hex, not all zero) has a newest completed push run of `ci.yml` on main that succeeded, and that `compare/{before}...{head}` has `behind_by == 0` (so the PR's merge ref tested exactly the head tree); the PR run is read from `actions/workflows/ci.yml/runs` and must list the PR number with base main; every SHA is checked as 40-hex before use in a URL; a re-run that turned a failed run green counts as success; the script is in EVERY_JOB; the canvas job uploads its test results on failure.
- **Cost note.** A pull request's canvas run goes from about 5 to 8 minutes (depth top) to about 17 or more (depth full); estimated from local measurements, not measured on GitHub's runner. The first real time is to be recorded.
- **Not proven here.** The first real push to main after the merge is the only live proof of the API calls (the `runs` response's `path` field is read as `.github/workflows/ci.yml`, with any `@ref` suffix ignored). If it fails, the result is every job, as before.

## Checks

Run on 2026-11-29 on this branch: `npm install` ok; `npm run typecheck` pass; `npm test` pass (116 files passed, 1 skipped; 2,086 tests passed, 5 skipped, 1 todo); `npm run secrets:check` pass; `npm run licenses:check` pass; `npm run constants:check` pass. actionlint 1.7.7 (downloaded locally, not checksum-pinned, not added to the repository) on `ci.yml`: two shellcheck warnings (SC2034, unused loop variable `i`) in the existing PostgreSQL start steps of the end-to-end and integration jobs, in lines this task did not change; nothing else. The workflow is also parsed and linted by `tests/unit/ci-workflow.test.ts` (48 tests before the new ones, all passing). Not run: the end-to-end, database and pixel-gate suites (no CI change touches their code).
