# Brief: A28, Project frame and Overview

Project: Rooftec
Tier: L (migration 100, a role-checked write route, amounts by role on the job file, the retire rule)
Skill stack (DYT Brain, Skill stacks): Feature build, screen port

## Goal
`/projects/:id` in the office layout renders the project frame and the generated `Survey2-Project` page (Summary, Photos and History tabs) on real data, and the old `app/routes/project.tsx` is retired. The Owner or an Admin can attach a model file to a job; until one is attached the house card and the 3D model show their first-use state.

## Why
Plan A28 (`docs/plan/rooftec-app-plan.md:1625-1632`, question 27 answered 2026-11-17, question 51 answered 2026-11-17). A29, A30, A31a and A35 draw their pages inside this frame.

## Scope
- In (server):
  - Migration `100_job_model_file.sql`: `job_model_file` (company, job, blob key, SHA-256 fingerprint, size, file name, content type, attached by and at, ended by and at). One live row per job; a replacement ends the earlier row and never deletes it. Row-level security, the audit trigger, `bump_revision`, no delete. Joins `server/export.ts` TABLES (the restore check picks up company tables by itself, `server/reconcile.ts:42`).
  - The same migration: the database refuses retiring a job that has an executed agreement (`project.status` to `retired`), beside the route's own check.
  - `server/project-model.ts`: `POST /projects/:id/model-file` (Owner or an Admin only, checked on the server; PNG, JPEG or WebP read from the bytes, not the name; written through `server/blob/` with the same `rawUpload` and `commitPartial` path job documents use (`server/job-documents.ts:99,118`), so the key is content-addressed per company and never overwritten, and export reads it by row) and `GET /projects/:id/model-file` (the live record) plus `GET /projects/:id/model-file/content` (the bytes), for anyone who may open the job.
  - `POST /projects/:id/retire` is refused with 409 `agreement_executed` when the job has an executed agreement.
  - Stale edits: a 409 `stale_revision` keeps its message and gains details `{ changedBy, changedAt }` (the newest audit row of that record), so the kit's stale-edit alert can say who and when.
  - Retire: refused while the job has an executed agreement that is not cancelled (a cancelled agreement does not block; dated reading). The four suites that retire an executed job (a15-job-scope, a25a-dashboard, a47-lists, t13-fx15-communications) are re-pointed, and the full database suite runs.
  - `GET /projects/:id/history`: the job's audit rows (the project row and every row whose before or after carries this `project_id`), newest first, as when / who / record word / action. No stored values are returned, so no amount reaches any role. Scope per the design: the Owner or an Admin everything; the General contractor his own actions; everyone else their own actions.
  - History scope: the project row, every row whose before or after carries this `project_id`, and the job's grandchild rows reached through a table-to-job map (quote version documents, agreement signers, installments and the like); a table the map does not cover is a dated reading in the record. Sales and the Project manager see their own actions and the customer's (rows with no member actor that the customer caused, such as acceptance evidence).
  - `POST /projects/:id/export` (the EXP sheet, "Export records and photos", Internal copy): Owner or Admin only (`permissions.md:87`). A zip with one CSV per job-scoped table (formulas escaped, A47's escaper), the history CSV, and the bytes of the job's photos, job documents and model files, read by row as `server/export.ts:139-141,242` does.
  - `GET /projects/:id/overview`: one read for the page, wired from `server/project-summary.ts` and the existing readers: the trio (physical work and paperwork from the closeout records, the balance word from `balanceWord(role, state)`), the "Before the next step" rows (readiness lines, unknown counts as blocking), clocks and the lien line (the existing lien reader), photos (with stage and upload state), sections (measured or draft), the job file rows (accepted version, contract amount per A15's amount rules, change order, measured squares, collected, crew, product line where known), documents the person may open, and the live model record. Every value missing stays unknown; the General contractor gets no contract amount (A15 strip).
- In (page):
  - `app/pages/project/overview/`: a pure page bag (`bag.ts`, every `v.*` that `PageBody` and `PageAfter` in `app/ui/generated/_pages/Survey2-Project.tsx` read), the page, and a client data hook, on the A25a pattern. Live jobs use the data-driven branches (`pgCompact`, the Photos and History tabs); `pgShow` (the design's drawn P-1039 sample) is always false live. It never imports `app/ui/legacy`, `fixtures/canvas` or `app/sample`.
  - The project frame on real data: track words from the 12-step track, the due chip, accountable person, tabs (each tab still leads to its old screen until its task, through `app/shell/links.ts`), context buttons.
  - The house card: the job's real photos; the 3D model and the roof drawing in first-use state until a model file exists; then the model still with the design's own label ("illustrative"), and no area, quantity or price read from it. The attach control only for the Owner or an Admin.
  - Photos tab: full on a job assigned to the General contractor, read only on any other; full for the other office roles.
  - Route `projects/:id` under the office layout; `REPLACED` gains `Survey2-Project`; `app/routes/project.tsx` is deleted; `ProjectTabs.tsx` stays (A34).
- In (files and claim, rows W1, W33, W34, W43 with A34):
  - The job file's Add file posts to the existing `POST /projects/:id/job-documents` (`server/job-documents.ts:116`). Migration 101 widens `job_document.kind` with `insurance_paper` and `supplier_file` (W34's Insurance and Supplier; `permit` and `other` exist). Who opens a file follows the design's `pgFileMay` (`legacy/Survey2-Project.logic.ts:67-73`): Permit everyone who may open the job; the General contractor his own uploads; Supplier the Owner or an Admin; others the Owner/Admin or the job's own seller.
  - Migration 102 `job_claim`: the claim details of an insurance job (insurer, claim number, deductible as the customer gave it, who pays, date of loss, adjuster's name and phone, all typed text), versioned by revision, audit trigger, row-level security. `PUT /projects/:id/claim` with a revision (Owner/Admin, the Project manager, Sales on own jobs; the General contractor and Crew none). This save is where the stale-edit alert is proved.
- Re-pin of `design/canvas/v1/Survey2-Project.dc.html` (last phase, after A27a's re-pin is on its branch): the generated page is imported into the production bundle, so its sentinels must go even in branches the live page never renders. Holes, each a whole text node or an attribute value: L72 and L88 "Pat Lindgren", L135 "Morgan Tate… P-1041", L97 the stale sentence's name and time (open item 82), L406 and L420 the `#job=P-1039` hrefs, L696 and L714 the `#job=P-1039` hrefs. A25a's rules apply in full (no page-CSS rule reaching a hole's wrapper, design logic returns the old strings, only this file's pin hash changes, same-Chromium before and after diff of every Survey2-Project case before the first push).
- Out: the Activity feed's messages and draft replies (A44a), sending documents (A32), the Customer-copy export, S3 server-side writes for job documents and model files (`server/blob/s3.ts:107-113` refuses them today; same gap as job documents), nightly-backup copies of job documents and model files (`ops/backup/backup.sh:236` copies photo rows only; pre-existing), A29 to A35's tabs. Anything the old `project.tsx` did that this page does not is listed in the record as kept elsewhere or open.

## Context pointers
- Generated page: `app/ui/generated/_pages/Survey2-Project.tsx` (PageBody :20, PageAfter :1248; compact clocks :475, house :500-560, Photos :1032, History :1126, other jobs :1208). Legacy logic (the meaning of every key): `app/ui/legacy/Survey2-Project.logic.ts:152-407`.
- Frame: `app/shell/ProjectFrame.tsx`, `app/ui/generated/_shell/ProjectFrame.tsx`.
- Pattern: A25a `app/pages/dashboard/`, `app/routes/dashboard.tsx`, `server/dashboard-cards.ts`, `docs/changes/2026-12-09-a25a-dashboard.md`; A27a branch `origin/claude/a27a-pipeline` (`server/pipeline.ts`).
- Server: `server/project-summary.ts`, `server/projects.ts:415` (retire), `server/http.ts:72` (staleOrMissing), `server/job-scope.ts:116-152` (amount strip), `packages/domain/src/access.ts:283` (balanceWord), `server/blob/shared.ts:8,61,69` (BlobStore, key), `server/photos.ts:278-330`, `db/migrations/071_tool_notes_tasks.sql:79-84` (RLS loop), `server/export.ts:33`, `server/reconcile.ts:42`, `audit_event` in `db/migrations/001*.sql:127`.
- Bundle guard: `tests/unit/client-bundle.test.ts:196,236-247`.

## Constraints
- Unknown is never zero; only measured or entered values; no summed money.
- No new dependencies. Migrations only in 100 to 109.
- A real model file and its pictures are never committed; tests use generated bytes.
- No design sample text on the live page. If a literal in a branch the live page renders is design sample data, report it before any re-pin (re-pin rules of A25a/A27a: whole text nodes, no page-CSS rule reaching a hole's wrapper, design logic returns the old strings, only this file's pin hash changes, pixel gate + canvas + integration green on one head; a third pixel-gate failure stops the lane).
- Words in both languages (`app.` keys in `public/words/en.json` and `es.json`).
- Change note `docs/changes/2026-12-10-a28-project-frame.md`; record `docs/tasks/A28.md`.

## Acceptance checks
- [ ] `npm run typecheck`, `npm test`, `words:check`, `port:check`, `port:verify-canvas`, `secrets:check`, `constants:check`, `licenses:check`, and `npm run build && npm run draft:check:prod` exit 0.
- [ ] `tests/integration/a28-project.test.ts`: model attach refused (403) for project manager, Sales, General contractor and Crew, accepted for the Owner and an Admin; the stored file is a blob under the company's key and not a tracked file; a second attach ends the first row and keeps it; a non-image is refused; retire refused on a job with an executed agreement (route and database); a stale save's 409 names who changed it; history scoped per role and carries no amount; the CSV export is Owner/Admin only; the overview's trio words per role (balance is a word for every role); Jaran's job file has no contract amount; another company's job is 404.
- [ ] Unit: the bag's key coverage; Photos tab full on a job assigned to Jaran and read only on another; first-use state with no model and the model state with one; no design sample name in the bag's output.
- [ ] `tests/unit/client-bundle.test.ts`: the drawn sample house (its address and the roof-plan figures) is not in the production bundle.
- [ ] End-to-end as the Owner: `/projects/:id` shows the frame and the Overview on seeded data; no design sample name, date or figure appears.
- [ ] Every new route is in A15's sweep (`tests/integration/a15-sweeps.test.ts`) and passes A16a's (no route sums money across jobs).
- [ ] Question 51's dated line is in the change note; open-items lines 82, 84 and 85 are closed or carried with a reason.
- [ ] Full database and end-to-end suites, pixel gate and canvas checks green in CI on the same head, after A27a is on main.

## Open questions
- None blocking. Readings are dated in the record.

## Tickets (plan gate, 2026-12-10)
Server tickets S1 and S2 run together (disjoint files except one registration line each in `server/api.ts`); S3 and S4 run together after them; P1 after S4; P2 (re-pin) last, after A27a's re-pin is on its branch.

| Ticket | Goal | Owned files | Check | Depends on |
|---|---|---|---|---|
| S1 model file | Migration 100, `server/project-model.ts`, export rows and bytes | `db/migrations/100_job_model_file.sql`, `server/project-model.ts`, `server/export.ts`, `server/api.ts` (one line), `tests/integration/a28-model-file.test.ts`, the A15 sweep line | `npx vitest run --config vitest.integration.config.ts tests/integration/a28-model-file.test.ts` | none |
| S2 retire and stale | Retire refusal (route and migration 101's trigger), stale 409 details, re-point the four suites | `db/migrations/101_retire_guard_doc_kinds.sql` (retire trigger; job_document kinds), `server/projects.ts`, `server/http.ts`, `server/job-documents.ts` (kinds list), the four suites, `tests/integration/a28-retire-stale.test.ts` | the new test plus the four suites | none |
| S3 claim and files | Migration 102 `job_claim`, `PUT/GET /projects/:id/claim`, the file read rule per kind | `db/migrations/102_job_claim.sql`, `server/job-claim.ts`, `server/api.ts` (one line), `tests/integration/a28-claim-files.test.ts` | the new test | S2 |
| S4 history, export, overview | `GET /projects/:id/history`, `POST /projects/:id/export`, `GET /projects/:id/overview` | `server/project-history.ts`, `server/project-export.ts`, `server/project-overview.ts`, `server/api.ts` (one line each), `tests/integration/a28-overview.test.ts` | the new test, A15 and A16a sweeps | S1, S2 |
| P1 page | Bag, page, data hook, route, frame on real data, words, retire `project.tsx`, re-point its tests, unit and end-to-end tests | `app/pages/project/overview/*`, `app/routes/project-overview.tsx`, `app/routes.ts`, `app/shell/links.ts`, `app/shell/ProjectFrame.tsx`, `public/words/*.json`, `tests/unit/a28-*.test.ts`, `tests/e2e/a28-project.spec.ts` | `npm run typecheck`, `npm test`, `npm run words:check`, the e2e spec | S3, S4 |
| P2 re-pin | The holes above, the guard test, the bundle test | `design/canvas/v1/Survey2-Project.dc.html`, `SHA256SUMS`, `tests/visual/goldens/manifest.json` (design field only), regenerated `app/ui/generated/**`, `tests/unit/repin-text-nodes.test.ts`, `tests/unit/client-bundle.test.ts` | `npm run port:check`, `port:verify-canvas`, the two unit tests after `npm run build` | P1, A27a's re-pin |
