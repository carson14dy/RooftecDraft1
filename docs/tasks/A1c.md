# Task record: A1c, CI minutes: measure, trim, stop line

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | A1c of the app plan: measure the billed CI minutes per job, put the trims of plan 3.3 into `ci.yml`, add the arm64 stack run on main, bring the CI paragraph of `CLAUDE.md` up to date and write the stop line into `CURRENT_STATE.md` |
| Approved | Carson DeYoung: working through the plan's tasks without stopping (2026-11-06; question 25, 2026-11-16). Question 26(a) confirmed on 2026-11-16 ("Yes, for now, the account has no payment method. We can change that later."). Question 26(b) answered yes on 2026-11-16 ("CI can skip untouched files"), kept by question 36 on 2026-11-17. Question 26(c) answered no on 2026-11-17 ("recommended on everything"): nothing is bought. Question 21(d), the CI paragraph of `CLAUDE.md`, answered yes on 2026-11-16 |
| Goal | A pull request skips each job whose files did not change; the Node 24 check and the stack check run on main only; main runs every job; the minutes are measured and the stop line is written down |
| Files | `.github/workflows/ci.yml` (the change job, the job conditions, the arm64 stack run, the end-to-end cap raised from 15 to 25 minutes); `scripts/ci-changes.mjs` (new: which files belong to which job, and the plan for a run); `tests/unit/ci-workflow.test.ts` (new: workflow lint and the change-detection tests); `package.json` and `package-lock.json` (the `yaml` parser, 2.9.1, ISC, a development package only, for the workflow lint); `CLAUDE.md` (the CI paragraph); `CURRENT_STATE.md`; `CHANGELOG.md`; this record |
| Effort | Not measured |
| Commits | None by this session's worker: the session head commits |
| CI minutes | Not measured for this task's own runs: none had run when this record was written |
| Wall clock | Not measured |
| Provider wait, user wait | Not measured |
| Cost | No paid service, purchase or paid tier was used. No CI minutes were bought (question 26(c)). Model usage is Carson's own (CLAUDE.md) |

## How the minutes were measured

- **Source.** The GitHub Actions API of `carson14dy/SiouxFallsApp`, read on 2026-11-26: every workflow run of the repository (93 runs, numbers 1 to 93) and every job of every completed run (465 jobs).
- **The count.** For each job, its finish time minus its start time, rounded up to a whole minute, as GitHub bills a job. A job that never started counts 0. A run's minutes are the sum of its jobs. This is "the build's own count" of plan 3.3.
- **What GitHub's own timing report says.** The run usage endpoint reports 0 billable milliseconds for every job (for example run 91: five jobs, 0 ms each, 833 s of run time). As in plan 3.3, that is not taken as proof that the minutes are free.
- **What could not be measured.**
  - The account's billing page and its usage endpoints: this session is bound to the repository, and GitHub's account-level billing paths answered "not available" (HTTP 403). Carson's GitHub billing page stays the real meter.
  - Other repositories on the same account, which share the allowance: not counted.
  - The account's billing-cycle date: not read. The month below is the calendar month in UTC.
  - Whether the account may use the `ubuntu-24.04-arm` runner: not known until the first run on main that includes it (see "The arm64 stack run").

## Before: billed minutes per job (measured)

The last fourteen completed runs, all on the workflow as A1b left it (five jobs), read on 2026-11-26 at about 07:30 UTC. Run 86 was cancelled by a newer push. Run 92, main's run for the A1b merge (head 389ec1c), was cancelled because its end-to-end job ran 916 seconds (06:53:36 to 07:08:52 UTC) against the job's 15-minute cap (900 seconds); its other four jobs passed. So main is not green on 389ec1c, and main is next checked by A1c's merge run.

| Run | Event | Result | Node 26 | Node 24 | End-to-end | Database | Stack | Run total |
|---|---|---|---|---|---|---|---|---|
| 93 | pull request (PR 34) | success | 2 | 2 | 15 | 12 | 2 | 33 |
| 92 | push to main (PR 35 merged) | cancelled (end-to-end cap) | 2 | 2 | 16 | 12 | 2 | 34 |
| 91 | pull request (A1b) | success | 2 | 2 | 14 | 12 | 2 | 32 |
| 90 | pull request (A1b) | success | 2 | 2 | 8 | 12 | 2 | 26 |
| 89 | pull request (A1b) | success | 2 | 2 | 7 | 9 | 2 | 22 |
| 88 | pull request (A1b) | success | 2 | 2 | 7 | 9 | 2 | 22 |
| 87 | pull request (PR 34) | success | 2 | 2 | 9 | 8 | 2 | 23 |
| 86 | pull request (PR 34) | cancelled | 1 | 1 | 5 | 5 | 2 | 14 |
| 85 | pull request (PR 34) | success | 2 | 1 | 8 | 8 | 2 | 21 |
| 84 | push to main (PR 33 merged) | success | 2 | 2 | 9 | 9 | 2 | 24 |
| 83 | pull request (A1a) | success | 2 | 2 | 7 | 11 | 2 | 24 |
| 82 | pull request (A1a) | success | 2 | 2 | 9 | 12 | 2 | 27 |
| 81 | pull request (A1a) | success | 2 | 1 | 9 | 10 | 2 | 24 |
| 80 | pull request (A1a) | success | 2 | 2 | 8 | 9 | 2 | 23 |

