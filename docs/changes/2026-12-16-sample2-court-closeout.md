## 2026-12-16: Sample 2f (PR B), Sample Court homes past signing, to closed out

Brief: [sample2-court-closeout](../briefs/sample2-court-closeout.md). Task record: [sample2-court-closeout](../tasks/sample2-court-closeout.md). Tier L (agreements, money, closeout documents).

Carson, 2026-12-16 (through the coordinator): "I also want you to treat each of the houses in the sample neighborhood as a project." and "put it all into a zip folder so I can put it all into a local app."

### What the Owner gets
- **Lot 9** is signed with a deposit: the agreement (acknowledged `legal.rule_set_unknown`), handed over in person, practice-signed (paper in person), oral notice, executed; a payment schedule of about a third, a third and the rest in whole dollars (from the contract total the app returns); the deposit invoice and a settled deposit payment, with its receipt.
- **Lot 10** is in production, mid tear-off: lot 9's steps, the permit drafted then pulled, an install date, a work order, one work day, the decking change order accepted (prepared, approved, the signed copy filed, accepted; the schedule's final installment grows by it), the "during" phase photos, and the material purchase tried and held by `order_hold`.
- **Lot 12** is closed out: lot 10's steps, the permit completed with a passed final inspection, the "after" photos, the six closeout checks, physical completion, the completion certificate, the warranty record and document, paperwork, the remaining installments paid, and closed.
- **Phase photos** (sample 6, `fixtures/sample-missoula/culdesac-phases`): "before" on every lot with a site visit (3 to 6, 8 to 10, 12), "during" on 10 and 12, "after" on 12, each in its manifest stage. The bytes are bundled like the cul-de-sac's (lazy Vite glob, `.dockerignore` negation).
- **The SAMPLE line** is now on the inspection report, the pick list, the work order and `job-record.pdf` of a sample job. The same line the other papers print; a real job's papers are byte for byte as before (the line is added only when the project is a sample).
- **The marker is version 3.** A sample made by version 2 answers "Remove the old sample job first, then Add." (`GET /api/sample-job` reads `legacy` from the older titles, `OLDER_MARKER_TITLES`).

### What Add never writes
The company's legal details, the labor warranty years, any Montana value, a real brand name. The warranty product is "Sample architectural shingle", in the lot's new colour from the phase manifest.
- **No legal details:** the agreement answers 409 `required_fields`; lots 9, 10 and 12 hold there and get no closing marker. The Owner sets the details in Settings and presses Add again: the held lots pick up on the next Add. The page says so.
- **Legal details set, no labor years:** lot 12 runs through the completion certificate; the warranty record and document hold at `labor_years_not_set`; paperwork and closing hold on the app's own answers. No closing marker; the next Add after the years are set finishes it.
- **The order hold** (`order_hold`: the open cancellation window and Montana's unset mail days) is lasting: the material purchase is a held step on every signed lot, and it does not stop the marker.

### Acknowledgement allow-list (dated choices, 2026-12-16)
Each step acknowledges only the keys listed; any other warning key holds the step under that key.
- **Agreement prepare:** `legal.rule_set_unknown`.
- **Everything else** (execute, payments, the change order's approve and accept, the permit, the closeout steps): none. The physical completion has its four stage photos first, so `closeout.missing_stage_photo` never fires.

### Dated choices
- **2026-12-16: Lot 12's final inspection is "passed"** with the note "Sample: made up. No City record." and a permit number that reads SAMPLE-0112. This reverses PR A's "no City result is invented" for the closed-out lot only; lot 3's scheduled entry is unchanged.
- **2026-12-16: Migration 314** (in the sample block 310 to 319) rewrites one line of `sample_purge()` (migration 311). It counted the deleted rows with one `jsonb_build_object` call of two arguments per table, and a function takes at most 100 arguments; a closed-out home touches more than 50 tables, so Remove failed with "cannot pass more than 100 arguments to a function". The counts are now joined from one-table objects (same result). The brief planned no migration; this one cannot be avoided if Remove is to work after lot 12.
- **Pinned counts moved:** lot 3 now has 30 photos and lot 4 has 33 (the "before" phase photos are added to the front photo and the eight rig photos); Remove's deleted-file counts in `sample-job.test.ts` are 331 and 365.
- **2026-12-16: The decking change order is a fixed SAMPLE amount,** $600.00 ("Replace rotted decking, 4 sheets"), the walk's figure: a made-up line on a sample job, like the SAMPLE upgrade extras. The schedule and every payment still come from the contract total the app returns.
- **2026-12-16: All the before photos stay.** Add's time for all twelve lots was 14.8 s with the company details and years set, and 11.8 s without (one local run each, local-disk blobs). Both are under the brief's 20 s line, so "before" photos stay on every lot with a site visit. A second Add takes 2 to 6 s. The two-company test in `sample-buildings.test.ts` runs two full Adds, so its timeout is raised to 180 s.
- **Found and fixed: the bundle importer could reuse a taken audit number.** Sample 7's importer (`server/bundle-import.ts`) loads audit rows and renumbered rows with new numbers from each table's identity sequence. A number stored past that sequence (an insert that overrode it) then collided, and the load was refused with "2 rows of audit_event could not be loaded". `sample7-import.test.ts` "loads into a bare install" hit this once this PR's larger sample bundle was merged with main. The load now moves each such sequence past the table's highest number first, so numbers are skipped, never reused. `sample7-import` (15), `sample7-bundle`, `sample-court-closeout` and `t9-export-restore` (61) pass.
- **The calendar** lists the install dates of lots 10 and 12, as it already listed lot 7's and lot 2's inspection booking: it is a schedule view, not a total. Every other aggregate of the #319 list is unchanged by the closed-out sample.

### Checks
See the task record. Files: `server/sample-court-closeout.ts` (the pipeline), `server/sample-job.ts`, `server/sample-culdesac-files.ts`, `server/sample-job-routes.ts`, `server/documents.ts`, `server/inspection-report.ts`, `server/pick-list.ts`, `server/materials.ts`, `server/project-export.ts`, `server/sample-prices.ts`, `app/paper/sample-job-live.ts`, `app/pages/account/SampleJobPage.tsx`, `db/migrations/314_sample_purge_counts.sql`, `.dockerignore`, and the tests.
