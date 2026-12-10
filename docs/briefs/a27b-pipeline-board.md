# Brief: A27b, Pipeline: board, lead work list, row menu; the legacy logic retired

Project: Rooftec
Tier guess: L (role rules on moving jobs; five or more tickets)
Skill stack (DYT Brain, Skill stacks): Feature build, screen port

## Goal
`/pipeline` gains everything A27a left off, on real data:
- the List/Board switch and the board, where dropping a card asks for a confirm before the job moves;
- the lead work list: opportunity leads (A19 inquiries) and jobs in the Leads steps, with wait timers in business minutes;
- the row menu: next action, log a call, move to step, retire;
- the Archive (retired jobs) and the strip's Follow Up and Lost & Dead steps listed;
- New lead.

The legacy `app/ui/legacy/Pipeline.logic.ts` is deleted, and the sample build renders Pipeline through the live bag (A24's pattern). The aim is that `Pipeline` meets "screen done" (plan :1124).

## Why
A27a covered the list only. A28 and the project screens link back into the Pipeline. "Screen done" needs the legacy logic gone.

## Scope
- In:
  - **Server, `server/pipeline.ts`:**
    - `POST /api/pipeline/:id/move {step, revision}` moves a job to a target step. It derives the stage writes from the step model (`packages/domain/src/steps.ts`), as a pure function in `packages/domain` with unit tests.
    - Role rules:
      - Owner/Admin and the Project manager may move to any step.
      - Sales move none (A27a's reading, unchanged).
      - The General contractor moves only between Materials, Install and Closeout (`server/job-scope.ts:136`).
      - Lost & Dead is a retire, not a move.
    - A move writes stage states and the step log only. It creates no evidence, photos or documents (the test checks this). A stale `revision` gets 409.
    - The rows gain, for the Leads steps, `lastContactAt` (the latest `call_activity.at`) and `nextVisitAt` (the next open appointment). The list also returns retired jobs for the Archive, and the Follow Up and Lost & Dead steps.
  - **Lead work list.** Opportunity leads come from `GET /api/inquiries` (A19, `server/inquiries.ts:37`, `lead.create`), with `waitBusinessMinutes`. A null wait shows "unknown", never 0, and a wait over 30 business minutes is flagged. An inquiry's "last contact" and "next visit" have no source and show as not recorded. "File as a lead" uses `POST /inquiries/:id/file`.
  - **Sheets, in `app/pages/pipeline/`, on the Settings page's pattern** (`app/pages/settings/SettingsPage.tsx:130`; kit `app/kit/Sheet.tsx`, `app/kit/ReasonDialog.ts`):
    - Move (the design's P-23): the confirm for a board drop or "Move to step…".
    - Retire (P-24): the reason dialog, then `POST /projects/:id/retire`.
    - Next action (P-26): `PATCH /projects/:id`.
    - Log a call (P-17): `POST /projects/:id/calls`; reuse the live popup if P-17 is live.
    - Restore: `POST /projects/:id/restore`.
    - Each sheet runs once however often it is pressed, reports its errors, and refreshes the list.
  - **New lead** opens the shell's New sheet, if it is live. Otherwise it stays off and becomes an open item.
  - **Legacy retired (A24, `3de0164`):**
    - The board and lead logic moves into `app/pages/pipeline/`, as pure functions.
    - A fixture client for the sample build lives in `app/sample/`.
    - `logicFor` in `app/sample/screen.tsx:134` gets a Pipeline branch.
    - `REWRITTEN` in `tools/port/port.mjs:343` gains `Pipeline: "A27b"`.
    - `app/ui/legacy/Pipeline.logic.ts` is deleted.
    - `tests/unit/pipeline-parity.test.ts` and `tests/e2e/a27a-pipeline.spec.ts:42` move off the legacy file. The parity test compares the new sample logic with the pinned goldens' values, or with A24's equivalent.
  - **Tests:**
    - `tests/integration/a27b-pipeline.test.ts`:
      - move rules per role;
      - a move creates no evidence;
      - 409 on a stale revision;
      - the Archive and the Leads-step fields;
      - another company never appears.
    - A domain unit test of the step-to-stage function.
    - Unit tests of the bag's board, lead rows and timers.
    - An end-to-end test as the Owner: drag a card, then confirm and see it move; or cancel and see it stay. Plus the lead list, the row menu and retire.
- Out:
  - Re-pinning `Pipeline.dc.html`. Recon found every sample value already behind a hole.
  - Text or call sending.
  - Summed money.

## Context pointers
- Plan: "A27b ·" in `docs/plan/rooftec-app-plan.md`. "Screen done" is at :1124.
- A27a:
  - `server/pipeline.ts`, `app/pages/pipeline/{bag.ts,list.ts,Pipeline.tsx}`;
  - `docs/tasks/A27a.md` (open items, readings);
  - `docs/changes/2026-12-10-a27a-pipeline.md`.
- Generated page `app/ui/generated/_pages/Pipeline.tsx`:
  - board :606-640;
  - lead list :465-600;
  - row menu :786-808;
  - toggle :269-274.
- Legacy to port, then delete (`app/ui/legacy/Pipeline.logic.ts`):
  - board drop :66-77;
  - lead rows :45-60 and :168-171;
  - `pageVals` :199-218.
- Server routes:
  - `server/projects.ts`: stage :433, retire :449, restore :459, calls :475, PATCH :401;
  - `server/inquiries.ts:37-75`;
  - `packages/domain/src/business-minutes.ts:47`.
- Sheet popups:
  - `app/shell/popups/manager.ts:24` (P-01 to P-22 live);
  - the design's P-23 and P-24 in `app/ui/legacy/_shell.logic.ts:1422,1445`.
- CSS wrapper rules on holes in `app/styles/pages/Pipeline.css`: :131, :134, :168, :170. The bag fills those holes and does not re-pin.

## Constraints
- **Unknown is not zero.** No summed money. Per-job amounts and customer names keep A27a's role rules.
- **No new dependencies.** No migration is expected; this lane's block is 064–069.
- **Docs.** Change note `docs/changes/2026-12-10-a27b-pipeline.md`; record `docs/tasks/A27b.md`.

## Acceptance checks
- [ ] typecheck, `npm test`, words, port:check, port:verify-canvas, secrets, constants, licences, and build + `draft:check:prod` exit 0.
- [ ] `tests/integration/a27b-pipeline.test.ts` and the domain move test pass. The A15, A16a and A27a database tests still pass.
- [ ] The end-to-end test passes. As the Owner: a board drop asks for a confirm, and on confirm the card moves; on cancel nothing changes. The lead list shows wait timers. Retire with a reason moves the job to the Archive.
- [ ] The pixel gate and canvas checks are green on the same head. The legacy file stays (see Plan state).

## Open questions
- None blocking. Readings to record: what a move to each step writes; inquiries' missing last-contact and next-visit fields; New lead if the shell's sheet is not live.

## Plan state (2026-12-10)
- **Plan gate:** passed (advisor, 2026-12-10) after the read-only checks and the spike. Tickets run in this order: (1) domain move function and server; (2) the bag; (3) the sheets; (4) end-to-end.
- **Spike result: the legacy logic stays, and "screen done" is not met.**
  - The sample build was routed through the live bag. All 11 Pipeline golden cases then differed, by 9,494 to 1,304,640 pixels. The bag has no source for "entered this period", and the golden counts include opportunity leads.
  - Per-row blocker text, money text, 3D thumbnails and avatar colours have no data either.
  - The attempt was reverted. The legacy file is not deleted and `REWRITTEN` is unchanged.
  - Record the spike's table under open items. Sort its list into:
    - fixture artefacts;
    - cheap bag fixes, done in this task (two-letter initials);
    - gaps with no data, each with an owning task.
  - Check what `tests/unit/pipeline-parity.test.ts` excludes, correct A27a's "list view matches on both seeds" line, and extend the parity test to the board and lead rows, naming its exclusions.
- **Moves (readings, 2026-12-10):**
  - A pure domain function takes the whole `deriveStep` input and a target step. It returns stage writes, or a refusal naming the reason.
  - Refused targets:
    - Proposal (needs an issued quote).
    - Follow Up (a retire with reason completed, or a closed job).
    - Opportunity Leads.
    - Any step a record already pins the job past (re-derive inside the transaction; anything but the target rolls back).
    - A backward move that would reset a `done` or `held` stage (name the stage).
  - Lost & Dead opens Retire.
  - A drop on Paid follows whatever guard the stage route has for paid `done`.
  - `POST /api/pipeline/:id/move {step, revision}` applies the writes in one transaction. Every write passes the same gate function the stage route uses, not a copy. It writes one step-log entry per move. The 409 token is returned per row.
  - "Creates no evidence" means: row counts before and after show that only stage status, the step log and audit change.
- **Role gates:**
  - Sales are refused past Agreement by an explicit gate beside `server/job-scope.ts:136`, tested with Sales' `pipeline` area at Full. At default permissions Sales still move nothing. A27a's reading "Sales move no stage" holds only at default permissions; correct it in A27a's record.
  - The General contractor moves only between Materials, Install and Closeout.
  - **For Carson:** the design says "Only Carson moves a job past Agreement" (`Pipeline.logic.ts:74`). The server lets a Project manager move past Agreement today, and `docs/spec/permissions.md` is silent; see also open-items :197. The server stays as it is until Carson decides.
- **Lead work list:**
  - Inquiry rows offer File (`lead.create`) only. Log call, Text and Book visit are hidden: an inquiry has no project, and no new send or call route is built.
  - Job rows offer Log call (P-17, if live and clean) and Open.
  - A role without `lead.create` sees the opportunity list as "not shown for your role", never as empty.
  - Retired jobs stay out of the default rows and chip counts; the Archive is a separate list.
- **Sheets:**
  - Before wiring, scan the P-23, P-26 and P-17 markup in `app/ui/generated/_shell/Sheets.tsx` for typed sample text, and trace whether each is live. A sheet with sample text stays off.
  - If P-23 fails the scan, the board ships display-only with no drag. No hand-built confirm.
  - Retire uses the live reason dialog (K6). Use a port-isolation allowance like A49's `LET_IN_SETTINGS`.
  - Run `npm run build && npm run draft:check:prod` right after the sheets ticket.
- **New lead** stays off (A29 owns the New lead sheet; open-items :271).