Over the twelve green runs of the table: Node 26 2 every time; Node 24 1 to 2 (1.8 on average); end-to-end 7 to 15 (9.2); database 8 to 12 (10.1); stack 2 every time; a run 21 to 33 (25.1). The end-to-end job of run 91 took 14 minutes: its sample smoke, new in A1b, ran 7 minutes 38 seconds. Since A1b the end-to-end job sits at its old 15-minute cap: 14 minutes in run 91, 879 seconds in run 93, and 916 seconds, cancelled, in run 92.

**November 2026 so far, by the build's own count:** 92 completed runs from 2026-11-06 to 2026-11-26 07:11 UTC, **1,434 billed minutes** (62 pull-request runs, 987 minutes; 30 runs on main, 447 minutes), read at about 07:30 UTC with no run in progress. No run is older than 2026-11-06. Runs 1 to 91 make 1,367 (90 completed runs). Run 92 (the merge of PR 35 on main, cancelled by the end-to-end cap) is final at 34 (database 12, stack 2, end-to-end 16, Node 24 2, Node 26 2) and run 93 (PR 34) at 33 (Node 26 2, Node 24 2, stack 2, end-to-end 15, database 12). An earlier reading at 07:08 UTC, with the two end-to-end jobs still running, gave at least 1,403 (the finished jobs add 36 minutes; run 93's Node 24 job ran 64 seconds, which rounds up to 2). **66 minutes remain** before the 1,500 line.

## The trims (in `ci.yml`)

- **The change job** ("Changed files") runs first on every run. It lists the changed files with plain git (`git -c core.quotePath=false diff --no-renames --name-only`, so a path with non-ASCII characters is printed as it is and not C-quoted: on a pull request against the merge commit's first parent, the base; on a push to main against the push's previous head) and hands the list to `scripts/ci-changes.mjs`, which says what the run needs. It uses only the runner's own Node and no install. If the list cannot be made, or holds a path in git's quoted form, every job runs.
- **Pull requests** (question 26(b)):
  - Node 26 checks: every pull request. One that changes only documents (`docs/` and the root Markdown files) takes the short path: the steps that read documents still run (constants check, unit tests, secret scan, licence list), and type-check, build and the production-bundle check are skipped. The unit tests and the secret scan read the documents, so the Node 26 job is not skipped on such a pull request (see "Choices made").
  - The port checks (`port:verify-canvas`, `port:check`): when a design, port-tool, generated-screen, style or registry file changed, the port report, or the logo file `public/brand/rooftec-logo.png`, whose hash `port:verify-canvas` checks.
  - End-to-end: when an app, server, package, database, fixture, database-image, public, end-to-end or sample test file, a `draft/` file, the sample script or a build config changed. This job is the only place the sample build (`sample:build`) and its smoke (`sample:smoke`) run, and the sample build imports the design boards, overrides and style sheets from `draft/`.
  - Database: when a server, database or migration, rule (`packages/`), backup (`ops/backup/`), fixture, database-image or database-test file changed.
  - Node 24 check and stack check: never (main only).
  - A change to `ci.yml`, `scripts/ci-changes.mjs`, `package.json`, `package-lock.json`, `.nvmrc` or `tsconfig.json` runs every pull-request job.
