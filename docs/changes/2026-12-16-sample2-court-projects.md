## 2026-12-16: Sample 2e (PR A), every Sample Court home is a sample project

Brief: [sample2-court-projects](../briefs/sample2-court-projects.md). Task record: [sample2-court-projects](../tasks/sample2-court-projects.md). Tier L (documents and money read paths).

Carson, 2026-12-16 (through the coordinator): "I also want you to treat each of the houses in the sample neighborhood as a project. So they will all be different projects and you generate all the information you need".

### What the Owner gets
- **Add sample job** now makes twelve sample projects on Sample Court, not eight, all through the app's own API as the Owner:
  - **Lot 1:** a new lead. **Lot 2:** its inspection booked (a tentative calendar visit that notifies no one). **Lot 3:** inspected with storm damage: the checklist (six lines), the hail finding, two photos linked to it, a sample permit entry with one scheduled inspection, so the app's inspection report PDF renders, and a roof inspection summary as a job file.
  - **Lot 4:** measured from its own `house.rooftec.json` through the studio importer, with its photos. **Lot 5:** quoted with two options, both approved: option 1 at the SAMPLE direct rate, option 2 with upgrades as priced extras. **Lot 6:** the 1963 roof, asphalt shingles in a terracotta colour, inspected with the hail finding, measured and quoted: one insurance-basis quote at the SAMPLE direct rate, approved.
  - **Lots 7 to 12** keep sample 2's behaviour (lot 7 is the walkable main job; 8, 9, 10 and 12 are quoted and approved, 9, 10 and 12 held at the agreement; 11 is a come-back lead with its canvass knock held), plus the customer data. Lot 11 and lots 1 to 3 gain a project (the brief's "customer present for all twelve" needs one each, and the export is per project).
