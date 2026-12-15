## 2026-12-15: Sample 2, the sample Missoula job (migration 310)

Brief: [sample2-missoula-job](../briefs/sample2-missoula-job.md). Task record: [sample2-missoula-job](../tasks/sample2-missoula-job.md).

Carson, 2026-12-15: "I want you to create a sample house in blender using cycles. And make sample data for everything for testing instead of me using real data for a real customer. But make the address within missoula city limits. and use all information based in missoula." This lane makes the sample data. Sample 1 makes the house.

### What the Owner can do now
- **Add and Remove.**
  - Settings has a new link, **Sample job** (`/account/practice-job`), with **Add sample job** and **Remove sample job**.
  - The same can be done on the server: `node server/cli.js sample-add --email <owner email>` and `sample-remove`.
  - The API is GET, POST and DELETE `/api/sample-job`, under the new action `sample.manage`, Owner/Admin only.
- **What Add makes.** One job at **409 Woodford St, Missoula, MT 59801**, in the company's Missoula area (Mountain time, Montana rule set). Every step runs through the app's own API as the Owner, so authorization, job scope, the services, the audit history and the invariants all run as they do for a person:
  - **Job:** the property and job (lead), for the fictional customer Sam Sample (406-555-0142, sam.sample@example.com), with the first lead source on the Owner's list. Sample job numbers start at 90001.
  - **Notes:** a note and a task.
  - **Measurements and photos:** taken from sample 1's house when it is in the repository (see Waiting).
  - **Quote:** a quote prepared and approved from the company's own price book. No price is entered, and unset values stay unknown.
  - **Agreement:** the real agreement route refuses with `rule_set_unknown`, exactly as for a real Missoula job, because MTR-1 to MTR-5 are unset.
  - **Schedule:** a tentative schedule entry.
  - **Storm:** a synthetic Missoula hail report through the storm importer's own write function, tagged sample, with no notices.
  - **Result:** Add answers each step in words: added, held (with the reason) or waiting.
- **Labels.** Every sample record is tagged at birth and shows **SAMPLE**: on the job's frame on every tab, in the Index, on pipeline cards and in the map drawer.
- **Nothing leaves the app.** A database trigger refuses a delivery, a signed link or a review request for a sample job with 409 `sample_no_send`, and the screens say "Sample job: nothing for a sample job leaves the app."
- **Left out of totals.** The CPA exports (cash and accrual), the report totals, the count reports and the Index CSV leave the sample job out unless the Owner ticks **Include sample job**. The lists still show it.
- **Remove.** Remove deletes every sample record, its history rows and its files, and nothing else. It writes one history row with the counts, and Add can then run again.

### Found and fixed on the way (also on main before this)
- Quoting a roof whose area came from a Roof Layer Studio confirm answered 500. The quote snapshot check refused the section key `roofWholeRoofStudio` that `server/measurements.ts:280` writes.
  - It is now an optional key (`packages/domain/src/canonical.ts:232`).
  - Snapshots without it canonicalise and hash as before, and `packages/domain/test/section-studio-key.test.ts` pins an existing hash.

### Decisions (each: Carson, 2026-12-15: build with the recommended option; he may change it later)
- **The address.** House number 409 is absent from the City of Missoula's address points.
  - Checked 2026-12-15 20:44 UTC: `Missoula Address Points_mso` FeatureServer/0, `StreetName='WOODFORD' AND StreetNumber=409`, count 0; 401 and 411 exist. Only number, street, type and geometry were requested.
  - The point is 46.861041, -114.002366, on Woodford St's right-of-way. `City_Limits_mso` point intersect: count 1. `ParcelsWithAddressAndOwner_mso`: no feature (OBJECTID only). Montana Cadastral MapServer/1: one right-of-way polygon with no PARCELID (PARCELID only).
  - So no owner on record joins to the sample. No owner field was read.
- **People are fictional.** Phones only in 406-555-0100..0199, emails only @example.com.
- **Tagged at birth, never after.**
  - The tag is set only when the request carries `x-rooftec-sample: add` from the Owner/Admin. That sets the transaction-local `rooftec_sample.add`, which the insert triggers read.
  - A BEFORE UPDATE trigger refuses any change of the tag, so a real job can never be turned into a sample and removed.
