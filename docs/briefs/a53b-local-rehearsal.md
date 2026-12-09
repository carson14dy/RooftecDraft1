# Brief: A53b, the rehearsal on Carson's desktop

Project: Rooftec
Tier guess: L (infra: deploy files, backups, the plan's go-live path)
Skill stack (DYT Brain, Skill stacks): Feature build

## Goal
Carson can run the production stack on his Windows PC (Omen, Docker Desktop) in under 15 minutes. That means the same images as the server, a phone on his Wi-Fi reaching it over HTTPS, a throwaway synthetic company, a backup and its restore check, a rollback to the previous image, and a teardown that leaves nothing behind. AWS is used only at go-live (A54).

## Why
Carson, 2026-12-09: "set it up on my local desktop instead of aws for all rehearsals then only give to aws when it is final". A local rehearsal costs $0 and needs no AWS account, while AWS can cost up to $3.00 for a two-day run. What a desktop cannot prove becomes an explicit checklist for A54's first run, so the risk is named, not hidden.

## Scope
- In:
  - `docs/plan/rooftec-app-plan.md` (the A53b row, line 1553): rewrite it as "Rehearsal on Carson's desktop", with his quote as the dated decision. Every rehearsal is local, and AWS waits for A54. Remove the $3.00 and two-day budget from A53b. A54's "Depends on" keeps A53b.
  - `deploy/docker-compose.rehearsal.yml` (new): an override on top of `deploy/docker-compose.yml`.
    - The same `rooftec-app` and `rooftec-db` images, built from the same Dockerfiles.
    - `mem_limit: 2g` on `app`, to mimic the server size.
    - The photo store as a named volume instead of the `/var/lib/rooftec/photos` host path. There is no `PHOTO_BUCKET`, so the local-disk adapter is used.
    - Caddy mounts `deploy/Caddyfile.rehearsal` (new). It is the production Caddyfile with the same headers and the same token-masking log filters, plus `tls internal` on `{$SITE_ADDRESS}`, the PC's LAN IP.
  - `scripts/rehearsal.ps1` and `scripts/rehearsal.sh` (new). They take the same subcommands:
    - `up`: the build is timed, and the build and start step both record the tag;
    - `check`: `/healthz`, `select postgis_full_version()`, and the app container's peak memory from its cgroup (`memory.peak`, read against the 2 GB limit);
    - `seed`: `server/cli.js bootstrap` with a synthetic company ("Rehearsal Roofing Co", `owner@rehearsal.test`);
    - `backup`: the real `ops/backup/backup.sh` and `restore-check.sh` against a local folder. They take one compose file, so pass them `docker compose -f base -f override config` written to a temporary merged file;
    - `rollback`: restart on the previous image tag, recorded in a local state file;
    - `ca`: copy Caddy's local root certificate out so the phone can trust it;
    - `down`: `down -v`, then remove the rehearsal images, the temporary files and the state file.

    Where `deploy/remote-deploy.sh` can run locally through its existing settings (`APP_DIR`, `STATE_FILE`, `DOCKER`) without root, apt or systemd, reuse it for `up` and `rollback` rather than writing that logic again. Otherwise mirror its tag and state rules, and say why.
  - `deploy/rehearsal.env.example` (new): the four required settings with placeholder values. The scripts generate real random secrets into a git-ignored `deploy/.env.rehearsal` on the first `up`.
  - `docs/runbooks/local-rehearsal.md` (new). Carson follows it in under 15 minutes on Windows: install Docker Desktop, then `up`, phone, `seed`, `backup`, `rollback`, `down`. It holds the A54 first-run checklist of what a desktop cannot prove:
    - arm64 on the real instance;
    - the server's role reaching S3;
    - the bucket refusing a wrong size or fingerprint through an upload link;
    - real DNS and the real certificate;
    - the image build's peak memory on the 2 GB server;
    - the real AWS bill;
    - SSM's one command;
    - the offsite backup copy.
  - `infra/aws/README.md` Step 5 (line 120): point to the local runbook. The OpenTofu `rehearsal` switch stays in place and unused.
  - Tests:
    - a unit test that reads the override and the rehearsal Caddyfile: same images as the base, `mem_limit` 2g on app, no `PHOTO_BUCKET`, `tls internal`, and the token-masking filters still present;
    - `bash -n` and `shellcheck` on `rehearsal.sh`.
  - `docs/changes/2026-12-09-a53b-local-rehearsal.md` (or the CHANGELOG, if PR 77 has not landed at push time), `docs/tasks/A53b.md`, and `CURRENT_STATE.md`.
- Out:
  - Any AWS call, account or apply.
  - MinIO and any other new tool. The local-disk adapter has no upload links, so the upload-link path stays on the A54 checklist. Recorded decision: MinIO is a new outside tool (AGPL) that needs Carson's yes, and the signed-link refusal is a property of the real bucket anyway.
  - Changing `deploy/docker-compose.yml`, `remote-deploy.sh`, the backup scripts or `server/blob/`. If one of them cannot run locally without a change, stop and report.
  - Running the rehearsal itself. That is Carson's, on his PC.

## Context pointers
- `deploy/docker-compose.yml`: services and env at lines 19 and 36-52; photo bind at line 52.
- `deploy/Caddyfile`: line 13 is the site address and line 24 the proxy.
- `server/blob/index.ts`: lines 119-124 pick the store; the disk adapter has no `uploadLink`.
- `deploy/remote-deploy.sh`: the state file at lines 44-53, the tag at line 124, `previous` from about line 190.
- `ops/backup/backup.sh` (lines 52-69) and `restore-check.sh` (lines 20-34): `COMPOSE_FILE` takes one file, and `RCLONE_REMOTES` and `PHOTO_SOURCE` take rclone locations.
- `server/cli.js`: lines 134-146 are the bootstrap.
- Tests to keep green: `tests/unit/deploy-workflow.test.ts`, `tests/unit/backups.test.ts` and `tests/unit/infra-check.test.ts`.

## Constraints
- $0. No new dependency, package or tool, and no account.
- W9: Caddy, PostgreSQL and PostGIS run unmodified, as already listed.
- No secrets in git. The rehearsal env file is git-ignored, and only the example is committed.
- Synthetic data only. No real customer, owner or permit data.
- PowerShell cannot be run here (no `pwsh`). Keep `rehearsal.ps1` a thin mirror of `rehearsal.sh`, with the same steps and messages, and mark it "not run here" in the task record.

## Acceptance checks
- [ ] `docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.rehearsal.yml config` exits 0 with a placeholder env. If Docker is not available here, the unit test parses both files instead, and that is recorded.
- [ ] The new unit test passes: same images, `mem_limit` 2g, no `PHOTO_BUCKET`, `tls internal`, and the token filters kept.
- [ ] `bash -n scripts/rehearsal.sh` and `shellcheck scripts/rehearsal.sh` exit 0.
- [ ] `npx vitest run tests/unit/deploy-workflow.test.ts tests/unit/backups.test.ts tests/unit/infra-check.test.ts` passes. So do `npm run typecheck`, `npm test`, `npm run secrets:check` and `npm run licenses:check`.
- [ ] `git status --ignored` shows `deploy/.env.rehearsal` as ignored.
- [ ] The A53b plan row names Carson's quote and date, and A54's row and the runbook hold the first-run checklist.
- [ ] A person reading `docs/runbooks/local-rehearsal.md` can count no more than seven commands from a clean PC to the phone signing in.

## Decisions from the plan gate (2026-12-09, under "just do recommended")
- **Backups on Windows.** `backup.sh` and `restore-check.sh` need `sh`, `age`, `rclone`, `flock` and the docker CLI on the host. Stock Windows has none of them. So `rehearsal.ps1 backup` runs `wsl bash scripts/rehearsal.sh backup` when a WSL Linux distribution with those tools is present. Otherwise it says the step is skipped and lists it for A54. Installing a WSL distribution on Omen is Carson's call (free, but an install), and it is listed as an open item. Default: skip it, and A54 checks the backup. The bash script runs it directly on Linux and macOS.
- **Settings.** The base file reads its secrets through Compose interpolation, not `env_file`. So every script call passes `--env-file deploy/.env.rehearsal`. The override does not declare ports again. The photo volume replaces the base one by matching the container target `/app/data/blobs`.
- **The LAN address.** Every `up` works out Omen's current LAN IP again, and rewrites both `SITE_ADDRESS` and `BETTER_AUTH_URL` (`https://<IP>`) in the rehearsal env file, because the router can hand out a new address. `seed` prints the one-time set-password token, and the runbook gives the full set-password address on that IP.
- **Rollback.** `up` tags the images with the commit's short hash. `up --tag <name>` builds the same commit again under a second tag; the build cache makes that quick. `rollback` then moves to the previous tag through the state file, which exercises the tag and state rules without a second full build.
- **The merged compose file.** The file written by `docker compose ... config` holds secrets. It goes in a git-ignored `deploy/.rehearsal/` folder, is removed on `down`, and keeps the project name, so `exec` reaches the running stack.
- **Line endings.** Add `.gitattributes` with `*.sh text eol=lf`, so a Windows checkout cannot break the shell scripts the image and the backups use.
- **Memory.** The server is a t4g.small (2 CPUs, 2 GB, arm64; `infra/aws/variables.tf:10`). `mem_limit: 2g` on `app` mimics the app's ceiling. It does not mimic the database and Caddy sharing that same 2 GB, nor arm64. Both are on the A54 checklist.
- **The 15-minute goal** counts Carson's steps. The first image build on Windows is measured and reported separately.
- **The Caddyfile test** is a parity test. The rehearsal file must equal the production file except for the site line and `tls internal`.
- **The plan row.** Add a dated line under A53b with Carson's quote. Mark the 2026-11-17 decision as superseded; do not delete it. Leave `docs/reference/fixture-signoff-2026-11-17.md` untouched, since it is a record. Update the `CURRENT_STATE.md` lines that say A53b needs his AWS account.

## Tickets
- **T1:** `deploy/docker-compose.rehearsal.yml`, `deploy/Caddyfile.rehearsal`, `deploy/rehearsal.env.example`, `.gitignore` (`deploy/.env.rehearsal`, `deploy/.rehearsal/`), `.gitattributes`, and `tests/unit/rehearsal.test.ts`. Check: `npx vitest run tests/unit/rehearsal.test.ts`, plus `docker compose ... config` with the example env (Docker is present here).
- **T2:** `scripts/rehearsal.sh` and `scripts/rehearsal.ps1`. Depends on T1. Check: `bash -n` and `shellcheck`. Also a dry `up`/`check`/`down` here if Docker can build. If the build is too slow here, it is not run, and that is recorded.
- **T3:** the plan rows (A53b and the A54 checklist), `docs/runbooks/local-rehearsal.md`, `infra/aws/README.md` Step 5 and `CURRENT_STATE.md`. Parallel with T1.
- **Last:** `docs/tasks/A53b.md` and the change note.

## Open questions
- Is Carson's phone on the same Wi-Fi as Omen, and can he install a root certificate on it? Recommended default: yes, with the runbook's steps for iPhone and Android. If he can't, the phone part waits for A54 and is listed there.
- Installing a WSL Linux distribution on Omen, which the backup step needs on Windows. The default is no, and the backup is checked at A54.
- Windows Firewall must allow ports 80 and 443 on a private network. The runbook says so. A script does not change firewall rules.