- **Customer and household, wants and needs, for all twelve** (a lead source from the Owner's list on lots 1 to 6, a fictional primary contact `<First> Sample`, 406-555-01xx, @example.com): consent for the household's preferred channel through the real consent route, and three kinds of job file made through the real job-file route: "Sample customer and household" and "Sample wants and needs" (kind Other) on every lot, and "Sample insurance claim" (kind Insurance) on the two insurance lots, 3 and 6 (insurer "Sample Mutual Insurance", claim "SAMPLE-CLM-003" and "SAMPLE-CLM-006").
- **The SAMPLE price book** (`ensureSamplePriceBook`) is made once, after the refusals and before any quote: 18 rows on a fresh company, "present" on a second Add.
- **Versioned closing note.** A lot is complete when its note "Sample: what this job is (Sample Court, version 2)" is there. A sample job closed by the first Sample Court Add (the unversioned note "Sample: what this job is") answers 409 "Remove the old sample job first, then Add." and nothing is written. A lot with no closing note at all is a half-finished Add, never legacy: a second Add resumes it.
- **Timing.** One Add of all twelve took 7.2 to 7.9 seconds locally (fresh database, local-disk blobs), so Add stays one request, as the Caddyfile and the page already assume. The page and CLI do not split it.

### Recon (docs/briefs/sample2-court-projects.md item 1): every real field used, or "no field"
| Item | What the app has (path:line) | Used |
|---|---|---|
| Household members | `project_contact` has `role` (owner, signer, payer, other) and `is_primary`, but the only insert is the lead's one primary owner (`server/projects.ts:488`); `POST /projects/:id/contact` edits that contact only (`server/projects.ts:823`); `server/customers.ts` and `server/inquiries.ts` only read and file | no field (in note): the household is in the "customer and household" job file |
| Contact preference | per-channel consent on each phone or email: `POST /contact-points/:id/consent` (`server/projects.ts:791`; call, text, email), `mayText` on the project read (`server/projects.ts:565`) | consent for the preferred channel is recorded (lots 1 to 6 and 8 to 12; lot 7 stays unrecorded, as its screens are walked); "best time" and the like: no field (in note) |
| Insurance | `docs/spec/data-model.md:124`, migration 115 only adds the agreement's yes/no `insurance_answer`; the quote's price basis `insurance` (`server/quotes.ts:245`); insurer papers are job files of kind `insurance_paper` (`server/job-documents.ts:26`). No claim, adjuster or deductible table | basis `insurance` on lot 6's quote; the claim (insurer, claim number, date of loss, adjuster, deductible) is the "Sample insurance claim" Insurance job file; no field (in note) |
| Job scope | `server/job-scope.ts` is who sold and which General contractor holds a job (`:251`, `:269`), not a work description | not used (no field) |
| Work orders | `POST /projects/:id/work-orders` needs an executed agreement (`server/work-orders.ts:176`, 409 `not_executed` at `:204`) | not reachable before signing; PR B |
| Quote options | `estimate_option` has a name only (`server/quotes.ts:744`); a version takes `extras` (description and dollars), `workNotIncluded` and a pricing basis (`server/quotes.ts:241-253`) | lot 5's second option: its name, upgrades as extras, work not included |
| Shingle line and colour | no field on an option, a version or a section (the recipe's product line is a constant, `packages/domain/src/recipe.ts`) | no field (in note): "wants and needs" file |
| Upgrades | extras on a version (above); ridge vent, gutters, ice and water are recipe lines priced from the book, not choices | lot 5 option 2 extras ("SAMPLE upgrade: ..."); the rest in the wants file |
| Gutters, ridge vent, budget, timeline, deadlines, concerns (HOA, pets, landscaping, driveway, noise, kids, work from home), access, parking | the inspection checklist has a gutters line and an access line (`packages/domain/src/inspection.ts:9`), and findings (`:22`); nothing for a customer's wishes | checklist answers on lots 3 to 6; every other item: no field (in note) |
| Inspection report | `GET /projects/:id/inspection-report.pdf` prints the permit's inspection entries (`server/documents.ts:232-237`, 404 with no permit); the roof inspection (`server/inspection.ts:415`) has no PDF | lot 3 gets a sample permit entry (result only "scheduled": no City result is invented), and its own roof inspection summary as a job file |
| Tile roof | `ROOF_SYSTEMS` has no tile (`packages/domain/src/measurement.ts:24`); only asphalt shingles are in scope (`packages/domain/src/draft.ts:305-311`) | not needed: lot 6's roof is asphalt shingles in a terracotta colour (its manifest and `house.rooftec.json` say asphalt, `roofColour` "terracotta"), so its section is entered as `asphalt_shingle` and it prices; the colour "Terracotta" is on its wants-and-needs sheet like every lot's colour |

### Export check (the project export, `POST /projects/:id/export`, `server/project-export.ts:82`)
- **What it carries:** `job-record.pdf`, one `csv/<table>.csv` for every table with a `project_id` (72 files on lot 3: project, inspection_answer, inspection_finding, inspection_photo, job_document, permit, photo, studio_import, estimate_option, estimate_version and the grandchildren, and the rest), `history.csv`, `photos/<stage>/<id>.jpg`, `job-documents/<id>.pdf`, `model-files/`, `manifest.json`, `README.txt`. Lot 3's zip is 89 files: 9 photos, 4 job documents.
- **What it leaves out** (`server/project-history.ts:100`, the manifest): `tool_note`, `tool_task`, `tool_list`, `notification`, `project_step_entered`, and the `contact` and `contact_point` tables (a contact is not a grandchild table, so `project_contact.csv` holds ids only).
- **Consequence:** a note (`/api/tools/notes`) cannot carry the customer or wants-and-needs data, and the export holds no phone number. Both sheets are job files (kind Other) and repeat the primary contact's name, phone and email; the zip holds the PDFs and `csv/job_document.csv` holds their names. The closing marker stays a tool note, as before (it is not data). Tested for all twelve lots in `tests/integration/sample-court-projects.test.ts`.

### What the app itself reads (overview step, not the layout's constants)
Lots 1 to 4 read at the step "Leads", lots 5 and 6 at "Quote" (lot 6's held draft quote is a quote in progress); none has an agreement. The sample permit on lot 3 and the inspection summary (kind `inspection_document`, which only the Index's document list reads, as "Inspection report") move no step.

### Per lot (from the timed Add)
1 new_lead; 2 inspection_booked; 3 inspected (permit, report, summary, claim); 4 measured; 5 quoted (two options approved); 6 quoted (insurance basis, approved); 7 main_job; 8 quoted; 9 signed, 10 in_production and 12 completed all held at `agreement` (`required_fields`: the company's own legal details, which Add never writes) and the stage `agreement_not_executed`; 11 come_back (knock held `no_peddler_licence_on_file`).

### Decisions (each: Carson, 2026-12-16: build with the recommended option; he may change it later)
- **Carriers.** The household, preferences, wants and needs, and the insurance claim are job files (kind Other and Insurance), because they are the only carrier that is both in the export and keyed (replayable) with no stage or gate effect. The outcomes route has no key and a 1,000-character cap; tool notes are not exported.
- **Photos only after a visit.** Lots 1, 2 and 11 have no photos or measurements (no site visit has happened); lots 3 to 6, 8 to 10 and 12 get the front photo and eight rig photos.
- **Insurance lots are 3 and 6** (hail damage on both); lot 6's quote uses the insurance price basis. Every other lot is retail.
- **Upgrade prices.** Lot 5 option 2's extras ("SAMPLE upgrade: ..." at $800 and $250 a line) are made-up whole-dollar amounts, in the spirit of the SAMPLE prices: labelled SAMPLE, never a real rate.
- **Lot 6 is quoted, as asphalt shingles.** An earlier build entered its section as "other" (tile) and held the quote at `acknowledge_required`. The manifest and `lot-06/house.rooftec.json` describe asphalt shingles in a terracotta colour, so the section is `asphalt_shingle`, the colour "Terracotta" is on the wants-and-needs sheet and the hail finding reads "terracotta shingles", and the quote is approved at the SAMPLE prices on the insurance basis.
- **Consent.** The consent route is used for the one preferred channel of each home; other channels stay unknown. Lot 7's consent stays unrecorded as it was.
- **Lot 11** becomes a lead (a project) while keeping its canvass knock; lots 2 to 4 lose their canvass statuses (lot 2 "no answer", lot 3 "not interested" and lot 4 "interested" would contradict a booked or finished inspection).
- **No legal or Montana values** are written; the agreement holds on the company's missing legal details, as for a real job.

### Unfielded items for Carson (no app field; the data is in the job files)
Household members as people on the job; contact time and manner beyond per-channel consent; shingle line and colour; gutters and ridge vent as customer choices; upgrades as choices; budget range; timeline and deadlines; insurance claim, adjuster and deductible (a claim record); concerns (HOA, pets, landscaping, driveway, noise, kids, working from home); access and parking; a roof-inspection report PDF (the app's report is the permit's).

### Found and fixed while building
- The structure, section and inspection-finding routes read the idempotency key as `key` (`server/properties.ts:59`), not `idempotencyKey`, so Add's keys on them were ignored and a resumed lot would have made a second structure, section and finding. Add now sends `key`; the resume test for lots 3, 5 and 6 pins it.
- A quote prepared again on a resume was read with the latest head and was a different request (409 `key_reused`); a first version is now always prepared on no head, so the replay finds it by its key.

### Things the next lane should know
- **Export audit rows survive Remove.** `POST /projects/:id/export` writes an audit row (`export`) that is not a sample record, so Remove leaves it; "Remove leaves every table as before" holds for tables, and the trail keeps those rows plus the one `sample_job` row.
- **Resume wording.** On a resumed lot, steps that replay by fixed keys or ids (photos, measurements) still read "added"; the tables do not change (tested).
- **Lists are not filtered for sample jobs:** `/api/quality/draft-vs-measured`, like the pipeline and the Index list, shows sample jobs (flagged where the payload has the flag); the money and count readers (CPA, accrual, receivables, margin, unpaid by age, counts) leave them out.

### Checks
See the task record.
