# Rooftec: Sioux Falls roofing app

Rooftec is Carson DeYoung's job-file app for Sioux Falls re-roofers. It keeps one Project per job, prices with Carson's own numbers, runs the South Dakota and FTC paperwork clocks, and keeps every photo and dollar traceable. The pilot runs on Carson's own roofing jobs in Sioux Falls, South Dakota.

**Status:** the plan (revision 19) and the build contract are approved, and the build runs one approved task at a time. Session 2 (T2 + T3) builds the scaffold and the pricing engine. [CURRENT_STATE.md](CURRENT_STATE.md) is always the current status.

## Where things are

| Path | What it is |
|---|---|
| [CLAUDE.md](CLAUDE.md) | Rules, stack, commands and definition of done for every build session |
| [docs/plan/rooftec-plan-rev19.md](docs/plan/rooftec-plan-rev19.md) | The active plan (revision 19, November 5, 2026) |
| [docs/spec/](docs/spec/README.md) | The build contract: data model, permissions, invariants, stage specs, acceptance pack and the constants page |
| [CURRENT_STATE.md](CURRENT_STATE.md), [CHANGELOG.md](CHANGELOG.md) | Current status, and dated changes and decisions |
| [docs/tasks/](docs/tasks/) | One record per build task |
| [docs/decisions/](docs/decisions/), [docs/plan-review.md](docs/plan-review.md), [docs/research/](docs/research/) | November 2 planning work, superseded by revision 19 and kept as dated evidence |
| [docs/archive/](docs/archive/) | The revision 16 plan copy |
| `deploy/`, `infra/aws/` | Production Compose stack with Caddy (automatic HTTPS), and the OpenTofu files, first-boot file and runbook for the AWS server |
| `.github/workflows/deploy.yml` | Deploys to the AWS server only when Carson presses "Run workflow" in GitHub Actions, from main, with a short-lived sign-in and no stored key |
| `api/`, `web/` | A placeholder app that came with the hosting setup; T2 replaces it with the single Rooftec app |

## Hosting

The planned pilot host is one AWS server (EC2 `t4g.small` in Ohio), set up with OpenTofu files; the runbook is [infra/aws/README.md](infra/aws/README.md). A merge or push never deploys by itself. Deploys run only from GitHub Actions' "Run workflow" button (Carson's decision, 2026-11-06).

## Run it locally

Until T2 replaces the placeholder app, the hosting stack runs with Docker:

```bash
cd deploy && docker compose up --build
```

Then open <http://localhost>. The page calls `/api/health` and should show **API status: online**.
