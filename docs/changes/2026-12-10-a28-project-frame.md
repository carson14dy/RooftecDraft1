# 2026-12-10: A28, the project frame and the Overview

Brief: `docs/briefs/a28-project-frame.md`. Pull request 112. The re-pin has its own note: [2026-12-10-a28-repin.md](2026-12-10-a28-repin.md).

## Scope

- **Model file (migration 100, `server/project-model.ts`).** `job_model_file` holds the job, the blob key, the SHA-256 fingerprint, the size, the file name, the media type, who attached it and when, and who ended it and when. There is one live row per job. A replacement ends the earlier row and never deletes it. The table has row-level security, the audit trigger and an append-only rule, and the database refuses an insert or an ending by anyone but an active Owner or Admin. `POST /projects/:id/model-file` accepts PNG, JPEG or WebP, judged from the bytes. On the disk store it takes the bytes; on the S3 store it uses an upload link, then `POST …/model-file/confirm` reads the object's size, SHA-256 and first bytes before the row is made. `GET …/model-file` and `GET …/model-file/content` serve anyone who may open the job, and Crew only on an assigned job. The blob key is the photos' content-addressed key per company, so a file is never overwritten. The table and its bytes are in the export; the restore check picks the table up by itself. A purge of a job with a model file is refused (`server/index-delete.ts`).
- **Retire (migration 101).** Retiring a job whose agreement is `executed` is refused with 409 `agreement_executed`, in the route and by a database trigger. A cancelled or voided agreement does not block it. Closing a job is a closeout record, not a retire, so finished jobs are not trapped.
- **Stale edits.** A 409 `stale_revision` keeps its message and now carries `details: { changedBy, changedAt }`, read from the newest audit row of that record. The frame's Retire dialog shows them in the kit's stale-edit alert.
- **Job files (migrations 101 and 102, `server/job-documents.ts`).** Two new kinds: `insurance_paper` and `supplier_file`. Who opens a file follows the design's rule: a permit file opens for everyone who may open the job; the General contractor opens his own uploads; a supplier file opens for the Owner or an Admin; any other kind opens for the Owner or an Admin and the job's own seller or Project manager. Who files: the Owner or an Admin any kind; the Project manager any kind but a supplier file; Sales on a job they sold or are accountable for; the General contractor on a job assigned to him; Crew keep the 028 rule. `file_name` is stored. `GET /projects/:id/job-documents` lists only what the caller may open.
- **History and export.** `GET /projects/:id/history` returns the job's audit rows newest first: when, who, a record word, an action and a kind. It returns no stored value, so no amount reaches any role. The Owner or an Admin sees everything. The General contractor sees his own actions. The Project manager and Sales see their own actions and the customer's. Crew get 403. `POST /projects/:id/export` (Owner or Admin) returns a zip with a readable PDF, one CSV per job-scoped table with formulas escaped, the history CSV, and the bytes of the job's photos, job documents and model files.
- **Overview read.** `GET /projects/:id/overview` serves the frame and the page: the step, the trio, the rail, the clocks, the lien line, the photos, the sections, the job file, the files, the documents, the model and the role flags. The General contractor's job file has no contract amount. An unknown value stays unknown and never reads as 0.
- **Page.** `/projects/:id` in the office layout draws the frame and `Survey2-Project`'s Summary, Photos and History tabs on that data (`app/pages/project/overview/`, `app/routes/project-overview.tsx`). `app/routes/project.tsx` is deleted. `ProjectTabs.tsx` stays until A34. `REPLACED` gains `Survey2-Project`.

## Decisions and readings (2026-12-10)

