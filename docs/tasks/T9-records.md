# Task record: T9, records part (P01)

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | T9, the record export and restore part that closes P01 (b1-slice.md). Photos, nightly encrypted backups and the offsite copies are T9's P02 part |
| Approved | Carson DeYoung, 2026-11-06: work through the plan's tasks in order without approval stops |
| Goal | FX13, nonvisual parts: export a readable PDF, CSV and a manifest (counts, sizes, SHA-256, attachments left out); reopen it without Rooftec; restore into an isolated environment; reconcile counts, hashes and relationships; prove tenant access afterward. P01 evidence: "Isolated restore of records" |
| Session | Claude Code, cloud session: https://claude.ai/code/session_01P7Y4wp3c7ywkEoXoJivsPx |
| Model and effort | Model not written here: this environment keeps model identifiers out of repository files, and the session page shows it. Effort: max (session setting) |
| Branch | claude/admiring-volta-gtlk1p, restarted from main after PR 8 merged |

## What was built

- **The record export** (`server/export.ts`, `POST /api/exports`, Owner/Admin only): a zip of
  - `csv/<table>.csv` for each of the 16 company tables, ids kept, UTC times, RFC 4180 quoting;
  - `records-summary.pdf`, a readable summary of the open Projects;
  - `manifest.json`: ids, relationships (foreign keys), schema and constants versions, units, and each file's size, row count and SHA-256; it also lists what was left out and why (photos until T8, authentication secrets, other companies);
  - `SHA256SUMS`, for `sha256sum -c`;
  - `README.txt`, with how to open and check it.

  It runs inside `withTenant`, so row-level security keeps it to one company, and it writes an `export` audit row (migration 003).
- **The PDF** (`server/pdf.ts`): a small text-only generator using Helvetica, a standard font, so nothing is embedded and no new PDF dependency is needed.
- **Zip:** fflate 0.8.3 (MIT, no dependencies).
- **Reconcile** (`server/reconcile.ts`, `node server/cli.js reconcile <database>`) compares a restored database with the live one:
  - every table's row count and content hash;
  - every foreign key, present and validated;
  - row-level security, enabled, forced and with its policies;
  - tenant access afterward: each company sees exactly its own rows as `rooftec_app`, and an unknown company sees none.
- **Operator scripts** (`ops/backup/`): `backup.sh` (`pg_dump` custom format plus SHA-256) and `restore-check.sh` (checks the hash, restores into `rooftec_restore_<time>` beside the live database, reconciles), with the runbook in `ops/backup/README.md`.
- **CI:** the restore test runs `pg_dump` and `pg_restore` inside the PostgreSQL 18 container, so client and server versions match.

## Checks

Defects: none found by these checks. (Line added 2026-11-08 for the G7 record fields.)

| Check | Result |
|---|---|
| T9 database tests, locally on PostgreSQL 16.15 | 10 of 10 pass. All database tests: 65 of 65 |
| Export file sizes and SHA-256 | Match the manifest for every file |
| Export counts | Every one of company A's tables matches the database; no company B id or address appears in any CSV |
| Opens without Rooftec | `unzip`, then `sha256sum -c SHA256SUMS` passes; `pdftotext` reads the address and company name from the PDF |
| Awkward text | Commas, quotes and a new line survive CSV quoting |
| Roles | Crew 403, no session 401; company B's export holds only B |
| Isolated restore (dump, restore, reconcile) | Reconciled: all tables, counts and hashes match, every foreign key is present and validated, and the A, B and stranger tenant checks pass. In the restored copy, A sees only its own Project |
| A restore missing one row | Reconcile reports `project_contact` and fails, as it should |
| Operator flow, locally | `node server/cli.js migrate` upgraded an existing 001 database to 003. `pg_dump`, then `pg_restore`, then `node server/cli.js reconcile` printed `RECONCILED` (21 tables, 35 foreign keys, 32 tenant checks) |
| Unit tests, typecheck, secret scan, licences (146 production packages, no copyleft), build, Playwright | Pass |
| `backup.sh` and `restore-check.sh` | Syntax checked (`sh -n`). Not run against Docker Compose here: this environment has no Docker daemon. The first real run is on the Oracle host (T10) |
| CI on the pull request | Reported in the PR |

## Exit lines and fixtures

| Item | Result |
|---|---|
| FX13, P01 part (isolated restore of records) | Passed: export, reopening without the app, isolated restore, reconcile, tenant access |
| FX13, P02 part (photos, the full set, the second operator) | Not run: photos arrive in T8; the 3 GB set and the drill wait for P02 and Carson's second operator |
| B1.3, B1.6, F.5, F.6 (the records part) | Passed for records; the photo, offsite and drill parts come in P02 |

## Waiting on Carson (backup-restore.md open items)

1. The second restore operator (§2 row 21).
2. Company-owned R2 and B2 accounts (§2 row 28).
3. The encryption method and key holder; the scripts write unencrypted dumps until P02.
4. The device for the third copy.
5. Who runs the monthly export test.

## Time and cost

| Field | Value |
|---|---|
| Wall clock | 13:28 UTC (branch restarted after PR 8) to 13:33 UTC (checks done): 5 min. The PDF and export modules were drafted from 13:26 while PR 8's CI ran |
| User wait | None |
| Provider wait | Not measured |
| Cost | Not measured; Carson to fill in from usage |
