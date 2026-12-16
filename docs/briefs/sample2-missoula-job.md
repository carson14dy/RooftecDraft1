# Brief: Sample Missoula job (sample 2)

Project: Rooftec
Tier guess: L (schema, a SECURITY DEFINER delete path, sends, money totals; four or more tickets)
Skill stack: Feature build

## Goal
The Owner presses **Add sample job** in Settings (or runs `node server/cli.js sample-add --email …`). A complete, plainly labelled **SAMPLE** Missoula job then appears, so Carson can try every screen without a real customer. **Remove sample job** (or `sample-remove`) deletes every sample record and file and nothing else.

## Why
Carson, 2026-12-15: "make sample data for everything for testing instead of me using real data for a real customer. But make the address within missoula city limits. and use all information based in missoula." The app is owner-only (2026-12-14), and Missoula is the main market (A60a to A60e).

## Fixed facts (checked 2026-12-15 20:44 UTC; public layers, named fields only, no owner fields read)
- **Address:** 409 Woodford St, Missoula, MT 59801.
  - City of Missoula `Missoula Address Points_mso` FeatureServer/0: `StreetName='WOODFORD' AND StreetNumber=409` returns count 0. The neighbours are 401 and 411. Only StreetNumber, StreetName, StreetType and geometry were requested.
- **Point:** lat 46.861041, lng -114.002366, on Woodford St's right-of-way between the odd and even lots.
  - `City_Limits_mso` FeatureServer/0 point intersect: count 1, so the point is inside the city limits.
  - `ParcelsWithAddressAndOwner_mso` point intersect: 0 features (OBJECTID only).
  - Montana Cadastral `msdi_cadastral_map_v1` MapServer/1: one right-of-way polygon with PARCELID null (PARCELID only).
  - So no owner on record joins to the sample property.
- **People (fictional):**
  - names: Sam Sample (customer) and Sasha Sample (household);
  - phones only in 406-555-0100..0199: 406-555-0142 and 406-555-0143;
  - emails only @example.com: sam.sample@example.com.
  - Nothing comes from public sources.
- **Montana:** MTR-1..5 are unset (docs/spec/constants.md, "Montana rule set"), so a Missoula job's clocks read unknown and its agreement is held.
  - The real API refuses an agreement draft with 409 `rule_set_unknown` (server/agreements.ts:1113/:1140).
  - The payment schedule, change order and material order need an executed agreement (payment-ledger.ts:160, change-orders.ts:92, materials.ts:941).
  - The sample job therefore stops exactly where a real Missoula job stops; those screens show held or not ready. No rule value is invented, and no South Dakota rule applies.

## Design (coordinator decisions; Carson, 2026-12-15: "just do recommended")
1. **Sample tag.**
   - Migration 310 adds `sample boolean not null default false` to the root tables: `project`, `property`, `contact`, `storm_report`, plus any other root the Add creates that is not a foreign-key descendant of these.
   - A BEFORE INSERT trigger sets `new.sample := (current_setting('app.sample', true) = 'on')`.
   - A BEFORE UPDATE trigger refuses any change of `sample`, so a real record can never be turned into a sample and then removed.
2. **How Add sets the tag.**
   - `route()` in server/api.ts sets the transaction-local `app.sample = on` only when the request carries the header `x-rooftec-sample: add` and the actor is the Owner/Admin.
   - Every child record (quote, photo, note, measurement …) hangs off a sample root by foreign key.
3. **Add uses the app's own API.**
   - It makes in-process HTTP requests against the API router as the Owner: the Owner's own cookie from Settings, or for the CLI a short-lived session made with Better Auth's internal adapter and deleted afterwards.
   - So authorize(), job scope, the services, the audit triggers and the invariants all run exactly as for a person. No direct table writes, except the synthetic storm, which goes through the storm importer's own write function (server/storm/import.ts upsertReports) with `notify` off.
4. **Idempotent Add.** If the company already has a sample project, Add answers "already added" and changes nothing.
5. **Remove.**
   - `sample_purge()` is SECURITY DEFINER and executable by rooftec_app only, following migration 074's transaction-local flag pattern.
   - It takes the company's sample roots and the shared sample storm rows, walks every foreign key in the catalog to collect their descendants, and refuses (RT409) if that set reaches a root-table row whose `sample` is false.
   - It deletes the sample rows' `audit_event` rows (choice: they hold only fictional events), then the set, with `append_only()` allowing a DELETE only while `rooftec_sample.purge` is on inside this function. The app role still has no DELETE.
   - It writes one audit row, "sample job removed", with per-table counts, and returns the blob keys. The server then deletes each blob file that no remaining row references, using a new `delete` on the blob-store interface (local and S3).
   - Copies already in a backup stay until that backup expires.
