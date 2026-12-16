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
  - **Lots 9, 10 and 12:** signed, in production and completed. Each stops at the quote, held while the agreement is held (`rule_set_unknown` / `agreement_not_executed`).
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

### Waiting
- **Rig photos:** sample 1's eight rig photos per home (#295) get attached once they are on main.

### Checks
- `npm run typecheck`: clean.
- `npm test`: 6,491 passed. The one failure was in another builder's worktree copy (`.claude/worktrees/`), not in the repository.
- **Integration:** `sample-*` 7 files and 56 tests; `sample-buildings` 8; canvass phone, table guard and sample suites 59.
- **Playwright** `sample2-missoula-job`: passed on a fresh database.
- **Docker:** a context build carries `fixtures/sample-missoula/{culdesac,house}` and nothing else under `fixtures/`.
