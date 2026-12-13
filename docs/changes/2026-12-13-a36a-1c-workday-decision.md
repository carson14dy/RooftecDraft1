## 2026-12-13: A36a-1c, the Owner's accept and return of a proposed work day

Task record: [docs/tasks/A36a-1c-workday-decision.md](../tasks/A36a-1c-workday-decision.md). Branch `claude/a36a-1c-workday-decision`, made on the A36a-1b re-pin (PR 208), since merged into main; PR 210. Commits `3373eaf8` and `1cee9f9a`. Closes open item (a) of [A36a-1](../tasks/A36a-1-screen.md).

### What changed
- The Payments "Work days and lien deadline" card (Owner/Admin only) shows an open work-day proposal from the General contractor: "Proposed by the General contractor on {date}: {day}", the note, and the re-pinned rule sentence.
- Accept posts `POST /api/work-day-proposals/:id/decision` with `{decision:"accepted"}`.
- Return opens the K6 reason dialog (reason required, at most 500 characters) and posts `{decision:"returned", reason}`.
- One idempotency key per intent. Offline and busy guards. A refusal shows the server's sentence; a 409 reloads the page.
- After a decision the page reads again, so the lien line follows the accepted day.
- Production's Owner gets the "Accept or return on Payments" link back, and the interim notice word is removed.

### Review
- Round 1: pass. Nits: other roles see no proposal line (consistent with the live page); no visible busy state on Accept; the end-to-end company's lien rule is unset, so the deadline stays unknown while the last work day moves; the close label was reworded in `1cee9f9a`.

### Checks (as reported by the coordinator)
- Typecheck: clean.
- `npx vitest run tests/unit`: 255 files, 4,708 tests passed. New: `tests/unit/a36a-1c-payments-proposal.test.ts`, 11 tests.
- `npm run words:check`: 7,302 keys. `npm run port:check`: 131 files.
- End-to-end `a36a-1-production` and `a34c-payments`: 22 passed locally.

### Not touched
No migration. No server file. No rev 17 exit line.

### Open items
See the task record: the lien deadline after Accept is proved through the last work day, not a known deadline; the nits above.

### Verify again
`npm run typecheck`, `npx vitest run tests/unit`, `npm run words:check`, `npm run port:check`, then `npx playwright test tests/e2e/a36a-1-production.spec.ts tests/e2e/a34c-payments.spec.ts` with `BETTER_AUTH_URL=http://127.0.0.1:3100` and `DATABASE_URL` set.
