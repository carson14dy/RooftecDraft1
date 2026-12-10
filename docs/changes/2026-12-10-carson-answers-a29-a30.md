# 2026-12-10: Carson's four answers on A29 and A30

Branch `claude/a30-a29-carson-answers`, on `claude/a29-lead-screen` (pull request 136, which holds 130). Carson DeYoung, 2026-12-10: "1. yes 2.no, he can read it if he wants but cant change some stuff 3. yes 4. yes".

## Scope

Four open questions closed (docs/plan/open-items.md, the A29 screen and A30 sections; docs/decisions/decision-register.md).

1. **Sales work their own jobs' calls and visits: yes.**
   - `POST /projects/:id/calls`, `/appointments`, `/outcomes` and `POST /appointments/:id/confirm|arrived|cancel|reschedule` (server/projects.ts) no longer ask `project.manage` at the route. They ask `project.read` and then `mayWorkContacts` (server/authorize.ts): the holders of `project.manage` as before (the General contractor never), or Sales (`estimator`) on a job they sold or are accountable for (`isOwnJob`, `jobFacts().own`). A Sales member on another job gets 403 `not_your_job`; a visit named by its own id is judged by its job.
   - `GET /projects/:id` `may.logCall` and `may.bookVisit` are the same answer (`mayOnJob`); `manage`, `consent`, `language` and `leadType` are unchanged. `dnc` was already own-job.
   - `GET /api/me/access` `may.logCall` (the New menu's Log a contact) is now yes for Sales. `GET /api/projects` rows carry `mayLog` (the same answer per job; `sold_by` is read for it and not sent), and the Log a contact sheet lists only the jobs with `mayLog !== false`.
   - **Migration 078** (`078_sales_arrived.sql`): `appointment_arrived_guard()` (057) let only the Owner, an Admin or the Project manager stamp "arrived". It now also lets Sales on a job they sold or are accountable for (the rule of `sales_own_job_guard`, 042). The tables `call_activity`, `appointment` and `encounter_outcome` have no other role check (RLS is tenant only).
   - The Lead page (`app/pages/project/lead/bag.ts`): the lead is worked when the server says `manage`, `logCall` or `bookVisit`; each control still follows its own flag, so Gabe (his job) gets Log call, Call now, Book visit, the visit buttons and Do not contact, and no Read only banner; Eli (not his job) reads only, with the line "Read only. This job is not yours. The Owner, the Project manager and the Sales person who sold it work its leads, calls and visits." Language, consent and Lead from stay as they were. Do not contact (`writes.ts` `allowed("dnc")`) needs `dnc` and either `manage` or `logCall`, because its write is the outcomes route.
2. **Typed text for the General contractor: not hidden.** "He can read it if he wants but cant change some stuff." No code change: he reads call notes and typed text, and every lead write is refused for him (job-scope.ts). The open item is closed.
3. **"Includes waste" on the add-section sheet: yes.** For a first area typed from a report (how "Typed from a report", sloped area, no area on file yet), the sheet shows a checkbox "This total includes waste" (kit checkbox: `kit-opt`, `kit-ind is-box`) and sends `includesWaste: true` on that first area POST (`sheets.ts` `wasteBoxOn`, `Measure.tsx` `WasteBox`). The word is "This total includes waste" and not "Includes waste" because the word key `app.includes-waste` already holds ", includes waste". A correction still carries what the first record said.
4. **Photo list for the Project manager and Sales: yes.** `GET /projects/:id/photos` (server/photos.ts) asks `project.read`, then `mayListPhotos` (server/authorize.ts): `photo.read` holders as before (Owner, Admin, General contractor), the Project manager on every job, Sales on a job they own. Crew stay refused. Only the list: the original (`photo.read`) and the upload are unchanged, and the page lists words, not pictures. `GET /projects/:id/overview` answers `canListPhotos` beside `canOpenPhotos` (unchanged: the original); the Measure page's Add photo and picker follow `canListPhotos` (`data.ts`). The photo table has no role check below the route.

## Deviations

- **The add-section sheet's checkbox is not in the design** (`design/canvas/v1/Project-Measure.dc.html`). Dated deviation, approved by Carson 2026-12-10 ("3. yes"). The sheet is generated, so the page draws the box into the Area group with a portal; the design file and the generated files are untouched (`npm run port:check`: 131 match).
- **The Lead page's read-only line for Sales** now differs from the design's for Eli only (a Sales person on a job that is not his, where the design lets any Sales work any lead). The design's parity test lists it under DIFFERENCES (`pgRoT`, `pgSl`). Gabe now equals the design on the gated keys, the visit buttons and Do not contact.

## Checks

See docs/tasks/carson-answers-a29-a30.md.
