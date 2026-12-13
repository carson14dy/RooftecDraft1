## 2026-12-13: A36a-2 screen, the Production page's permit and site cards

Brief: [docs/briefs/a36a-2-permit-site.md](../briefs/a36a-2-permit-site.md). Task record: [docs/tasks/A36a-2-screen.md](../tasks/A36a-2-screen.md). PR 212. Branch `claude/a36a-2-permit-site`. Builds on A36a-1 (PR 206) and the A36a-1 reads (PR 204). No server change.

### What changed
- The Production page's permit card shows the head permit record from `GET /permit`, in the server's words.
- The fee line shows only when the read carries it. It never shows to the Project manager, and Sales sees it only with "Sees internal costs".
- Permit record (PG77): Owner/Admin record the permit. The General contractor records it on a job he may write (Permit record Full plus the count rule). The save carries the stored inspections, photo and files, and `expectedCurrentPermitId`.
- A moved permit (409) closes the sheet and shows the server's sentence.
- A save by a role whose read lacks the fee is blocked, so a stored fee is never erased.
- "No permit needed": Owner/Admin only, with a reason of 1 to 500 characters.
- The City lookup runs only when a person presses it, then "Use these". Nothing calls the City on a timer or on page load.
- "Check all open permits" (PGCA) is offered to permit.record holders. The server limits it to open jobs with a permit number; the General contractor gets his own jobs only.
- Inspections recorded from the sheet are stored as a neutral "Inspection" with a fixed-form note ("requested <day>; window <text>"). The note is worded in the viewer's language on read, so the stored text does not depend on the viewer's language.
- Site card: shows the head install entry's latest review from the readiness read. No new read is made. It shows "not read" without `readiness.read`.
- Site reviews are recorded through the board's kit sheet P-79 and `POST /site-reviews`.
- "Reviewed by" names the viewer only for the viewer's own review. The read carries no names.
- Left as notices: the permit's file attach (no upload route fits) and the City's search button (no verified address).

### Review
- Round 1: pass. One SHOULD-FIX fixed (stored text no longer depends on the viewer's language). Three NITs fixed.
- Round 2: one BLOCKER fixed. Inspections recorded from the sheet were stored as "Final".
- Round 3: pass. Two NITs fixed (an unused helper removed; the note's window may span lines).

### Checks (measured)
- Typecheck: clean.
- `npx vitest run tests/unit`: 4,767 tests passed, 258 files. The new file `tests/unit/a36a-2-permit-site.test.ts` has 48 tests.
- `npm run words:check`: 7,380 keys in each language.
- `npm run port:check`: 131 generated files match.
- End-to-end `tests/e2e/a36a-1-production.spec.ts` and `tests/e2e/a36a-2-permit-site.spec.ts`: 17 passed locally. The City lookup runs against a stored synthetic `city_permit` row, and the test asserts that no live City call is made.
- CI on the final head: see PR 212. Not checked by the scribe (unchecked).

### Not touched
No migration. No server file. No file under `app/` outside the Production page, and no test outside the two e2e and unit files named above. No rev 17 exit line. No pinned design file changed.

### Open items
See the task record: the synthetic `city_permit` row the e2e inserts is not cleaned up; "Use all" over more than 200 changed jobs returns 400 (server cap); an absent issued day reads "not entered" while absent applied and finaled print nothing; the Spanish wording of the new sentences needs a native check; Carson's carried questions (the pre-start amount, the ask-to-move reading, the readiness notice's recipients).

### Verify again
`npm run typecheck`, `npx vitest run tests/unit`, `npm run words:check`, `npm run port:check`, then `npx playwright test tests/e2e/a36a-1-production.spec.ts tests/e2e/a36a-2-permit-site.spec.ts` with `BETTER_AUTH_URL=http://127.0.0.1:3100` and `DATABASE_URL` set.
