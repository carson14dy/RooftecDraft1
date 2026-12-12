# Task record: deploy gate checks run status in jq, not with GitHub's status filter

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | Fix the deploy workflow's "Refuse unless CI passed on this commit" step, which refused d74152c because GitHub's `status=completed` query filter left out its completed, successful CI run. Tier L (deploy infrastructure) |
| Approved | The coordinator, 2026-12-12, under Carson DeYoung's standing approval of merges and deploys (2026-11-06) and of working through the plan in order |
| Goal | The gate keeps its rule (the latest completed CI run on main for this commit concluded success) and no longer depends on the query-string status filter |
| Files | `.github/workflows/deploy.yml`, `tests/unit/deploy-workflow.test.ts`, `docs/changes/2026-12-12-deploy-gate-status-filter.md` |
| Branch | `claude/deploy-gate-no-status-filter` |
| Effort | Not measured |
| Wall clock | Not measured |
| Provider wait, user wait | Not measured |
| Cost | $0 |
| Checks | `npx vitest run tests/unit/deploy-workflow.test.ts`: 26 passed. `npm run typecheck`: passed. The new query against the real d74152c run: `success`. Advisor done gate: passed (2026-12-12) |
| Defects | First test run: 1 failed, because the new step comment itself contained the text the new assertion forbids; comment reworded, 26 passed |
| Exit lines | F.8 ($0 new spend): passed. No other rev 17 exit line is touched |
| Acceptance | The deploy of the merge commit on main, with "command status: Success" and app, caddy and db Healthy |