- **Main** runs every job, with Node 26 and 24, on every push.
- **The end-to-end cap is 25 minutes, up from 15.** Since A1b's sample build and smoke the job takes 14 to 15 minutes, and main's run 92 was cancelled at the 15-minute cap. A cap bills nothing unless the time is used: it only stops a job sooner. The other caps are unchanged.
- **The arm64 stack run.** On main, the stack job also runs on `ubuntu-24.04-arm` when a file that defines the database image or the app image changed (`Dockerfile`, `.dockerignore`, `ops/compose.yaml`, `ops/postgis/`, `package.json`, `package-lock.json`, `packages/domain/package.json`), or when the list of changed files is not known. A change to `ci.yml`, the change script, `.nvmrc` or `tsconfig.json` alone runs the stack on x64 only. The pinned Node image digest of the `Dockerfile` was read from Docker Hub on 2026-11-26: it is a multi-platform index that holds `linux/arm64`. The merge of this task changes `package.json` and `package-lock.json`, so that first run on main includes the arm64 run.
- **If the arm64 runner is not available.** GitHub may not offer `ubuntu-24.04-arm` to a private repository on this account (unchecked). On A1c's merge run, if the arm64 leg is refused, or is still waiting for a runner 15 minutes after the x64 leg started, the session cancels it, records "arm64 runner not available" in `CURRENT_STATE.md`, and the next task removes the ARM64 entry from `scripts/ci-changes.mjs` (A53b then covers the arm64 build). A queued job's wait does not count toward its `timeout-minutes`, so a waiting leg never fails by itself, and a run with a cancelled leg is not green, so no deploy follows it: main's next green run is the next task's merge, without the arm64 entry.
- **Merging with skipped jobs.** A job skipped by its condition reports "skipped", which GitHub counts as passing, also for a required check (GitHub's documentation on job conditions). GitHub Free private repositories have no required checks, so no check name can break a merge. The rule for a session is unchanged in substance: a pull request is green when no job failed or was cancelled on its current head. The job names on main are the same as before, except the stack job, which now names its processor: "One-command stack (app + PostgreSQL/PostGIS, x64)" and ", arm64".

## After: billed minutes per job

**Not measured:** no run of the new workflow had finished when this record was written. The next task records the measured values of its own runs here and in its own record. The change job adds a run of its own to every workflow run, so its billed minutes are part of every run's count.

## The stop line

When the build's own count (the method above) reaches **1,500 billed minutes in a month**, no new pull request is opened and Carson is told (plan 3.3 and 4.1). Written into `CURRENT_STATE.md`. At 1,434 minutes on 2026-11-26 at about 07:30 UTC, with no run in progress, November has 66 minutes left by this count. This task changes `ci.yml` and the package files, so its own pull-request run runs every pull-request job (estimated from the table: change job 1, Node 26 2, end-to-end about 15, database about 12, so about 30) and its merge run on main runs every job plus the arm64 stack (about 30 plus Node 24 2, x64 stack 2 and arm64 stack about 2, so about 36). Together that is about 66 minutes, which brings the month to about 1,500 with no margin: **any re-run or fix push in November crosses the line.** These are estimates, not measurements. The count resets with the next month (calendar month assumed; the account's cycle date was not read).

## Choices made

- **The documents-only short path keeps the Node 26 job.** The task text asked for the Node 26 checks to be skipped on a pull request that changes only documents. Carson's rule is that a job is skipped only when none of its files changed (question 26(b)), and the Node 26 job reads documents: the unit tests read `docs/spec/constants.md`, the plan, `CURRENT_STATE.md`, `CHANGELOG.md`, `CLAUDE.md` and the task records, `npm run constants:check` reads `docs/spec/constants.md`, and `npm run secrets:check` scans every tracked file. So the short path runs those steps and skips only type-check, build and the bundle check, which read no document. The port report (`docs/tasks/A1b-port-report.md`) is also an input of `port:check`, so a change to it runs the port steps.
- **No third-party action.** The change job uses plain git and the runner's Node; the only actions are `actions/checkout@v5` and `actions/setup-node@v5`, which `ci.yml` already used. `actions/setup-node@v5` is now also a step of the stack job, because the arm64 runner image is not the x64 one.
- **No summary job.** A final job that only reports the others would add 1 billed minute to every run; the skipped state already counts as passing.

## Checks (run 2026-11-26 on the working tree, before the session head's commit)

| Check | Result |
|---|---|
| Workflow lint and change detection, `tests/unit/ci-workflow.test.ts` | Passed: 26 tests. The workflow parses; the change job comes first and every other job needs it, with no unknown job and no cycle; every job has a runner and a time cap, and the end-to-end cap is 25 minutes; every output a job reads is declared by the change job and written by the script; the job and step conditions are the ones of question 26(b); only the two actions already in use appear. A pull request that changes only documents runs the change job and the short Node 26 job and nothing else; a server change runs the database and end-to-end jobs; main runs every job with Node 26 and 24; the arm64 stack run follows the image files, and a change to `ci.yml` alone runs the stack on x64 only; a `draft/` change runs the end-to-end job; a change to the logo whose hash `port:verify-canvas` checks runs the port steps; a path in git's quoted form runs every pull-request job; the change step lists the files with `core.quotePath=false`; a pull request never runs the Node 24 check or the stack; the command line writes the outputs GitHub reads |
| The change step's shell, run locally against main's last merge (389ec1c, 159 changed files) | As a pull request: Node 26 only, port, database and end-to-end on, stack off. As a push to main: every job, x64 and arm64 stack. As an unknown event: every job |
| `actionlint` | Not run: downloading its release binary into this session was refused by the session's permission check |
| `npm test` | Passed: 91 files passed, 1 skipped; 1,434 tests passed, 5 skipped, 1 todo (26 more than A1b's 1,408: the new `tests/unit/ci-workflow.test.ts`) |
| `npm run typecheck` | Passed |
| `npm run licenses:check` | Passed: 154 production packages, no copyleft (`yaml` is a development package and is not on the list) |
| `npm run secrets:check` | Passed: 856 files, no credentials |
| `npm run constants:check` | Passed: rules pack 0.1 |
| Exit lines | None of the rev 17 exit lines is touched. F.8 ($0 new spend): no spend |
