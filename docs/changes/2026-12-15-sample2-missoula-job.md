## 2026-12-15: Sample 2, the sample Missoula job (migration 310)

Brief: [sample2-missoula-job](../briefs/sample2-missoula-job.md). Task record: [sample2-missoula-job](../tasks/sample2-missoula-job.md).

Carson, 2026-12-15: "I want you to create a sample house in blender using cycles. And make sample data for everything for testing instead of me using real data for a real customer. But make the address within missoula city limits. and use all information based in missoula." This lane makes the sample data. Sample 1 makes the house, and the walk lanes (sample 4 and 5) test the steps.

### What the Owner can do now
- **Add and Remove.**
  - Settings has a new link, **Sample job** (`/account/practice-job`), with **Add sample job** and **Remove sample job**.
  - On the server: `node server/cli.js sample-add --email <owner email>` and `sample-remove`.
  - The API is GET, POST and DELETE `/api/sample-job`, under the new action `sample.manage`, Owner/Admin only.
- **What Add makes.** One job at **409 Woodford St, Missoula, MT 59801**, in the company's Missoula area (Mountain time, Montana rule set). Every step runs through the app's own API as the Owner, so authorization, job scope, the services, the audit history and the invariants run as for a person. Add answers each step in words (added, held with the reason, or waiting):
  - **Job (lead):** the property and job, for the fictional customer Sam Sample (406-555-0142, sam.sample@example.com), with the first lead source on the Owner's list. Sample job numbers start at 90001.
  - **Note and task.**
  - **Inspection:** a finding with hail damage ("Sample: …").
  - **Measurements:** sample 1's house file through the Roof Layer Studio importer (preview, import, confirm), giving a *measured* measurement.
  - **Photos:**
    - Sample 1's 57 photos go through the real photo upload, each in its stage from `renders/manifest.json`: before work 9, inspection 15, decking repairs 5, underlayment and flashing 5, finished and cleanup 23.
    - 16 are linked to the inspection's checklist lines and finding.
    - `captureDay` becomes `capturedAt` counted from a fixed first visit, 2026-07-20.
  - **Quote:**
    - Prepared from the measurements. Its total is **unknown**, so it stays a draft and is held as `total_unknown`.
    - With the real constants, QTY-3 (waste), PRC-5 (overhead), PRC-6 (margin), PRC-7 and PRC-10 (hidden-condition prices) are unset, and a new company's price book is empty.
    - Vent, ice-and-water and nail counts are not read from a studio file (`packages/domain/src/studio-intake.ts:306`).
    - Unknown is not zero, so nothing is filled in. See open-items "Sample 2", line 17.
  - **Agreement:** the real route refuses with `rule_set_unknown`, exactly as for a real Missoula job, because MTR-1 to MTR-5 are unset. Every later step is listed as held: payment schedule, deposit, payment, change order, material order, work day, closeout.
  - **Schedule and permit:** a tentative schedule entry and a delivery day, and a fictional permit `SAMPLE-0001` ("City of Missoula (sample)").
  - **Storm:** a synthetic Missoula hail report through the storm importer's own write function, tagged sample, with no notices. It is kept out of real storm-day rings, walk lists and canvass selection.
  - **Held:**
    - the household member (no route adds a second contact);
    - the review request ("nothing leaves the app": the table has no draft state).
- **Labels.** Every sample record is tagged at birth and shows **SAMPLE**: on the job's frame on every tab, in the Index, on pipeline cards and in the map drawer.
- **No real data joins a sample.** A sample property never joins to a parcel, an owner on record or a City permit, whatever its point.
- **Nothing leaves the app.**
  - A database trigger refuses, with 409 `sample_no_send`:
    - a delivery that leaves draft (queued, handed, sent);
    - a signed link;
    - a review request.
  - Drafts (receipts, papers) are allowed.
  - The screens say "Sample job: nothing for a sample job leaves the app."
