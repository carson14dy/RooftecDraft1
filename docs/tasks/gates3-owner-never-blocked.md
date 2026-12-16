# Task record: gates 3, nothing the Owner does is blocked (everything but legal, documents and money)

- **Task:** gates 3 lane of the coordinator, started 2026-12-16. Brief: [docs/briefs/gates3-owner-never-blocked.md](../briefs/gates3-owner-never-blocked.md). Tier L.
- **Approval:** Carson, 2026-12-16: "For legal things I want an acknowledge button but nevers stops you. Only warns with acknowledge"; "I want that for the entire rooftec app as well. Nothing for the owner should be blocked". Carson, 2026-12-16 (relayed by the coordinator): "Keep the exceptions" (sign-in security stays; signed or accepted versions are never overwritten, an edit makes a new version in one step; a truly impossible action warns with what to add).
- **Goal and files:** each stop below becomes a warning with Acknowledge, recorded in history, using legal 1's shared block. Files: the server routes, their database-trigger twins (new migrations in 360-369), and the screens listed below.
- **Effort, wall clock, provider wait, user wait, cost:** not measured yet.

## Status

Inventory done (this file, pull request 302). Legal 1's shared block is on main (pull request 306). Converted by area, each with its own change note:

- **A1, pull request 308 (merged):**
  - Covers leads and the Lead page, new leads, pipeline moves, customer merge, inquiries, bookings, and arrived and cancelled visits.
  - Migrations: 360 (`warning_acknowledged()`, the database half of the block) and 361 (cleared contact points).
  - Rows converted: `server/projects.ts` :72, :94, :222, :228, :234, :508, :526, :642, :736; `server/pipeline.ts` :196 (retired, needs_retire, closeout_step, resets_stage); `server/customers.ts` :336, :337, :338, :352; `server/inquiries.ts` :60, :85; `server/tools/calendar.ts` :694.
  - Kept by exception 3: `server/projects.ts` :294, :750; `server/tools/calendar.ts` :705; `server/pipeline.ts` :205.
  - Note: [2026-12-16-gates3-leads.md](../changes/2026-12-16-gates3-leads.md).
- **A2, pull request 313 (merged):**
  - Covers lead sources (`server/lead-sources.ts:125`) and areas (`server/areas.ts` :200, :244, :253, :276, :283).
  - Canvass: `server/canvass/routes.ts` :341 and :437, `app/pages/canvass/phone/values.ts:301`, and the desktop door drawer.
  - Watched addresses: `server/map/watched.ts:188` now answers success.
  - View as (`server/view-as.ts:50`): the refusal stays, and it offers "Leave the preview and do this".
  - Migrations 362, 363 and 364.
  - Kept by exception 3: deleting the only area.
  - Note: [2026-12-16-gates3-settings.md](../changes/2026-12-16-gates3-settings.md).
- **C, pull request 311 (merged):**
  - Covers measuring (`server/studio-intake.ts` :348, :427, :440; `server/measurements.ts` :651, :774), the studio import, and hidden conditions (`server/inspection.ts:512`, 076:247).
  - Materials and orders: `server/materials.ts` :800, :851, :952, :967, :1005, :1131, :1276; 030:440, :494, :497, :500; 121/122.
  - Migrations 365, 366 and 367.
  - Kept for legal 1: the delivery date window (`server/materials.ts:684`, the lien ledger).
  - Also removes a stray `node_modules` symlink committed to main in #314.
  - Note: [2026-12-16-gates3-measure.md](../changes/2026-12-16-gates3-measure.md).