6. **Job numbers.** Sample projects take numbers from a separate counter starting at 90001, so the real sequence has no gap after Remove.
7. **Nothing leaves the app.**
   - A database trigger refuses with RT409 `sample_no_send` (pgError turns it into a 409 with the words): a `delivery` that leaves draft (queued, handed or sent), a signed link, or a review request for a sample project.
   - A delivery may be created and kept in draft (amended 2026-12-15 after the walk test: receipts and other drafts are records, not sends).
   - The screens' send buttons answer a sample job with the reason.
8. **Left out of totals.**
   - The CPA export, the reports' totals and the dashboard money totals leave sample projects out unless the Owner ticks "Include sample job". So does the Index CSV.
   - Lists (Index, pipeline, map) still show the sample job, with a **SAMPLE** label, so Carson can open it.
9. **Measurements and photos.**
   - They come from sample 1's `fixtures/sample-missoula/house/*.rooftec.json` and renders, through the real studio-intake routes (preview, import, confirm, giving a *measured* measurement) and the real photo upload.
   - Until sample 1 merges, Add skips both steps and reports "waiting for the sample house". The quote then waits too.
   - The tests use `fixtures/studio/synthetic-v1.rooftec.json` as a test-only stand-in.
10. **Left out, recorded as open items.**
    - The canvass visit: it needs a building from the shared building index, so a sample visit would sit on a real house's footprint.
    - Closeout: it makes no sense before an executed agreement.

## Tickets
- **T1 (DB): migration `db/migrations/310_sample_records.sql` and `tests/integration/sample-records.test.ts`.** The tags, the triggers, the job-number counter, the `append_only` bypass, `sample_purge()` and the send-guard triggers, tested at SQL level through the app role.
- **T2 (server): sample-job add/remove.**
  - New: `server/sample-job.ts`, `server/sample-job-routes.ts`.
  - Edits:
    - `server/api.ts`: the header to app.sample hook, and route registration;
    - `server/authorize.ts`: the action `sample.manage`, Owner/Admin fixed;
    - `server/app.ts` and `server/cli.js`: `sample-add` and `sample-remove`;
    - `server/blob/*`: delete.
  - Test: `tests/integration/sample-job.test.ts`, covering add, add twice, remove (no rows left, a real job's rows unchanged, compared by per-table counts and row hashes enumerated from the catalog), nothing sends, and the CLI path.
- **T3 (server): totals.** The `includeSample` filter in reports.ts (CPA export and totals), count-reports.ts, dashboard-cards.ts and index-lists.ts (CSV); `sample` in the project payloads the screens read. Unit and integration tests.
- **T4 (UI):**
  - the Settings "Sample job" section;
  - the SAMPLE label on the project header, Index and pipeline rows, and the map drawer;
  - the send buttons disabled with the reason;
  - the "Include sample job" toggles;
  - the words files;
  - the e2e `tests/e2e/sample2-missoula-job.spec.ts`.
  - Existing pixel references stay at 0 different pixels.
- **T5 (docs):**
  - the change note `docs/changes/2026-12-15-sample2-missoula-job.md`;
  - the task record `docs/tasks/sample2-missoula-job.md`;
  - open-items lines and the CURRENT_STATE line;
  - the permissions.md row for `sample.manage` and the data-model.md columns.

## Acceptance checks
- [ ] `npm run typecheck` and `npm test` exit 0
- [ ] `npx vitest run -c vitest.integration.config.ts tests/integration/sample-records.test.ts tests/integration/sample-job.test.ts` passes
- [ ] Add twice gives one sample job.
- [ ] After Remove, every table's row count equals the count before Add, and a real job's rows are unchanged.
- [ ] Every send path for the sample job answers 409 `sample_no_send`.
- [ ] The CPA export and Index CSV leave the sample job out unless asked.
- [ ] `npx playwright test tests/e2e/sample2-missoula-job.spec.ts` passes: Settings adds the sample job, and its project, quote, agreement (held) and payments screens open with the SAMPLE label.
- [ ] `npm run secrets:check`, `npm run licenses:check` and `npm run constants:check` pass
- [ ] CI green on the PR head

## Open questions (built with the recommended option; Carson may change them)
- Delete the sample's audit rows on Remove (chosen), or keep them as migration 074 does?
- Sample job numbers start at 90001 (chosen) rather than taking the next real number.
