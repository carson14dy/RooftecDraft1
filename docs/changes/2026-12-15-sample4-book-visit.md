## 2026-12-15: Sample 4, the Lead page books, reschedules and cancels the visit

Branch `claude/sample4-book-visit`. Found by lane sample 4 walking the Owner's job flow (Missoula company): on `/projects/:id/lead`, "Book visit", "Reschedule…" and "Cancel visit…" answered "This sheet is not built yet. Nothing was changed."

### Scope
- `app/pages/project/lead/visit-sheet.ts` (pure) and `VisitSheet.tsx` (drawing): one hand-written kit dialog for the three actions. `Lead.tsx` opens it from `bookVisit`, `rescheduleVisit` and `cancelVisit`; Text and Do not contact still say the sheet is not built.
- The writes are the existing `writes.ts` ones (`bookVisit`, `rescheduleVisit`, `cancelVisit`), still gated by `may.bookVisit` and refused while the Owner views as someone else. No server change.
- The day and time are one `datetime-local` field read in the job's time zone (`i.timeZone`: a Missoula job is Mountain, never assumed Central), and the label names the zone ("Day and time, Mountain"). A time the clocks skip (spring forward) is refused.
- Cancel needs a reason (500 characters at most). A refusal shows the server's sentence and keeps the sheet open; a stale revision shows the stale alert with Reload latest and Keep my text, as the other page sheets do.
- Sixteen new `app.` word rows in `public/words/en.json` and `es.json`.
- `tests/unit/sample4-book-visit.test.ts`.

### Decisions
- Deviation, 2026-12-15 (builder, for Carson to confirm): the design has no sheet for booking, rescheduling or cancelling a visit, so these are hand-written from the kit's dialog classes (`sh-modal`, `sh-dlg kit-dlg`, `sv-lab`, `sv-fld`, `sh-acts`), as the log-call sheet's host is. A design sheet, if Carson draws one, replaces it.
- Open: the visit has no end time field and no visit kind (G9 stays held); a reschedule sends the start only.

### Checks
`npm run typecheck`, `npx vitest run tests/unit/sample4-book-visit.test.ts`, `npm test`, `npm run words:check`, `npm run secrets:check`.
