## 2026-12-16: Sample 2b, the Sample Court cul-de-sac (migration 311)

Brief: [sample2-culdesac](../briefs/sample2-culdesac.md). Task record: [sample2-culdesac](../tasks/sample2-culdesac.md).

Carson, 2026-12-15 (through the coordinator): "i want you to create an entire culdesac of different generated homes of about 12 in a neighborhood size and shape like the picture. of your own generated homes."

### What changes for the Owner
- **Add sample job** now makes a whole fictional cul-de-sac, **Sample Court** in west Missoula, from sample 1's `fixtures/sample-missoula/culdesac/`. It makes twelve sample buildings with footprints, plus the jobs each stage needs, all through the app's own API. The answer is listed per lot.
  - **Lot 7, 107 Sample Ct:** the main full-replacement job (sample 1's house, moved from 409 Woodford St), with every step PR 277 built.
  - **Lot 1:** not visited (a building only).
  - **Lots 2, 3 and 11:** no answer, not interested, come back later. These are canvass statuses. A knock needs the canvasser's peddler licence on file; without one they are held as `no_peddler_licence_on_file`, and no licence is made up.
  - **Lot 4:** interested, a lead.
  - **Lot 5:** inspection booked, a calendar inspection that notifies no one.
  - **Lot 6:** the older terracotta roof (1963), inspected with storm damage, measured from its own studio file.
  - **Lot 8:** quoted, a draft quote from its own measurements.
  - **Lots 9, 10 and 12:** signed, in production and completed. After legal 1 (a Montana agreement warns with Acknowledge instead of stopping), a lot whose quote is approved gets a real drafted agreement through the app's route (its warning acknowledged; the lot's one contact the signer), and its stage is held as `practice_signature_pending`: the no-send guard still refuses to execute a sample agreement until practice signing is built. A lot whose quote total is unknown has nothing to draft (agreement `waiting_for_quote`, stage held `agreement_not_executed`). The main job's agreement step reads `ready_to_prepare` (main's rule).
  - **Photos:** each neighbour job gets its `front.jpg` as a before-work photo.
  - **Storm:** the sample storm moves to Sample Court.
- **Re-running Add** completes any lot or step that is missing and changes nothing already done. It answers "already added" only when every lot is complete.
- **Leads the Owner makes count as samples.** A lead the Owner makes on a Sample Court pin, with no special request, is a sample: tagged, labelled, never sent, and removed by Remove. This closes open item 19.
- **No real data joins a sample building.** A sample building never joins a parcel, an owner on record or a permit: in the drawer, the canvass phone's door address or the walk list. Sample storms ring only sample places, and real storms only real ones.
- **Remove** deletes the twelve buildings, their canvass rows, the jobs, photos and history, and nothing else. The page warns that map tiles may show the pins for up to an hour.

### Database (migration 311)
- **`building_index.sample`:** tagged at insert from `rooftec_sample.add` and fixed after; `source` gains `sample`.
- **Inheritance:** a property on a sample building is sample, and a project on a sample property is sample. `createOrOpenProject` also sets `rooftec_sample.add` when its building or property is sample, so the contact is tagged.
- **`sample_purge()`** now seeds every public table that has a `sample` boolean column, read from the catalog. A new sample table needs no function change. Its search path stays pinned and execute stays granted to `rooftec_app` only.
- **Importer:** the buildings importer exports its insert step (`insertStructures`). Its gone sweep and its updates never touch a sample row.