- **Question 51 (Carson, 2026-11-17, recommended):** the Owner or an Admin attaches a model file to a job from the first-use state of the house card and of the 3D model card. The house card's control is built. The 3D model card (sheet P-34) is not built yet; it is an open-items line owned by A28. No other role sees that control, and the server and the database refuse it for every other role. The file is stored like a photo, with its fingerprint, and is never committed. Until a model is attached, the live app shows the first-use state. Built here, with its role test (`tests/integration/a28-model-file.test.ts`).
- **The model file's size cap is PHO-3** (largest single photo, `docs/spec/constants.md`), because the file is stored like a photo. The first build used a local 25 MB constant; the done gate replaced it.
- **Same file twice:** attaching the live model file again changes nothing; filing the same job document bytes twice makes a second row that points at the same blob, and the first row is unchanged.
- **Claim details (rows W1 and W33) are A34's.** Those rows name A34 first, so the claim card is hidden on the live page until A34.
- **Frame tabs follow the pinned design** (coordinator, done gate, 2026-12-10): every role sees all eight tabs, as `_shell.logic.ts:1395` (`hide = []`) and the `role-overview-gc` golden draw them, and a page a role cannot open refuses when the person lands. Review round 1 had hidden Payments for every role but the Owner or an Admin. That change was reverted at the done gate, because A29 to A35 inherit this frame and the design is the contract. Whether to hide such a tab is a question for Carson (`docs/plan/open-items.md`, A28 section).
- **"The customer's" actions in history** are defined by table: acceptance evidence, an agreement's signers and signatures, and the returned signed files of agreements and change orders. A null actor is a system action and shows only to the Owner or an Admin. Tool notes, tasks, lists, notices and the step log are not the job's record and stay out of history and export. History holds the newest 1,000 rows and says when it is cut.
- **Sample house** (re-pin): the drawn house's address, street label, photo count and section squares in labels and links are holes. The roof-plan drawing and the visible "14.60 sq" and "8.20 sq" texts stay in a branch the live page never draws.
- **Photos tab upload is not drawn.** A browser file has no capture time, the photo flow has two store paths, and the Project manager and Sales hold no `photo.upload`, so the control is replaced by a plain line. The plan's test is "full on a job assigned to him, read only on any other". Read only is met. Full is not met, because the add control is drawn for nobody; an open-items line owned by A28 tracks it.
- **After a cancelled agreement** the page says "Agreement cancelled" for the clock line, the lien and the contract, and Collected reads that agreement's ledger.
- **Retire "Other"** takes no typed words, because the route stores none.

- **House-card photo tiles are hidden for the Project manager and Sales** (review round 1), and their Photos-tab tiles are flat. A photo's original needs `photo.read`, which those roles do not hold by default, so a tile they cannot open is not offered as a link.

## Old hub tests removed with `project.tsx`

The old hub's end-to-end tests asserted a page that no longer exists, so they were deleted with it (P1, `176f44d`):
- **`tests/e2e/design-cream-7.spec.ts`**, four tests:
  - "the hub and the tab bar hold at 1440 and 390 px" (layout, contrast, focus outline, current nav item);
  - "each stage shows its own stored state; unknown stays unknown; no figure; trio and Planned tiles";
  - "the loading state holds the request, then the hub appears";
  - "the Estimator sees the hub with no amount, no Overview or Payments tab, and no permission panel".
- **`tests/e2e/design-cream-review-R3.spec.ts`**, two tests:
  - F23, "the hub's panels carry the page's one h1";
  - F27, "a tracker connector is lit into a step that is done or in progress".

What they guarded now sits in `tests/e2e/a28-project.spec.ts`: the frame and Overview at both sizes, no design sample, and History. It also sits in `tests/unit/a28-overview-bag.test.ts`: unknown never 0, no amount for the General contractor, and the trio words per role.

## Open items list

- Removed three lines from `docs/plan/open-items.md`, as the fixing task does ("Screen done", 4.1). They were K4, the stale-edit alert names the person and the time, and K4 focus after Reload latest, both shown in the frame's Retire dialog. The third was K6, focus on the first reason when Confirm has none, fixed in the frame's own dialog; the `app/kit` hooks are unchanged.

## Older job-document kinds (done gate, 2026-12-10)

- The four W34 kinds (`permit`, `insurance_paper`, `other`, `supplier_file`) open exactly as `docs/spec/permissions.md:53` says. Every older operational kind (receipt, delivery and return photos, shift codes, inspection documents, warranty registrations, field forms) keeps the rule it had before A28. A receipt may carry supplier cost, so the wider rule is not applied to it.

## Open items

- **Old hub features not carried:** the old page's 8-stage tracker, its stat tiles, its workspace and Planned tiles, and the "Back to Maps" panel for Sales. The 12-step track and the frame replace them.
- **Popups not built:** P-17 (Log a call), P-26, P-32 (the photo viewer), P-34 (the 3D model sheet) and P-70 (the lien explanation). The 3D button opens the model file in a new tab, and the CLK-9 chip leads to Settings.
- **No stored value yet** for a job's funding, product line or sales language (A29 onward).
- **Job documents on the S3 store** have no server-side write (`server/blob/s3.ts`). This is pre-existing; the model file uses the photo upload link instead.
- **Nightly backups** copy photo rows only (`ops/backup/backup.sh`), so job documents and model files are not in them. This is pre-existing for job documents.
- **The design's draft-reply editor** still types "Carson changed this at 10:09 am" (`Survey2-Project.dc.html`, A44a's panel). The live alert names the person and time the server gives.

## Checks

Local checks were run on several heads. The final results, with what was not run, are in `docs/tasks/A28.md`. The pixel gate, the canvas checks, Integration and End-to-end run in CI on the head that merges.
