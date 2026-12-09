---
publish: false
type: session
project: rooftec
date: 2026-12-09
tier: L
status: shipped
---
# 2026-12-09 AWS deploy trust

**Who:** Explore, builder, checker, reviewer (two rounds, then a recheck) and fixer; advisor gates: plan and done.

**What:** Moves the AWS deploy trust to the renamed repository. Brief: docs/briefs/aws-deploy-trust.md.

**When:** 2026-12-09. Commits not measured (unchecked).

**Where:** Repo worktree /home/user/wt-trust, branch not measured (unchecked). Not committed or pushed.
- Code and tests: infra/aws/iam.tf, scripts/infra-check.mjs, tests/unit/infra-check.test.ts (new case refuses the old name), comment in .github/workflows/deploy.yml.
- Docs: infra/aws/README.md (Step 3, Steps 5 to 9, troubleshooting), docs/plan/rooftec-app-plan.md, CURRENT_STATE.md, docs/tasks/aws-deploy-trust.md, docs/changes/2026-12-09-aws-deploy-trust.md.

**Why:** The deploy trust must match the repository's new name.

**How:** Reported by coordinator, not re-run by scribe.
- Infra check: red with the old name, then green.
- infra-check, deploy-workflow and a1a-records tests: 274 passed.
- Full unit suite: 3,050 passed. Typecheck passed.
- Secret scan clean. No old-name hits in infra/, scripts/, .github/, deploy/ or ops/.
- tofu fmt and validate: pending CI (tofu not installed locally).

## Decisions for Carson's yes
- Repo is public as carson14dy/RooftecDraft1. Carson, 2026-12-09.
- Go-live stack created now, rehearsal off. AWS rehearsal dropped. Carson, 2026-12-09 ("lets create it now with ability to consistently update it").
- Main's mix goes to Carson only, synthetic data. Carson, 2026-12-09.
- Coordinator presses Run workflow after each green merge. Carson, 2026-12-09.
- DNS records on. Email stays off until A54. Carson, 2026-12-09.
- Keep name-based token subject. Leave /opt/siouxfallsapp out of scope (server path, not repo identity). Proposed by coordinator.
- Rehearsal checks (arm64 and 2 GB, role hop limit, rclone under IMDSv2, bucket refusing wrong bytes) move to the first deploy after Carson applies. Proposed by coordinator.

## Next
- Run tofu plan and apply on Omen. Until then deploys fail closed.
- Token subject built on repo number would survive a rename (not built).
- Open: A53b (now local), A54, A55.
