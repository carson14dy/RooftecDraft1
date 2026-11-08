# Task record: pinned age and rclone in CI

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | Make CI's "Backup tools for the T9 backup tests (age, rclone)" step fast and deterministic without weakening it |
| Approved | Carson DeYoung, 2026-11-07, in this session's prompt |
| Goal | Pinned release binaries from GitHub, each checked against a SHA-256 in the workflow, installed into `/usr/local/bin`; `timeout-minutes` kept; the T9 backup tests run with them, not skipped. `deploy.yml` and `infra/oracle/cloud-init.yaml` unchanged |
| Session | Claude Code, cloud session: https://claude.ai/code/session_01P7Y4wsineid1y9nLCzDrBA |
| Model and effort | Model not written here: this environment keeps model identifiers out of repository files, and the session page shows it. Effort: not measured |
| Branch | claude/determined-galileo-9z3q0z, from main at 81419b9 (PR 14 merged) |

## The problem

On 2026-11-06 the step `sudo apt-get install -y age rclone` timed out on PR 13 and PR 14. The runner's mirror (`azure.archive.ubuntu.com`) served about 35–50 KB/s: age (1.9 MB) took 39–53 s, and rclone (17.3 MB) did not finish inside the 5-minute cap. The mirror was slow but did not stall, so apt retries and timeouts would not have helped. A re-run passed both times. These figures are from Carson's prompt; this session did not measure them.

## What changed

- **`.github/workflows/ci.yml`, integration job.** The step now:
  - downloads `age-v1.1.1-linux-amd64.tar.gz` from FiloSottile/age and `rclone-v1.60.1-linux-amd64.zip` from rclone/rclone, with `curl --fail --retry 3 --connect-timeout 20 --max-time 60`. The per-attempt limit ends a slow download, so the retry tries again rather than using up the cap;
  - checks both archives with `sha256sum --check --strict` against hashes written in the step, before extracting or installing anything;
  - installs `age`, `age-keygen` and `rclone` into `/usr/local/bin`, then prints their paths and versions to the log;
  - runs under `timeout-minutes: 3` (was 5).
- **Versions:** these are the versions Ubuntu 24.04's apt installs, and the Oracle server runs Ubuntu 24.04 (`infra/oracle/compute.tf`). CI therefore tests what production runs. rclone 1.60.1 supports `copy --immutable`, `check --one-way` and the `:local:` backend, all of which `ops/backup/backup.sh` uses.
- **Hashes:**

  | Archive | SHA-256 | Cross-check |
  |---|---|---|
  | age v1.1.1 linux-amd64 | `cf16cbb108fc56e2064b00ba2b65d9fb1b8d7002ca5e38260ee1cc34f6aaa8f9` | None available: the v1.1.1 release publishes no sums or signature. The hash is the first download's, and any later change to the asset fails the step |
  | rclone v1.60.1 linux-amd64 | `fd6bc19cc7fadb13538cc109128bf92ef47762a83a3eaf2ab699b03bb2a1fe32` | Matches the release's `SHA256SUMS`. That file has a good signature from key `FBF7 37EC E9F8 AB18 604B D2AC 9393 5E02 FF3B 54FA` (Nick Craig-Wood), imported from rclone.org/KEYS |

- **Variable names:** the step's variables are `PIN_AGE`, `PIN_RCLONE` and so on. rclone reads every `RCLONE_*` environment variable as one of its own flags. A first draft used `RCLONE_VERSION`, and rclone took it as `--version=v1.60.1` and exited 1. The local run below caught it.
- **Not changed:** `deploy.yml` and `infra/oracle/cloud-init.yaml`, which install from apt on the server. The T9 test's CI guard is also unchanged: under `CI`, missing tools throw, so the tests cannot skip.

## Checks

Defects: none found by these checks. (Line added 2026-11-08 for the G7 record fields.)

| Check | Result |
|---|---|
| The step's own `run` block, taken from `ci.yml` with PyYAML and run with its `env`, with no age or rclone on PATH (apt's age removed first) | Pass in 1.3 s: both archives `OK`; `/usr/local/bin/age`, `age-keygen` and `rclone`; `age` v1.1.1, `rclone v1.60.1` (go1.19.3, static) |
| The same block with the rclone hash altered | Exit 1 at `sha256sum` (`rclone.zip: FAILED`), with nothing installed |
| T9 backup tests (`tests/integration/t9-backups.test.ts`) with `CI=1`, verbose reporter, only the pinned binaries on PATH, PostgreSQL 16.15 + PostGIS 3.4.2 locally | 13 of 13 pass, 0 skipped, 53.8 s |
| Secret scan (all 272 tracked files), licence check | Pass. No new dependency: age and rclone run on the host and are not shipped |
| CI on PR 15, first run (head c62226e) | All five jobs green. The backup-tools step ran in 0.9 s (00:46:34.97 to 00:46:35.89 UTC): both archives `OK`, `/usr/local/bin/age`, `age-keygen` and `rclone`, age v1.1.1, rclone v1.60.1. The integration job took 3 min 0 s; `t9-backups.test.ts` passed 13 of 13 in 70.6 s on PostgreSQL 18, none skipped; all database tests passed 209 of 209 across 14 files |

Exit lines: none touched. This is a CI change outside the plan's task list.

## Open items

None for Carson. If upstream ever replaces a release asset, the step fails at the hash check and names the archive, which is the intended behaviour.

## Time and cost

| Field | Value |
|---|---|
| Wall clock | 00:39 UTC to 00:46 UTC for the change and local checks; first CI run 00:46 to 00:49 UTC |
| Provider wait | Not measured |
| User wait | Not measured |
| Cost | Not measured; Carson to fill in from usage |