- **Remove deletes the sample's audit rows** and writes one row with the counts. Migration 074's delete for good keeps them; these rows hold only fictional events.
- **Sample job numbers start at 90001,** so the real numbering has no gap after a Remove.
- **The sample stops where a real Missoula job stops.**
  - The agreement is held (`rule_set_unknown`). The payment schedule, change order, material order and closeout need an executed agreement, so their screens show held or not ready.
  - No Montana value is invented and none is borrowed from South Dakota. Those steps come to the sample once Carson and counsel sign MTR-1 to MTR-5.
- **No canvass visit.** A visit needs a building from the shared building index, and the nearest footprint is a real house.
- **Household member held.** No API adds a second contact to a job (`POST /projects` takes one, and `POST /projects/:id/contact` edits the primary), so Sasha Sample is not added. Step `no_route_adds_a_second_contact`.
- **The page address is `/account/practice-job`.** `app/routes.ts` keeps the word "sample" for the design's sample test build (`tests/unit/port-isolation.test.ts`). The page and link read "Sample job".
- **The send buttons answer a sample job with the reason** (a toast, and the same sentence on the frame of every tab) rather than greying out. The generated boards have no disabled slot.

### Added after the first review (2026-12-15)
- **Guard.** `sample_no_send` lets a delivery in `draft` through, so receipts and other drafts work on a sample job. Queued, handed and sent are still refused, and so are signed links and review requests.
- **New Add steps:**
  - an inspection finding with hail damage;
  - a fictional permit `SAMPLE-0001` ("City of Missoula (sample)");
  - a delivery schedule entry.
- **Held steps.** Every step past the agreement is listed as held with `rule_set_unknown`. The review request is held as "nothing leaves the app".
- **Re-running Add.** A second Add answers "already added" with the hint "Remove, then Add, to pick up the sample house and any new steps."
- **Photos.** They follow sample 1's `renders/manifest.json` (phase, shot, slot, file) into the four photo phases.
- **Walk test.** `tests/integration/sample-walk.test.ts` walks a sample-tagged job on a South Dakota test company (a test vehicle, never sample data) through payment schedule, deposit, receipts, change order, schedule, work day, permit, completion, warranty and closeout papers. A sample job's in-person signature and execute stay refused by the guard (open-items "Sample 2", line 15).

### Sample 1's house wired in (2026-12-15)
- **Default house.** Add uses sample 1's `fixtures/sample-missoula/house/` by default. It is bundled into the server build by `server/sample-house-files.ts`; `.dockerignore` lets only that folder into the build stage, and the Dockerfile is unchanged.
- **Measurements.** They come from the studio confirm (measured).
- **Photos.** Add follows sample 1's `renders/manifest.json` (sample 1 part 2) and uploads its 57 photos through the real upload, each in its stage:
  - before work 9, inspection 15, decking repairs 5, underlayment and flashing 5, finished and cleanup 23;
  - `captureDay` becomes `capturedAt` from a fixed first visit, 2026-07-20.
  - 16 photos are linked to the sample inspection: 10 to checklist lines and 6 to its hail-damage finding.
  - The upload route takes no caption or group, so the manifest's description and group are not sent.
- **Quote.** It stays a draft held as `total_unknown`: the house leaves ice and water barrier, vents, nails and deck repair unknown (open-items "Sample 2", line 17).

### Waiting
- **Sample 1's house** (`fixtures/sample-missoula/house/*.rooftec.json` and its renders). Until it is in the repository, Add answers `waiting_for_sample_house` for measurements and photos, and the quote waits for measurements.
- The tests run the full chain with `fixtures/studio/synthetic-v1.rooftec.json` as a test-only stand-in.
- Wiring sample 1 also has to ship its files in the production image. The Dockerfile copies only `build/`, `server/index.js`, `server/cli.js` and `db/migrations`, and must not name the design's sample build.

### Checks
- Recorded in the task record.