- **D, pull request 315 (merged):**
  - Covers work days (`server/work-day-proposals.ts:101`, crew inactive), production (`server/production.ts` :281, :394, :467), readiness sign-off (`server/readiness.ts` :317, :320, for this lane's lines) and closeout (`server/closeout.ts` :224, :237, :458).
  - Migrations 368 and 369.
  - Kept for legal 1 (they feed the lien clock): a work day before execution (`server/work-day-proposals.ts` :97, :211), and a completion day in the future or before the work began (032:302, :308, :318).
  - Kept: a confirmed date with no note (`server/production.ts:254`; the note is the evidence that readiness reads).
  - Kept by exception 3: a certificate before physical completion (`server/closeout-documents.ts:276`), a warranty before its facts (`:297`), a review result with no request (`server/review-request.ts:109`), and a work order before execution.
  - Note: [2026-12-16-gates3-production.md](../changes/2026-12-16-gates3-production.md).
- **E, pull request 317 (merged):**
  - Deleting a job that is not retired (`server/index-delete.ts:199`) warns, then retires and deletes it.
  - Delete for good with linked records (`:169`, `:174`) stays a refusal that says what stays (choice made for Carson).
- **Left, listed in [open-items](../plan/open-items.md) ("Gates 3"):**
  - the Maps permit tag (`app/pages/maps/MapsPage.tsx:131`, not built; it needs a store and a migration number);
  - changing your phone on the profile (`app/pages/settings/ProfileBlock.tsx:98`, not built; the sign-in email stays fixed, sign-in security);
  - a pitch correction's reason, which the Measure tab still asks for on the screen (the server never requires it). Pull request 321 makes it warn instead.
- **Still stopping the Owner, not converted (checked 2026-12-16 against the legal 1 and gates 2 records on main, which do not list them):**
  - **Lien-clock inputs**, kept as refusals because a warning would feed the lien clock:
    - a work day before the agreement is executed (`server/work-day-proposals.ts` :97, :211; `server/lien.ts:175`; `work_day_guard`, 028:233 as in 368);
    - a completion day in the future or before the work began (032:302, :308, :318);
    - a material delivery dated outside agreement-signed to today (`server/materials.ts:684`, 028:298).

    Legal 1 owns lien semantics but does not list them. They need an owner.
  - **Closeout documents** (`server/closeout-documents.ts` :74, :160, :163, :167, :169, :208, :225, :252, :257, :263, :276, :297, :300, :303, :323). Gates 2's record hands them to gates 3, to print "unknown" for a missing fact. This lane kept :276 and :297 as refusals and did not convert the rest. They need a pull request that prints "unknown" in the certificate and warranty builders and their PDF, plus the `closeout_document_guard` change.
  - **The Owner's company totals** (`server/visibility.ts:58`, `revenue_totals_off`): reports and the CPA export refuse until the Owner turns his own switch on in Settings. Found by the closing sweep; pull request 321 has the Owner always see them.
  - **A pitch correction's reason** is still asked for on the Measure tab (the server never requires it). Pull request 321 makes it warn instead.
  - **The Lead page's Text and Do not contact sheets** (`app/pages/project/lead/Lead.tsx:92`) are not built. They are a customer send (gates 2) and an opt-out record (legal 1), and are not in either record.
- **Kept with an unchanged message (exception 3, impossible):** `server/city-data.ts` :325, :331; `server/city-routes.ts` :55, :364; `server/storm/area-import.ts:129`; `db/migrations/220_public_sources.sql:41`; `server/review-request.ts:69`. :325 and :364 name the missing setting. :331 ("No area of this company names the region") and `area-import.ts:129` ("no data region yet") do not say where to add it: a wording follow-up.
- **Inventory caveat:** the closing sweep read the dashboard, reports, tools, team, property, account and other settings panes by grep, not line by line.
- **Database layer:** each trigger twin reads the subject and key only, not the fingerprint. A write that skipped the route would pass on an older Acknowledge of the same rule for the same record. Every route asks first, per fingerprint.

## How the inventory was made

Four read-only sweeps by area (map, data and settings; measuring, photos and materials; schedule, production and closeout; deletes, lists and the UI). Then a mechanical check: every `HttpError(403|409|412|422|423, ...)` and `refuse(...)` in `server/` and `packages/` (480 sites), and every `raise exception ... errcode = 'RT409'` in `db/migrations/` (326 sites), compared against the sweeps. Rows that other lanes own (legal 1: legal; gates 2: documents and money) and rows kept by the exceptions are not listed below.

Kept as they are, by the brief: sign-in security, tenancy and row-level security, 401, 404, a 403 that reaches only a role other than the Owner, concurrency checks (stale revision, idempotency key reused, "moved", a newer head), immutability of accepted or signed versions, unreadable input (a 400 for a bad value, a hash or size mismatch, a size limit), and the audit trail. Of the 326 database raises, 130 are in functions that a later migration redefines; the stops above cite the latest definition. A third sweep classed the live raises and the screens: every disabled button in the screens takes its reason from the page's state file (`app/pages/*/bag.ts`), so each area's pull request traces its own page's reasons as it converts the server stop. No import fails silently: the Roof Layer Studio import, the City export, the storm import, photo and file uploads and the price book import each answer with a named message that the screen shows. Unclassified sites found by the mechanical check and how they are classed: `server/work-orders.ts:348` (`work_order_superseded`, concurrency, kept); `server/api.ts:301` (lien days, legal 1); `server/sample-job.ts:202` (`sample_needs_missoula`, says what to add, kept); `server/sample-job.ts:208` and `:229` (`sample_property_exists`, kept: the sample job is never made on a real property); `server/project-model.ts:158` (`not_uploaded`, impossible action, says what to do, kept).

A resend with Acknowledge is not a reused idempotency key: each request hash is built from named fields, and a refused request rolls back before its key is stored.

## The stops (115 rows)

The Status section above is the final word on each row. Where it says a row was kept, reverted or handed to another lane, that overrides the "warn" in this table.

Treatment: **warn** = a warning with Acknowledge, then the action proceeds and the acknowledgement is recorded; **say what to add** = exception 3, an impossible action, whose warning names what to add (no proceed path); **store design first** = the warning needs a decision on what a derived quantity stores before it converts. The two rows first marked "check" (they might have been concurrency checks) were read on 2026-12-16; how each is treated is noted on its row.

| Where | Today | What it stops | Treatment |
|---|---|---|---|
| `app/pages/canvass/phone/values.ts:301` | UI "Not visited cannot be chosen once a door is recorded." | client-side refusal of "Not visited" after a door result | warn |
| `app/pages/index/IndexPage.tsx:228` | blocked: "{id} cannot be deleted for good. {message}" | same as above, the message | warn; keep signed papers, payments and photos (Carson question) |
| `app/pages/index/values.ts:453` | df.blocked -> pgDf.blocked, free:false, why: "{refusal}" | Delete-for-good dialog disabled when purge_refused | warn; keep signed papers, payments and photos (Carson question) |
| `app/pages/maps/MapsPage.tsx:131` | "Changing a permit tag is not available yet. Nothing was saved." | permit tag change | build the change (the Owner's own tag on a permit, kept apart from the City's copy); last in this lane's order |
| `app/pages/pricebook/Pricebook.tsx:141` | toast "Nothing changes while you view as someone else." | pricebook controls while viewing as | leave the preview in one step, then do it |
| `app/pages/pricebook/bag.ts:325` | comment: viewing-as and server `may` reasons | pricebook controls disabled reason | leave the preview in one step, then do it |
| `app/pages/project/closeout/bag.ts:228` | UI off: paperwork tile "Generate the completion certificate and the warranty first." | paperwork button disabled until both docs and physical | warn |
| `app/pages/project/closeout/bag.ts:340` | UI cbWhy "Record physical completion first. A callback starts once the work is done." | callback button disabled | warn |
| `app/pages/project/lead/Lead.tsx:92` | "This sheet is not built yet. Nothing was changed." | Lead sheet placeholder | the two actions behind it are Text the customer (a customer send: gates 2, with consent: legal 1) and Do not contact (an opt-out record: legal 1); handed to those lanes, listed here so it is not lost |
| `app/pages/project/production/hc-save.ts:61` | UI "Add at least one photo of it first. The crew phone takes the photos of the job." | hidden-condition save blocked with no photo | warn |
| `app/pages/project/production/permit-save.ts:123` | UI "A site review is not recorded for a cancelled install entry. Schedule the install again first." | UI-side refusal, mirrors production.ts:467 | warn |
| `app/pages/settings/ProfileBlock.tsx:98` | UI "Phone and sign-in email cannot be changed here yet." | placeholder, no edit path | phone: warn; sign-in email kept |
| `app/routes/project-studio-import.tsx:528` | button disabled={busy |  | warn |
| `db/migrations 020_work_day.sql:41` | RT409 not_executed "work days are logged on an executed agreement" | DB backstop of work-day proposal:97 | warn |
| `db/migrations/020_work_day.sql:44` | check_violation "a work day is between the executed day and today ... (CLK-1)" | logging a work day outside executed-to-today window | warn |
| `db/migrations/029_production.sql:268` | RT409 schedule_moved site review on cancelled entry | backstop of production:467 | warn on a cancelled install entry; a superseded entry stays a concurrency check (kept) |
| `db/migrations/029_production.sql:343` | RT409 not_executed "a work order is written on an executed agreement" | writing a work order before execution | warn |
| `db/migrations/029_production.sql:83` | check_violation reschedule_reason | DB backstop of production:281 | warn |
| `db/migrations/029_production.sql:97` | RT409 crew_inactive | scheduling an inactive crew member | warn |
| `db/migrations/030_materials_costs.sql:440` | raise reorder_exceeds_unfulfilled | DB twin of materials.ts:1131 | warn |
| `db/migrations/030_materials_costs.sql:494` | raise over_fulfilled "delivered, wrong, shorted and cancelled units pass what was ordered" | blocks recording more units than ordered | warn; store design first |
| `db/migrations/030_materials_costs.sql:497` | raise substitution_exceeds_wrong | blocks more substitutions than wrong units | warn; store design first |
| `db/migrations/030_materials_costs.sql:500` | raise return_exceeds_delivered | blocks returning more than delivered/accepted | warn; store design first |
| `db/migrations/031_readiness.sql:314,325,346` | RT409 not_ready:<line>:<code> | DB backstop of readiness:317 (same non-GATES2 lines) | warn |
| `db/migrations/031_readiness.sql:349` | RT409 readiness_moved: work order or install entry missing | DB backstop of readiness:320 | warn (a missing record, not concurrency; read 2026-12-16) |
| `db/migrations/032_closeout_callback.sql:343` | RT409 punch_open | DB backstop of closeout.ts punch_open | warn |
| `db/migrations/032_closeout_callback.sql:368` | RT409 physical_missing | DB backstop of closeout physical_missing | warn |
| `db/migrations/032_closeout_callback.sql:459` | RT409 physical_missing: the certificate waits for physical completion | DB backstop of closeout-documents:276 | warn |
| `db/migrations/032_closeout_callback.sql:589` | RT409 callback_needs_completion | DB backstop of closeout.ts:458 | warn |
| `db/migrations/076_inspection.sql:247` | raise hidden_photo_missing "a hidden condition is reported with at least one photo" | DB twin of inspection.ts:512 | warn |
| `db/migrations/121_material_order_setting.sql:68` | raise fulfilment_decided "made as pick-up or delivery and keeps it" | blocks changing a decided fulfilment | warn |
| `db/migrations/121_material_order_setting.sql:73` | raise fulfilment_locked "material was already delivered on this order" | blocks changing fulfilment after delivery | warn |
| `db/migrations/122_material_order_setting_locks.sql:43` | raise fulfilment_decided (duplicate of 121:68) | same | warn |
| `db/migrations/122_material_order_setting_locks.sql:46` | raise order_complete "everything on this order is delivered, so its supplier and pick-up or delivery stay" | blocks changing supplier/fulfilment on a complete order | warn |
| `db/migrations/220_public_sources.sql:41` | raise "no public data source is named for this run's region and layer" | a refresh with no named source | say what to add (exception 3) |
| `server/areas.ts:200` | helper inUse() 409 area_in_use "{n} records still carry this area, so it is kept." | DELETE of an area still used | warn |
| `server/areas.ts:200 (inUse), 253/283` | 409 area_in_use on delete | deleting an area still carrying records | warn |
| `server/areas.ts:244` | 409 area_in_use "N project(s) use this area, so its time zone and state stay as they are. Add a new area inste | changing an area's time zone/state while projects use it | warn |
| `server/areas.ts:276` | 409 area_in_use "This is the default area. Make another area the default first." | deleting the default area | warn |
| `server/areas.ts:276, 283` | 409 area_in_use "This is the default area. Make another area the default first." | retiring/deleting the default area | warn |
| `server/areas.ts:283` | 409 area_in_use (race) same text | same as :276 | warn |
| `server/canvass/routes.ts:341` | 400 dnk_reason_required "dnkReason is needed for Do not knock..." | marking Do not knock without a reason | warn |
| `server/canvass/routes.ts:437` | 409 territory_retired "A retired territory stays as it was." | editing a retired territory | warn |
| `server/city-data.ts:325` | 409 not_configured "The City's ${layer} layer address is not set" | starting a City refresh with no layer URL | say what to add (exception 3) |
| `server/city-data.ts:331` | 409 not_configured "No area of this company names the region" | refresh of a region no area names | say what to add (exception 3) |
| `server/city-routes.ts:364` | 409 not_configured "The ${runRegion} ${run.layer} source is not set." | resuming a refresh with no source | say what to add (exception 3) |
| `server/city-routes.ts:55` | 409 no_region_box "This data region has no recorded box, so its permits cannot be placed." | placing permits for a region without a box | say what to add (exception 3) |
| `server/closeout-documents.ts:276` | 409 physical_missing "Record physical completion first." | writing a closeout document before physical completion | warn |
| `server/closeout-documents.ts:297` | 409 required_fields "Record the warranty facts first." | warranty document before warranty facts | warn |
| `server/closeout.ts:224` | 409 missing_stage_photo | closeout with a stage that has no synced photo | warn |
| `server/closeout.ts:237 refusal() physical_missing` | 409 "Physical completion is not recorded." | closing or paperwork before physical completion | warn |
| `server/closeout.ts:237 refusal() punch_open` | 409 "An open punch item remains." | closeout with open punch items | warn |
| `server/closeout.ts:458` | 409 callback_needs_completion | opening a callback before the original is physically complete | warn |
| `server/customers.ts:336` | 409 already_merged "...undo that first." | merging an already merged customer | warn |
| `server/customers.ts:337` | 409 target_merged | merge into a merged customer | warn |
| `server/customers.ts:338` | 409 has_merged "Other customers are merged into this one; undo those first. A merge is never a chain." | merging a customer that absorbed others | warn |
| `server/customers.ts:352` | 409 open_job_conflict "Merging them would leave two open jobs of one kind on that property." | merge that would create two open jobs of one kind | warn |
| `server/index-delete.ts:169` | 409 purge_refused "This job stays on file: it has {reasons}." | delete for good when quotes, agreements, payments, photos, etc. exist | warn; keep signed papers, payments and photos (Carson question) |
| `server/index-delete.ts:174` | 409 purge_refused fallback (23503, OTHER) | same as :169 for a key not in PURGE_REASONS | warn; keep signed papers, payments and photos (Carson question) |
| `server/index-delete.ts:199` | 409 not_retired "Only a retired job can be deleted. Retire it first." | deleting a live job | warn |
| `server/inquiries.ts:60` | 409 dismissed "This inquiry was dismissed." | filing a dismissed inquiry as a project | warn |
| `server/inquiries.ts:85` | 409 closed "This inquiry is already filed or dismissed." | acting on a closed inquiry | warn |
| `server/inspection.ts:512` | 400 invalid "photoIds is 1 to 20 photos of this job: a hidden condition is reported with a photo." | blocks a hidden condition without a photo | warn |
| `server/lead-sources.ts:125` | 409 not_retirable "Other stays in the list..." | retiring the "Other" lead source | warn |
| `server/map/watched.ts:188` | 409 not_watching "This address is not being watched." | stopping a watch that is not on | warn |
| `server/materials.ts:1005` | 400 invalid "Choose a supplier or pick-up or delivery." | blocks saving an order with no supplier and no fulfilment | warn |
| `server/materials.ts:1131` | 409 reorder_exceeds_unfulfilled "A reorder covers only units the supplier shorted or cancelled..." | blocks reordering more than shorted/cancelled units | warn |
| `server/materials.ts:1276` | 400 invalid "Store 3192 is not used for orders (A3)." | blocks store 3192 as a store ref | warn |
| `server/materials.ts:684` | 400 invalid "dated between the day the agreement was signed and today" | blocks an occurredOn date outside that span | warn |
| `server/materials.ts:800` | 409 supplier_inactive "That supplier is not active." | blocks using an inactive supplier | warn |
| `server/materials.ts:851` | 400 invalid "A return names its document (jobDocumentId)." | blocks a return without its document | warn |
| `server/materials.ts:952` | 409 change_already_ordered "This change order already has its material order." | blocks a second order for one change order | warn |
| `server/materials.ts:967` | 409 nothing_to_order "Nothing to order: the change adds no materials beyond what is already ordered" | blocks an empty order | warn |
| `server/measurements.ts:651` | 400 invalid "A correction or retraction needs a reason." | blocks correction without reason | warn |
| `server/measurements.ts:774` | 400 invalid same reason rule in batch | blocks batch correction without reason | warn |
| `server/people.ts:179` | 403 owner_only "Rooftec is private to its Owner for now: adding companies is off." | adding a company, Owner included (owner-only mode) | kept (choice for Carson: owner-only mode) |
| `server/pipeline.ts:196` | 422 move_refused reason=retired | moving a retired job | warn |
| `server/production.ts:254` | 400 "A confirmed date records how it was confirmed (evidence...)" | confirming a schedule date with no confirmation note | warn |
| `server/production.ts:281` | 400 reschedule reason required (move, cancel, return of cancelled entry) | moving or cancelling an install/schedule entry without a reason | warn |
| `server/production.ts:394` | 400 '"No permit needed" needs a reason' | recording no-permit without a reason | warn |
| `server/production.ts:467` | 409 schedule_cancelled "A site review is not recorded for a cancelled install entry" | recording a site review on a cancelled install | warn |
| `server/projects.ts:222` | 400 invalid "That lead source is retired. Pick one that is in use." (internal=false) | new lead with a retired source | warn |
| `server/projects.ts:222,228` | 400 "That lead source is retired." | a retired lead source for a new lead | warn |
| `server/projects.ts:228` | 400 invalid same text | same, second branch | warn |
| `server/projects.ts:234 and 508` | 400 "Every open Project needs accountable person, next action, due date" (nextActionProblems, packages/domain/ | saving an open Project without accountable/next action/due | warn |
| `server/projects.ts:294` | 400 "A Property needs an address or a pin." | saving a Property with no address or pin | warn |
| `server/projects.ts:526` | 400 "Marking a lead dead, or restoring it, needs a reason." | lead dead/restore without reason | warn |
| `server/projects.ts:642` | 409 cancelled "A cancelled visit has no arrived time." | marking a cancelled visit arrived | warn |
| `server/projects.ts:72` | 409 arrived "already happened ... cannot be cancelled or moved" | cancel/move of an arrived visit | warn |
| `server/projects.ts:736` | 400 "cannot be cleared here. Enter a ten-digit US number" (phone/email) | clearing a contact phone or email on a lead | warn |
| `server/projects.ts:750` | 409 no_contact "This lead has no customer on file to edit." | editing a lead's customer when none on file | say what to add (exception 3) |
| `server/projects.ts:94` | 400 "accountable person must be an active member" | naming an inactive person (data validity) | warn |
| `server/readiness.ts:317` | 409 not_ready (blocker line) | sign-off when any readiness line is not_ready (domain readiness.ts:108-200) | warn |
| `server/readiness.ts:320` | 409 not_ready "the work order or install entry is missing" | sign-off with no work order or install entry | warn |
| `server/review-request.ts:109` | 409 no_review_request | recording a review result with no request handed over | warn |
| `server/review-request.ts:69` | 409 no_customer "The job has no customer to ask." | sending a review request with no customer | say what to add (exception 3) |
| `server/storm/area-import.ts:129` | 409 no_region "This area has no data region yet, so there is nothing to import." | storm import for an area without a data region | say what to add (exception 3) |
| `server/studio-intake.ts:348` | 400 invalid "Replacing a measurement needs a reason." | blocks replace without reason | warn |
| `server/studio-intake.ts:427` | 409 would_double_count "Another section on this property already has a roof area" | blocks a second roof-area total on the property | warn; store design first |
| `server/studio-intake.ts:440` | 409 already_measured "This is already measured: confirm with replace and a reason" | blocks confirming over an existing measurement | warn |
| `server/tools/calendar.ts:694` | 409 declined "A declined request is not matched to a job." | matching a declined booking to a job | warn |
| `server/tools/calendar.ts:705` | 409 booking_contact_missing | sending a booking reply with no booking contact set | say what to add (exception 3) |
| `server/view-as.ts:50` | 403 view_as_read_only "{name}" | every write while the Owner previews another role (except /view-as, /auth/sign-out) | leave the preview in one step, then do it |
| `server/work-day-proposals.ts:101` | 409 open_proposal | a second work-day proposal while one is open | warn |
| `server/work-day-proposals.ts:211` | 409 not_executed (accept path) | accepting a proposal when no executed agreement | warn |
| `server/work-day-proposals.ts:97` | 409 not_executed "Work days are logged on an executed agreement." | logs a work day before the agreement is executed | warn |
| `db/migrations/028_crew_records.sql:233` | raise not_executed (the latest work-day guard; replaces 020:41) | a work day before the agreement is executed | warn |
| `db/migrations/028_crew_records.sql:248` | raise crew_inactive | a work day for an inactive crew member | warn |
| `db/migrations/028_crew_records.sql:298` | raise not_executed | a material day before the agreement is executed | warn |
| `db/migrations/029_production.sql:443` | raise crew_inactive | scheduling an inactive crew member | warn |
| `db/migrations/032_closeout_callback.sql:302` | raise completed_on_future | a completion day in the future | warn |
| `db/migrations/032_closeout_callback.sql:308` | raise completed_on_before_work | a completion day before the first work day | warn |
| `db/migrations/032_closeout_callback.sql:318` | raise completed_on_before_start | a completion day before the job began | warn |
| `db/migrations/032_closeout_callback.sql:338` | raise missing_stage_photo (the database twin of closeout.ts) | closeout with a stage that has no synced photo | warn |
| `app/pages/settings/SettingsPage.tsx:270` | the City file picker offers .xlsx, the page refuses anything but .csv | a City export file in another format | already says what is wrong and what to do ("Save it as CSV and choose it again"); the picker's .xlsx comes from the pinned design, left as is |

## Choices made for Carson ("just do recommended")

- **View as (`server/view-as.ts:50`).** Writes while previewing another role stay off, because a write would run under the previewed role's permissions. Instead the warning offers "Leave the preview and do this": one step ends the preview and repeats the action as the Owner. Recorded as a choice for Carson.
- **Delete for good with linked records (`server/index-delete.ts:169`, `:174`).** Deleting a job for good cannot be undone. The warning lists every linked kind and count. With Acknowledge, the job's working records go, but signed papers, payments and photos stay kept, and the warning says so. Open question for Carson: should those go too?
- **Owner-only mode (`server/people.ts:179`).** Adding another company or member stays off while Rooftec is private to the Owner (Carson, 2026-12-14). It is listed here as a choice, not as sign-in security.

## Checks and defects, exit lines

- Each pull request was checked on local PostgreSQL 16 + PostGIS and in CI: typecheck, the whole unit suite (6,500+ tests), the area's integration files, the touched end-to-end specs, the pixel gate and canvas checks, words, secrets, licences and constants. Every pull request was green on its last head, with main merged in, before it was marked ready.
- Each converted stop has tests for the warning shown with nothing written, the action allowed after Acknowledge, and the acknowledgement recorded (`warning_ack`, and the job's History when there is a job).
- **Defects found by review and fixed in the same pull requests:**
  - a retried merge asked again;
  - a merge did not lock its whole group;
  - an edit hit a cleared contact point;
  - a retire refusal came after the warning;
  - a retired territory came back by an edit;
  - a long idempotency key overflowed the acknowledgement's subject;
  - a pick-up order changed to delivery claimed a lien day;
  - lien-clock inputs were made acknowledgeable (reverted).
- **Local-only failures, not reproduced in CI:** tests that open extra database logins failed when several worktrees shared one database cluster. Each passed when re-run alone on a fresh database.
- Exit lines: none of the rev 17 exit lines was re-run by this lane beyond the suites above.

## Wall clock, waits, cost

- Wall clock: about 2026-12-16 01:20 to 06:00 UTC.
- Provider wait, user wait and cost: not measured.
