# Brief: Sample 7, the project bundle (export, then import)

Project: Rooftec
Tier guess: M for part 1 (export); L for part 2 (import writes every job table, money and audit rows included)
Skill stack (DYT Brain, Skill stacks): Feature build

## Goal
The Owner downloads one zip, the project bundle, holding everything the app keeps for the chosen jobs (default: the sample jobs on Sample Court), and can load it into a local Rooftec (`npm run stack`).

## Why
Carson, 2026-12-16: "After you are done generating the homes, inspection photos, customer information, and customer wants and needs, all documents signatures. And all other information needed from projects. Put it all into a zip folder so I can put it all into a local app."
The coordinator's recommended design (Carson's standing "just do recommended") is recorded below as Carson's recommended choice.

## Scope
- In, part 1 (this brief's first pull request): `server/bundle-export.ts`; `POST /api/bundles` (Owner/Admin); a Settings control below the board ("Download project bundle", sample jobs by default, all jobs as the other choice); `node server/cli.js export-bundle --email <owner> --out <file.zip> [--sample-only | --project <id or job number>...]`; unit, database and end-to-end tests.
- In, part 2 (second pull request): `node server/cli.js import-bundle <file.zip> --email <owner>` into an empty company on a local install; the round-trip test.
- Out: deploying; changing what any role sees; the sample builder itself (lanes sample 2 and 6); a new pixel reference.

## The zip (format rooftec-bundle/1)
- `bundle.json`: format version, schema version (`schema_version()`), app version (git SHA or "unknown"), export time, area(s), the choice made, the projects (job number, id, address, sample), and every file with bytes and SHA-256. Written last.
- `projects/<job-number>/project.json`: `summary` (plain fields a reader wants first), `records` (every row the app holds for the job, table by table: rows with this project_id, the grandchild tables of `server/project-history.ts`, rows of the job's property that belong to no other job, and every row those rows point at through a foreign key, so the job loads on its own), `people` (id, name, role only), `history` (as the history route returns it), `audit` (the audit_event rows for the job's records). Binary cells become `{ "$file": "<path in the zip>", "sha256": "…", "bytes": n }`; geography cells are EWKT text; columns that are secrets (link token hashes) are left out and named.
- `projects/<job-number>/documents/*.pdf`: every document the Documents list shows the Owner, as the app serves it (`documentsOfJob` and the document route's bytes; the SAMPLE watermark is the app's own).
- `projects/<job-number>/signatures/`: returned signed files and signature images (agreement_return_file, change_order_return_file, quote_signed_copy) and `signatures.json` (the signing records with their evidence).
- `projects/<job-number>/photos/<stage>/<id>.<ext>`: the originals from the blob store, and `photos.json` (id, stage, section, captured time, size, SHA-256, the inspection line it is linked to; caption and camera pose read "not recorded" because the app stores none).
- `projects/<job-number>/models/`: the job's model files (house.glb, the studio file, roof planes) from the blob store.
- `projects/<job-number>/files/<table>/`: any other binary cell.
- `csv/projects.csv`, `customers.csv`, `quotes.csv`, `payments.csv`, `photos.csv`: flat tables for any other app, escaped against spreadsheet formulas.
- `README.md`: the layout, the field meanings and how to load it.

## Constraints
- One read-only repeatable-read transaction for all the records (a consistent snapshot); the export's own audit row is written after, in its own transaction.
- Deterministic: tables, rows and files in a fixed order; zip entry times are the export time; two exports of unchanged data differ only in bundle.json's export id and time.
- Streams: one job at a time; blob bytes are streamed and hashed as written. A bundle past the zip's 4 GB limit (no ZIP64) is refused before it starts, in plain words ("choose fewer projects").
- Privacy: the Owner/Admin's own view through `withTenant` and row-level security; no auth table, session, password hash, two-factor value or link token reaches the bundle (a test asserts it). The exporting member's own notes, tasks and lists on the job come in; other members' private notes, tasks and lists, and notifications, stay out. The job's step log (project_step_entered) comes in. Token-hash keys are stripped from audit and jsonb values at any depth.
- Sample selection reads `project.sample`; nothing counts on twelve.
- No migration in part 1. No new dependency (fflate is already used).
- Tests use the sample job or synthetic data; no zip is committed.

## Acceptance checks
- [ ] `npm run typecheck` exits 0; `npm test` passes (bundle layout, manifest, determinism units).
- [ ] Database test: Add the sample job, export the sample bundle; every sample project is in it; every file's SHA-256 matches bundle.json; the photos match the blob store; no secret column or auth table is present; a Crew member is refused; two exports match except for the export id and time.
- [ ] End-to-end: the Owner presses "Download project bundle" in Settings and gets a zip (the default, sample jobs: none in that test company; then All jobs: bundle.json names the job the test made, and its project.json is there).
- [ ] Part 2: import into an empty company; counts and files match; a second import changes nothing; export, import, export again gives identical project data. The comparison ignores only these, as `tests/integration/sample7-import.test.ts` states:
  - `company_id`, and the company id where it sits inside a text value (stored-file keys and the like);
  - rows bootstrap already made, which are matched by name (area, stages, lead sources, team);
  - the exporting Owner's user and membership ids;
  - `blob_key` (the bytes are compared);
  - audit numbers and `seq` numbers (order kept);
  - `data_region.created_at`;
  - the one import audit row.

## Open questions
- Part 2 loads rows as a restore does (the ids, times and audit kept), not by replaying each service, because a replay makes new hashes, times and audit rows and so cannot keep the audit. Recorded as the recommended choice; Carson can say otherwise.