- **Left out of totals.** The CPA exports (cash and accrual), receivables, margin, count reports and the Index CSV leave the sample job out unless the Owner ticks **Include sample job**. The lists still show it.
- **Remove.**
  - It deletes every sample record, its history rows and its stored files, and nothing else. It writes one history row with the counts, and Add can then run again.
  - A real record linked to the sample blocks Remove, with a plain sentence naming it.
  - A second Add answers "already added" with the hint "Remove, then Add, to pick up the sample house and any new steps."

### Found and fixed on the way
- **Quoting a studio-confirmed roof answered 500 on main** (`roofWholeRoofStudio` refused by the snapshot check). Fixed in its own PR, #278 (merged), and carried identically here.

### Decisions (each: Carson, 2026-12-15: build with the recommended option; he may change it later)
- **The address.** House number 409 is absent from the City of Missoula's address points.
  - Checked 2026-12-15 20:44 UTC: `Missoula Address Points_mso` FeatureServer/0, `StreetName='WOODFORD' AND StreetNumber=409`, count 0; 401 and 411 exist. Only number, street, type and geometry were requested.
  - The point is 46.861041, -114.002366, on Woodford St's right-of-way.
    - `City_Limits_mso` point intersect: count 1.
    - `ParcelsWithAddressAndOwner_mso`: no feature (OBJECTID only).
    - Montana Cadastral MapServer/1: one right-of-way polygon with no PARCELID (PARCELID only).
  - The readers also skip parcel, owner and permit joins for any sample property. No owner field was read.
  - The cul-de-sac on the fictional Sample Court comes in a follow-up (open-items "Sample 2", lines 12 to 14).
- **People are fictional.** Phones only in 406-555-0100..0199, emails only @example.com.
- **Tagged at birth, never after.**
  - The tag is set only when the request carries `x-rooftec-sample: add` from the Owner/Admin. That sets the transaction-local `rooftec_sample.add`, which the insert triggers read.
  - A BEFORE UPDATE trigger refuses any change, so a real job can never be turned into a sample and removed.
- **Remove deletes the sample's audit rows** and writes one row with the counts. Migration 074's delete for good keeps them; these rows hold only fictional events.
- **Sample job numbers start at 90001,** so the real numbering has no gap after a Remove.
- **The sample stops where a real Missoula job stops.** No Montana value is invented and none is borrowed from South Dakota.
- **No canvass visit.** A visit needs a building from the shared building index, and the nearest footprint is a real house.
- **The page address is `/account/practice-job`.** `app/routes.ts` keeps the word "sample" for the design's sample test build (`tests/unit/port-isolation.test.ts`). The page and link read "Sample job".
- **The send buttons answer a sample job with the reason** (a toast, and the same sentence on the frame of every tab) rather than greying out. The generated boards have no disabled slot.
- **The house rides inside the server build.**
  - `server/sample-house-files.ts` bundles the `.rooftec.json`, the manifest and the renders (about 0.3 MB more).
  - `.dockerignore` lets only `fixtures/sample-missoula/house/` into the build stage. A real `docker build` of the context showed only that folder (62 files) under `fixtures/`.
  - The Dockerfile is unchanged.

### Limits
- **Remove and S3.**
  - In production the server's role has no `s3:DeleteObject` (`infra/aws/iam.tf:34-36`, "No delete"), and the photo bucket is versioned (`infra/aws/storage.tf:55-65`). So Remove deletes every record, but the photo files stay in the bucket, unreferenced, and Remove reports them as not deleted.
  - Open for Carson (open-items "Sample 2", line 18): grant delete and expire old versions, or accept the leftover files.
- **A sample job cannot be signed or executed, even in person.** The guard refuses the executed-copy delivery (open-items "Sample 2", line 15).
- **`captureDay`** is accepted up to 365, but the photo route refuses a time in the future. A manifest with days past about 148 would stop part-way (the shipped manifest uses days 0 to 2).

### Checks
- Recorded in the task record.
