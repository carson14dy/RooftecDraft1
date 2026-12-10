# Brief: A37 engine, closeout and warranty (server side only)

Project: Rooftec
Tier: L (roles on closing and on the certificate's signature, commission line, a possible migration)
Skill stack: Feature build, engine

## Goal
The parts of plan A37 (`docs/plan/rooftec-app-plan.md`, "**A37 ·**") that need no screen, so the `Project-Closeout` page (after A36a) only draws them. Most of the engine is already on main from A12a, A15b, A15d and A41; this task closes the gaps the recon found (2026-12-10).

## Scope (revised at the plan gate, 2026-12-10, from the design's `app/ui/legacy/Project-Closeout.logic.ts`)
- In:
  1. **Follow-up task on close** (design `pgCloseSave`, `:314-323`; D46). Closing the job (the `closed` completion record, `server/closeout.ts`) writes one `tool_task` (A21, migration 071) in the same transaction:
     - **Title:** "Follow Up: check in with <customer name>, 30 days after closing", linked to the job.
     - **Due:** 30 days after the close day, in the company's time zone. The 30 is the design's own number and no constants.md line exists, so it is one named constant in code (`CLOSEOUT_FOLLOW_UP_DAYS`). The title is built from it, with a dated reading for Carson.
     - **Who gets it:**
       1. the job's seller (`sold_by`) while their membership is active;
       2. else the job's accountable person while active;
       3. else the company's Owner.

       A close never fails for want of a person. D46's "the person their hand-over names" has no stored hand-over yet (A46), so that step is left out and listed as open.
     - **Repeats:** a replayed close writes no second task.
     - **Close answer:** it names the person and the due day.
     - **Before writing:** read the whole `tool_task` definition and its triggers (required columns, and any guard against writing a row for another member). Write through server code in the signed context.
  2. **Review request, as a draft a person sends** (design `pgRevGo`, `pgResGo`, `:249-255`).
     - **Why a new table** (dated departure from the plan's Files line, "follow-up drafts through the existing hand-over routes"): the existing hand-over path, the `delivery` row of migration 014, always belongs to a document version and needs one to three files. A review request has neither.
     - **Migration 103, `review_request`:** job, the draft text, handed over to (member), handed over by and at, result (`left_a_review`, `said_not_now`, `no_answer`, or typed "other"), result by and at, and revision. Row-level security and the audit trigger. A row is never deleted, and the result is set once. It references only `company`, `project` and `membership`.
     - **Routes:**
       - `POST /projects/:id/review-request` hands over the draft. It is allowed for the Owner or an Admin, the Project manager, and Sales on their own jobs, and refused for the General contractor and Crew. It runs the same customer stop and consent check as the hand-over path (A45, `mergedStops` in `server/deliveries.ts:293`; export it, do not copy it): a customer who opted out or stopped texts, or whose phone consent is false, is refused with 409 and a plain reason.
       - `POST /projects/:id/review-request/result` sets the result.
     - **Nothing is sent by the app:** the person sends the request from their own phone.
     - **Bookkeeping:** add the table to `server/export.ts`, to the `server/project-history.ts` word and kind map ("Review request", kind Customer), to the a47 purge classification (`server/index-delete.ts`) and to `docs/spec/data-model.md`.
  3. **Tests only, where the code already exists:**
     - The General contractor records physical completion and creates a callback; closing (`job.close`) and paperwork completion (`closeout.paperwork`) are refused for him and for the Project manager and Sales.
     - The close gate cases (1.4g): the permit reason until Completed or "No permit needed"; a finaled date from the City lookup (A15d) clears it like a typed one; the General contractor reads the reason; the money reason keeps its role rule; "Warranty: labor years not set" while unset.
     - Lien inputs (1.4f): which date the server picks (the later of the last work day and the last material delivery); callbacks, returns and credits never move it; physical completion stops the count; "unknown" both when the 120-day setting is not accepted and when no date is recorded. Take cases and expected dates from the acceptance pack's fixture IDs where they exist.
     - Question 55 and the close: following A14's pattern, grant the Project manager Closeout "Full" through the permission store, by role and by person. Then assert that generating the certificate (the company's signature) and closing the job are still refused, and do the same for Sales. A default-role 403 alone is not enough.
     - Lien dates: take the cases from `packages/domain/test/fx09.test.ts:219-221` and `tests/integration/a12a-lien-completion.test.ts`. The acceptance pack has no lien line.
     - **Any item-3 test that comes up red is a role-rule change.** The builder reports it and does not patch the guard.
     - W52: the commission basis on the closeout read is absent for every role but the Owner or an Admin. Extend `t15-closeout-api.test.ts:211` only where it does not already cover this.
- Out:
  - **Storm watch.** The design's toggle (`pgStormGo`) is a person's control on the page, not automatic on close. A41's routes `POST /maps/watched` and `POST /maps/watched/:id/stop` (`server/map/watched.ts:180,187`, `lead.create`) serve it, so the screen calls them. Dated reading: no watch starts by itself.
  - The screen, the pixel re-pin and the page's words (after A36a).

## Constraints
- Migrations only in 103 to 109, referencing only tables from before 103 (they run before 110 to 151 on a fresh database).
- Unknown is never zero; no summed money; amounts per A15.
- No new dependencies. Change note `docs/changes/2026-12-10-a37-closeout-engine.md`, record `docs/tasks/A37-engine.md`, CURRENT_STATE line.

## Acceptance checks
- [ ] `tests/integration/a37-closeout-engine.test.ts` covers items 1 to 7, plus the existing closeout suites (`t15-closeout-api`, `t15-closeout-sql`, `a12a-lien-completion`, `t14-lien`, `a41-watched`, `a15d-permit-lookup`, `a15-sweeps`, `a14-roles`) passing.
- [ ] `npm run typecheck`, `npm test`, `secrets:check`, `constants:check` exit 0; the full database suite passes locally before the push.

## Tickets
| Ticket | Goal | Owned files | Check | Depends on |
|---|---|---|---|---|
| E1 | Items 1 to 3 | `server/closeout.ts`, `server/review-request.ts`, `server/deliveries.ts` (export `mergedStops` only), `server/project-history.ts` (map entry), `server/index-delete.ts` (classification), `server/api.ts` (one line), `db/migrations/103_review_request.sql`, `server/export.ts` (new table), `docs/spec/data-model.md`, `tests/integration/a37-closeout-engine.test.ts`, and `t15-closeout-api.test.ts` where it is extended | the new test, `t15-closeout-api`, `t15-closeout-sql`, `a12a-lien-completion`, `t14-lien`, `a15d-permit-lookup`, `a15-sweeps`, `a14-roles`, `a21-*`, `t9-export-restore`, `a47-purge` (classify the new table) | none |

## Plan gate

Passed 2026-12-10 on the advisor's third call, after the reads above:
- the hand-over path is document-bound;
- there is no stored hand-over;
- there is no follow-up constant;
- the watch is a toggle, served by A41's routes;
- closing is already locked by `job.close`.

Baseline: `t15-closeout-api` passed 13 of 13 on main `00df124`.
