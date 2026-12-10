# Brief: A30 screen — Project: measure and inspect (the Measure tab)

Project: Rooftec
Tier: L (role views, a lock on measured values, many tickets)
Skill stack: Screen port

## Goal
`/projects/:id/measure` draws the generated `Project-Measure` board in the project frame from live data. It replaces `app/routes/project-measurements.tsx` and the old measurement components.

## Why
Plan row A30 (`docs/plan/rooftec-app-plan.md:1642-1646`). The engine merged in PR 103 (`server/inspection.ts`). The screen was stacked on A28 (PR 112) and merges only after A28 is on main (coordinator, 2026-12-10).

## Scope
- In:
  - A minimal re-pin: `pgAsOfText` and `pgStaleText`.
  - The bag in `app/pages/project/measure/`: a pure builder, words, and a parity test against the design logic on the sample job.
  - The page, its data hook, the route, and the frame's Measure href.
  - The writes the engine supports.
  - Retiring the old screen once the new writes work.
  - Re-pointing the e2e tests, and visual cases for roles and first use.
- Out:
  - Engine gaps went to a separate engine PR off main, PR 120: the locked block, stale-edit details, takeoff totals, pitch reason and an atomic edge save. Structure scope is held. One small server change rides in this PR: `scope` on each locked section (review finding SF3).
  - Any refactor of A28's files while PR 112 is open.
  - Uploading photos from the office page (A28's reading).
  - The P-72 waste sheet, which lives in the shell template and belongs to A35.
  - Making golden pictures. The coordinator makes them in the pinned image.

## Decisions (coordinator, 2026-12-10)
1. **Re-pin.** It is minimal. The bundle sentinel scan found no sample word in the generated board. The holes are the offline as-of time (`pgAsOfText`, A27a precedent) and the sheets' stale-edit alert (`pgStaleText`, open item 82). The "· Carson" copy and the takeoff title stay as designed, following A28's precedent of literal "· Carson" in live boards.
2. **Legacy logic** stays, as A27a and A49 did. The "no design logic left in `app/ui/legacy/`" clause is recorded as not met.
3. **Parity.** The pixel gate shoots the sample build, which runs the design logic, so it says nothing about the live bag. A unit test feeds the bag an API response equal to the sample job and compares it key by key with the legacy logic's output.
4. **A28's files.** `ProjectFrame.tsx` changes only the Measure href and the current tab. There is no shared frame extraction while PR 112 is open.
5. **Controls.** A sheet never accepts a field the server drops. A control whose write the engine lacks is held, and listed until the engine PR lands.
6. **Hidden condition.** It needs existing photo ids. It is built with a picker over the job's photos if the kit's camera control has no ported upload; otherwise it is held. To be settled before T4b.
7. **Lock (Carson, 2026-12-10, "just do recommended", item 5).** On a job with an accepted version, the screen shows the measured values locked, with the design's copy: "A change goes through a change order". The server still accepts measurements, for FX07's change-order re-measure.
8. **Old screen.** It is deleted only after the new writes work.
9. **Hidden condition and Add photo (reading, 2026-12-10, builder, T4b; confirmed by the coordinator, 2026-12-10).** The board's camera control opens P-98 (`kitCam`), which lives in the shell template and has no upload port in `app/shell` or `app/kit`; the page does not upload (A28's reading), and the design says "The gauge photo is taken in the phone view." So "Add photo" on a checklist line, a finding or the hidden condition, and the hidden-condition sheet's "Add a photo", open a picker over the job's existing synced photos (`GET /api/projects/:id/photos`), drawn with the kit's dialog and option-list patterns as words (stage, when, by whom), because the original's bytes are the Owner's. A chosen photo is linked with `POST /inspection/photos`; the hidden-condition sheet sends its chosen ids in `photoIds`. Held and listed: the picker's list needs `photo.read`, which only the Owner and the General contractor hold in PR 120, so the Project manager and Sales get "Your role cannot list this job's photos here." (an engine gap); the lock card's "Add photo" with no hidden condition on file says to record one first; the waste button is not drawn (P-72 is A35's).

