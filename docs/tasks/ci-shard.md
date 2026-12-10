# Task record: ci-shard, parallel shards for the slow CI suites

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | ci-shard (the CI speed lane) |
| Approved | Carson DeYoung asked for a faster build without lower quality, relayed by the coordinating session on 2026-12-10 |
| Goal | Cut pull-request CI wall time with no loss of coverage and $0 cost |
| Files | `.github/workflows/ci.yml`; `scripts/ci-shards.mjs` (new); `scripts/ci-changes.mjs` (EVERY_JOB); `tests/e2e/canvas-gate/shard.ts` (new), `canvas-gate.spec.ts`, `playwright.config.ts`; `tests/unit/ci-shards.test.ts` (new), `tests/unit/ci-workflow.test.ts`; `CLAUDE.md` (CI section); `tests/visual/README.md`; `CURRENT_STATE.md`; `docs/briefs/ci-shard.md`; `docs/changes/2026-12-10-ci-shard.md`; this record |
| Effort | Not measured |
| Checks and defects | See "Checks" below |
| Exit lines | None of the rev 17 exit lines is touched |
| Wall clock | Session 2026-12-10, about 00:40 to 01:30 UTC; not measured more precisely |
| Provider wait, user wait | Not measured |
| Cost | $0: standard GitHub-hosted runners on a public repository; no purchase. Model usage is Carson's own |

## Before and after (GitHub's runners, measured)

The before run is PR 95, run 48433723236, a pull request that ran every job. The after run is PR 102, run 48445920686 on `0bb6ecf`, which also ran every pull-request job because the workflow changed.

| | Before (PR 95) | After (PR 102) |
|---|---|---|
| **Whole run** | **29 m 54 s** | **9 m 38 s** |
| Canvas checks | 29 m 42 s, one job | 7 m 15 s to 9 m 0 s per shard (the shell-template shard is slowest); final job 15 s |
| Integration | 16 m 13 s | 5 m 38 s, 7 m 51 s, 9 m 1 s; final job 15 s |
| End-to-end | 12 m 9 s (tests and smoke) | tests 5 m 46 s; sample smoke 8 m 46 s in its own job |
| Pixel gate | 11 m 38 s | 7 m 1 s and 5 m 39 s; final job 14 s |
| Queue (job created to started) | not measured | 2 s at most, every job |

On PR 102 the coverage checks printed:
- **canvas:** "playwright shard coverage: complete", with shards of 10, 100, 90 and 106 tests (306, the unsharded list);
- **pixel:** "complete" with 189 and 188 tests (377);
- **integration:** "vitest shard coverage: complete" with 45, 45 and 44 files (134, the 134 files the config includes).

**Runner minutes** grow by the per-shard set-up: about 1 minute of install, build and container start per extra job. This is not billed while the repository is public; billed minutes are not measured.

**Concurrency.** A pull request that touches everything peaks at 13 jobs running at once, and the account's free limit is 20. Two such pull requests at once can queue; queue time on this run was 2 s at most.

## Checks

Run on 2026-12-10 on this branch:
- `npm run typecheck`: pass.
- `npm test`: 199 files and 3,397 tests passed (the builder's run).
- `npx vitest run tests/unit/ci-shards.test.ts tests/unit/ci-workflow.test.ts`: 86 passed.
- `npm run secrets:check`, `npm run licenses:check` and `npm run constants:check`: pass.
- **Local coverage proof** (`--list` per shard, then `node scripts/ci-shards.mjs playwright --listed`): canvas complete, 306 = 10 + 100 + 90 + 106; pixel complete, 377 = 189 + 188. Dropping a shard prints INCOMPLETE and names the missing tests (reviewer).
- **Review** (reviewer, fresh eyes): pass, no BLOCKER or SHOULD-FIX. The four NITs and what became of them:
  - the end-to-end cap of 15 left a thin margin: raised to 20;
  - the canvas cap fell from 90 to 60: recorded in the change note;
  - a huge shard total allocates a large array: only a mistyped value could do it;
  - a Vitest file with zero assertions counts as run: the same as before sharding.
- **CI on PR 102:** run 48445920686 on `0bb6ecf` succeeded, every job. The head after this record has its own run.

## Open items

- **Re-run of failed jobs:** the shard reports upload with `overwrite: true`, so a re-run attempt replaces its own report. A live re-run is not exercised.
- **Main's first push run after the merge:** `ci-changes.mjs --event push --deduped true` with `ci.yml` changed prints only Node 24 and the stack (the dedupe skips the pull-request jobs when this pull request's run passed the exact tree main gets). Whether it dedupes is read from that run.
- **A failing shard:** the final job going red and the report uploaded on failure are not exercised live.
- **An untouched group:** the final jobs being skipped when their group did not change is not exercised live; `ci-workflow.test.ts` checks their `if`.
- **Main moved during the task:** main was merged in at `e5cb610` (8 commits: A29 and the deploy trust fix) before the last run.
