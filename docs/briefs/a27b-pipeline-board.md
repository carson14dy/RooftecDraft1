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
- [ ] `app/ui/legacy/Pipeline.logic.ts` is gone, and `port:check` does not bring it back. The pixel gate and canvas checks are green on the same head (Pipeline cases at 0 pixels).

## Open questions
- None blocking. Readings to record: what a move to each step writes; inquiries' missing last-contact and next-visit fields; New lead if the shell's sheet is not live.