### Decisions (each: Carson, 2026-12-16: build with the recommended option; he may change it later)
- **The place.** Sample Court is anchored at 46.89825, -114.0810 (the cul-de-sac's mouth), on open field in west Missoula. Lots are `101`–`112 Sample Ct, Missoula, MT 59808`.
  - Checked 2026-12-16 01:22 UTC on the twelve final lot points, counts only: their envelope, -114.081709,46.898084 to -114.080291,46.900086, lies within `City_Limits_mso`, holds 0 City address points and 0 `USA_Structures_View` structures.
  - The field is one private parcel. No owner field was read, and the readers skip parcel joins for sample places.
- **Sample buildings** come through the importer's own insert step with source `sample`, release "Sample Court (synthetic)" and the Missoula region. Footprints are rectangles sized by house style and turned to `facingDegrees`.
- **Eight properties, not twelve.** The app makes a property only with a job, so lots 1, 2, 3 and 11 are a building and a canvass row.
- **Add stays one request.** A timed Add took 4.2 s locally. The Caddyfile sets no response timeout, and there is no load balancer.
- **Without SAMPLE prices, every neighbour's quote total stays unknown** on a fresh company. Lane sample 2c adds the prices (Carson, 2026-12-16: "SAMPLE prices (Recommended)").
- **Each company owns its sample buildings and storm** (`sample_company_id`, set at insert, fixed after). Their source ids and storm key are per company, and status, readers and Remove see only the caller's own (this replaces an earlier single-company assumption, found false when parallel e2e companies collided). Migration 311 deletes sample storm rows that migration 310 wrote with no company; the next Add makes them again.
- **A sample building and a real property never meet.** A lead that names a sample building at an address a real property holds (or a real building at a sample property's address) is refused with 409 (`sample_address_is_real`, `sample_address_is_sample`); nothing is linked, tagged or made.
- **A failed step is not a hold.** A 5xx, an answer with no code, or a failed or unreachable file upload is recorded `failed`, the lot's closing note is not written, and Add answers `failedSteps` with a hint; a second Add retries the lot. Only the app's own 403 or 409 refusal with a code is a `held` step.
- **Canvass counts and the CSV leave sample buildings out** unless `includeSample=1` (the selection's `byStatus` and `total`, the territory building counts, `export.csv`). The dots on the map still show them.

- **Each company has its own sample buildings and storm (migration 311).** `building_index` and `storm_report` gain `sample_company_id` (set at insert from `rooftec_sample.company`, forced, never changed; a sample row with no company is refused RT409 `sample_company_missing`; a real row has none). 310's company-less sample storm rows are deleted by 311 (nothing references them; the next Add makes them again). Add keys each lot's building source id and the storm key by company; `GET /api/sample-job` computes `present` and `complete` from the caller's company and returns `companyId`; `sample_purge()` takes only the caller's rows. Readers show a company the real rows and its own sample rows only (`server/sample-scope.ts`): building tiles, list, detail and source counts, canvass selection, dots, territories, export, assign and events, walk list, drawer, watched ring, storm reports, days and history, and lead-on-building.

### Upgrade from the 310-era sample
- **Add refuses over an older sample job.** A sample project on no Sample Court address (the 310 job at 409 Woodford St) makes `GET /api/sample-job` answer `legacy: true`, and Add answers 409 `sample_legacy_job`: "Remove the old sample job first, then Add." Nothing is written. Remove takes the old job, then Add builds Sample Court. Migration 311 deletes the 310-era company-less sample storm.
- **Test:** `tests/integration/sample-upgrade.test.ts` migrates a database only to 310 (`createWorld({ upgrade })`), seeds the Woodford job and the company-less storm, applies every later migration, and walks read, refused Add, Remove (every table's rows as before, audit +1) and Add.

### Waiting
- **Rig photos:** each neighbour job (lots 4, 5, 6, 8, 9, 10, 12) gets its 8 rig photos by their manifest stage (all `inspection` today) through the real photo upload, beside its front photo as before_work; the files are a lazy glob, and a re-run uploads nothing twice.

### Checks
- `npm run typecheck`: clean.
- `npm test`: 6,491 passed. The one failure was in another builder's worktree copy (`.claude/worktrees/`), not in the repository.
- **Integration:** `sample-*` 7 files and 56 tests; `sample-buildings` 8; canvass phone, table guard and sample suites 59.
- **Playwright** `sample2-missoula-job`: passed on a fresh database.
- **Docker:** a context build carries `fixtures/sample-missoula/{culdesac,house}` and nothing else under `fixtures/`.
