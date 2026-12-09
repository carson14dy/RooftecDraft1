---
publish: false
type: session
project: Rooftec
date: 2026-12-09
tier: L
status: parked
---
# 2026-12-09 A53b local rehearsal

**Who:** coordinator (plan gate and review round). Roles: builder, checker, reviewer, fixer. Advisor gates: plan and done.
**What:** A53b rewritten as the rehearsal on Carson's desktop (Omen, Windows, Docker Desktop). Cost $0. Brief: docs/briefs/a53b-local-rehearsal.md.
**When:** 2026-12-09. Not committed or pushed.
**Where:** /home/user/wt-rehearsal. Files:
- deploy/docker-compose.rehearsal.yml, deploy/Caddyfile.rehearsal, deploy/rehearsal.env.example
- .gitignore, .gitattributes
- scripts/rehearsal.sh, scripts/rehearsal.ps1
- tests/unit/rehearsal.test.ts
- docs/runbooks/local-rehearsal.md
- the plan's A53b block, docs/tasks/A53b.md, docs/changes/2026-12-09-A53b.md, CURRENT_STATE.md
**Why:** Carson, 2026-12-09: "set it up on my local desktop instead of aws for all rehearsals then only give to aws when it is final".
**How:**
Checks that ran:
- Full unit suite: 3,056 passed. Typecheck run.
- Rehearsal, deploy and backup tests: 42 passed.
- bash -n and shellcheck: clean.
- docker compose config: exit 0.
- Secret, licence, constants and words checks: clean.
Not run:
- Live up, check, seed, backup and rollback. Docker Hub returned 429 on the base image pull.
- rehearsal.ps1. PowerShell is not installed here.
Verify again: npm test, npm run typecheck, shellcheck scripts/rehearsal.sh, docker compose -f deploy/docker-compose.rehearsal.yml config.

Plan-gate choices (coordinator, "just do recommended"):
- Photos on local disk, no MinIO (new AGPL tool).
- Backup via WSL on Windows if a non-Docker distribution exists; otherwise skipped and checked at first deploy.
- Every up works out the LAN IP again. Rollback rehearsed with a second tag.
- .gitattributes keeps *.sh as LF. mem_limit 2g covers only the app.
- Caddyfile parity-tested. The 2026-11-17 AWS rehearsal marked superseded.

Review-round choices (coordinator):
- default_sni for phones reaching the stack by IP.
- PowerShell flags -Tag and -Ip. Execution-policy line in the runbook.
- Docker Desktop's own WSL distributions filtered out.
- LAN IP chosen by route metric. Backup refuses a repo path with a space.

## Decisions for Carson's yes
- Local desktop for all rehearsals, AWS only when final. Reason: Carson's own decision, 2026-12-09. Decision note for 05 Decisions to follow when the vault is reachable.
- Plan-gate and review-round choices above. Proposed by the coordinator. Await Carson's yes.

## Next
- Carson's first up on Omen is the real test, including default_sni and the IP certificate.
- Open for Carson: WSL on Omen (his call, default no).
- Open for Carson: whether his phone can trust a root certificate.
- After PR 79 merges: one-line link from infra/aws/README.md Step 5 to the runbook.
- When the vault is reachable: file this note, the decision note and a CHANGELOG line.
