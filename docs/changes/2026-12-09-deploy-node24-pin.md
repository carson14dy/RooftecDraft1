## 2026-12-09: Deploy workflow, the AWS sign-in action on Node 24

- **Why:** the first deploy's log (run 48400842134, main `e6f9863`) warned that `aws-actions/configure-aws-credentials` v5.1.1 runs on Node 20, which GitHub is retiring.
- **Change:** `.github/workflows/deploy.yml` now pins `aws-actions/configure-aws-credentials@45666896f5d8e0f10ae255413f3a4cdd03bdc8f5 # v6.3.1`, replacing `61815dc… # v5.1.1`. It is still pinned by full commit SHA.
  - v6.3.1's `action.yml` declares `runs.using: node24`.
  - It was committed on 2026-11-25, at least two weeks old.
  - It keeps the three inputs the workflow passes: `role-to-assume`, `aws-region` and `role-duration-seconds`.
  - v6.3.2 (2026-11-30) was not chosen, because it is under two weeks old.
- **Also checked:** `actions/checkout` stays at v5.1.0, which already runs on Node 24.
- **Checks:** `tests/unit/deploy-workflow.test.ts`, which holds the full-SHA pin and version comment rule. The next "Run workflow" on main is the live proof: the Node 20 warning should be gone.
- **2026-12-09 (coordinator):** a small, separate PR, after the first green deploy.
