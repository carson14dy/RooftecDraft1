# Brief: CI shard (pull-request wall time)

Project: Rooftec
Tier guess: L (CI is shared infrastructure)
Skill stack (DYT Brain, Skill stacks): CI / infrastructure

## Goal
Cut the pull-request CI wall time (29 min 54 s on PR 95) by running the slow suites in parallel jobs. Every test that runs today still runs, in the same pinned images, at the same depth, and on the same trigger rules. Cost stays $0: standard GitHub-hosted runners only (the repository is public).

## Why
Carson asked for a faster build without lowering quality (2026-12-10). Measured on PR 95's run 48433723236:
- canvas job 29 m 42 s, of which the crawl was 28 m 58 s: `a5-popups` 24 s, `_Shell` at depth full 7 m 23 s, the other 28 pages about 21 m in total, 0.1 to 2.6 m each;
- integration 16 m 13 s (Vitest 865 s over 134 files; the slowest is t9-backups at 72 s);
- end-to-end 12 m 9 s: test:e2e 3 m 40 s, then sample:smoke 7 m 36 s;
- pixel gate 11 m 38 s: 377 tests in one file, one worker. Tests 1 to 189 took 5 m 45 s and 190 to 377 took 5 m 8 s.

## Scope
- In: `.github/workflows/ci.yml`, `scripts/ci-changes.mjs` (EVERY_JOB only), a new `scripts/ci-shards.mjs`, a new `tests/e2e/canvas-gate/shard.ts`, `tests/e2e/canvas-gate/canvas-gate.spec.ts` and `playwright.config.ts` in that folder, `tests/unit/ci-workflow.test.ts`, a new `tests/unit/ci-shards.test.ts`, and the documents (CLAUDE.md's CI section, tests/visual/README.md, comments in pages.ts).
- Out: test content, page list, depths, pinned images, trigger groups, dedupe logic, paid runners, migrations.

## Design (decided)
1. **Canvas: 4 shards.** `CANVAS_GATE_SHARD=k/N` (from `${{ matrix.shard }}/${{ strategy.job-total }}`).
   - `shard.ts` (pure, no runtime imports) splits the pages by weight, largest first, onto the least-loaded shard; ties go to the lowest shard index. A page crawled at depth full weighs 10 and a page at depth top weighs 1; shards keep pages.ts order inside themselves.
   - `a5-popups.spec.ts` runs only in shard N, by `testMatch` in the canvas config.
   - Unset means every page plus a5, as today. A malformed value throws.
2. **Integration: 3 shards.** `vitest --shard=k/N`, each shard on its own fresh PostGIS container. Every file makes and drops its own database, and the f12 role probes clean up in `finally`.
3. **End-to-end:** sample:build and sample:smoke move to a sibling job, `sample`, on the same `e2e` trigger.
   - It generates `BETTER_AUTH_SECRET` and `ROOFTEC_DB_LOGIN_SECRET` as the end-to-end job does, so the smoke sees the same environment.
   - test:e2e stays in "End-to-end (Playwright)". At 3.7 m it gains nothing from `--shard`.
4. **Pixel gate: 2 shards.** `npm run visual -- --fully-parallel --workers=1 --shard=k/N`: the same order and one worker inside each shard.
5. **Coverage proof and names.**
   - The matrix jobs keep their ids (`canvas`, `integration`, `visual`).
   - New aggregator jobs carry the old check names: "Canvas checks (pinned browser image)", "Integration (PostgreSQL 18 + PostGIS)", "Pixel gate (pinned browser image)".
   - Each aggregator runs `if: ${{ !cancelled() && <the same changes output> == 'true' }}` and fails unless its matrix job's result is success.
   - It then checks the union of the shard JSON reports. Playwright: the unsharded `--list --reporter=json` must equal the union of the shards' reports, as a multiset of (file, title path, project), with every test run exactly once. Vitest: the files in the shard reports must equal the files the config includes, each exactly once.
   - Shard reports upload `if: ${{ !cancelled() }}` with unique artifact names.

## Acceptance checks
- [ ] `npx vitest run tests/unit/ci-shards.test.ts tests/unit/ci-workflow.test.ts tests/unit/ci-changes*.test.ts` passes. The partition is a property test (disjoint, union equals PAGES, a5 in exactly one shard, N = 1..8), not a fixed assignment.
- [ ] Locally, `--list` per canvas shard and per pixel shard unions to the unsharded list (`node scripts/ci-shards.mjs` run on those lists).
- [ ] `npm run typecheck`, `npm test`, `npm run secrets:check`, `npm run licenses:check`, `npm run constants:check` pass.
- [ ] CI is green on the PR's head. Wall time and queue time are measured against 29 m 54 s.

## Open questions
None. Decisions are recorded in the change note.