## Tickets
- T1: re-pin and `npm run port`.
- T2: the bag, the words and the parity test (after the engine PR's types).
- T3: the page, the data hook, the route, the frame href and `REPLACED`.
- T4a: the measurement writes.
- T4b: the inspection writes.
- T5: tests and visual cases. The old screen and the components no longer imported are deleted.

## Acceptance checks
- [ ] `npm run typecheck`, `npm test`, `npm run words:check`, `npm run port:check`, `npm run port:verify-canvas` and the a1a-pin and repin tests.
- [ ] `npm run build`, then `client-bundle.test.ts` and `npm run draft:check:prod`.
- [ ] The bag's unit tests:
  - parity with the design logic on the sample job;
  - draft values never priced;
  - locked after acceptance;
  - Jaran gets no Customer price column and no edit;
  - unknown never reads 0;
  - no sample names.
- [ ] e2e: `t11-measurements.spec.ts` re-pointed to `/measure`, and a new `a30-measure.spec.ts` covering the draft line, the lock, and Jaran reading, adding photos and reporting a hidden condition only on his assigned job.
- [ ] CI: the pixel gate (`page-measure-*` at 0 different pixels), the canvas checks, and the full suites.
- [ ] "Screen done" clauses, each recorded as passed or not run:
  - Owner at both sizes;
  - first use;
  - Gabe, Eli and Jaran;
  - the ten canvas checks;
  - no sample data in the production build;
  - no legacy logic;
  - no open-items line.

## Open items carried
- `docs/plan/open-items.md` lines 138, 140, 142, 145 and 229 stay open, so the "no open-items line" clause is not met.
- The role and first-use pictures need the pinned image, and are not run locally.
- Sales and the Project manager link inspection photos (Carson's item 2) but hold no photo.read, so the office page cannot list the job's photos for them; the control is not drawn for them until an engine change lets an inspection.record holder list the job's photos.

## Engine contract for the screen (coordinator, 2026-12-10)
The engine follow-up PR (T0, off main, branch `claude/a30-engine-recommended`) adds the following to `GET /projects/:id/inspection`. The bag codes against these shapes.
- **`locked`:** `null` while the job has no accepted version. Otherwise it is `{ versionNumber: number, acceptedAt: string, sections: Array<{ id, structureId, name, pitch: Known<string>, squares: Known<string>, customerPrice?: Money }>, total?: { customerPrice: Money } }`.
  - These are the values the accepted version was priced from: its pinned measurements.
  - `customerPrice` and `total` are present only for a reader of the job's amounts.
- **`may`:** `{ editMeasure, recordInspection, linkPhoto, reportHidden, setWaste }`, booleans the server decides from the role, the assignment and the lock.
  - `editMeasure` is false on a locked job (Carson's item 5).
  - `recordInspection` is false on a locked job.
  - `linkPhoto` follows A30's rules.
  - `reportHidden` is for the Owner or an Admin, and for the General contractor on his own assigned job.
  - `setWaste` is for the Owner or an Admin. On Measure the design shows the button to the Owner only.
- **`takeoff.materialsTotal`:** `Money`, present only for a supplier-price reader. It is the sum of the known extended lines; unknown if any line is unknown. The client never adds money.
- **409 `stale_revision` / `already_recorded`:** these carry `details: { changedBy: string, changedAt: string }`, read from the newest audit row, as A28 did.
- **Pitch correction:** `PATCH /sections/:id` takes a `reason` and keeps it in history. Retracting a pitch takes a `reason` as well.
- **Edges and counts:** `POST /projects/:id/measurements/batch` saves the six edge and count values atomically, each with its own supersedes and a shared reason.
- **Structure scope** (out or in, with a reason): this is held. The control is not drawn live, and it is an open item.
