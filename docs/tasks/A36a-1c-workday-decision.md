# Task record: A36a-1c, the Owner's accept and return of a proposed work day

This is the G7 record. Only measured values appear; anything not measured says so. Check results are as reported by the coordinator; the scribe did not re-run them.

| Field | Value |
|---|---|
| Task | A36a-1c: the Payments "Work days and lien deadline" card (Owner/Admin only) shows an open work-day proposal from the General contractor, and the Owner or an Admin accepts it or returns it with a reason. Closes open item (a) of [A36a-1](A36a-1-screen.md). |
| Approved | Carson DeYoung: working through the plan's tasks in order (2026-11-06); coordinator queued it (2026-12-13). |
| Tier | L (the lien clock). |
| Goal | The Owner can decide a proposed work day on Payments, so the lien deadline follows the accepted day. Production links to Payments for the decision. |
| Branch | `claude/a36a-1c-workday-decision`, made on the A36a-1b re-pin (PR 208, since merged), with main merged in; PR 210. |
| PR | Not recorded (unchecked). |
| Commits | `3373eaf8` A36a-1c: the Owner or an Admin accepts or returns a proposed work day on Payments; Production links there. `1cee9f9a` A36a-1c: the return sheet's close label reads plainly in both languages. |
| Files | `app/pages/project/payments/Payments.tsx`, `bag.ts`, `data.ts`, `proposal.ts` (new), `ui.ts`; `app/pages/project/production/bag.ts`; `public/words/en.json` and `es.json`; `tests/e2e/a36a-1-production.spec.ts`; `tests/unit/a34c-payments-data.test.ts`; `tests/unit/a36a-1-production-bag.test.ts`; `tests/unit/a36a-1c-payments-proposal.test.ts` (new, 11 tests); `tests/unit/port-isolation.test.ts`. Per git, 13 files, 404 insertions, 29 deletions, against `a8f9752b`. |
| Migration | None. No server file changed. |
| Behavior | Proposal line: "Proposed by the General contractor on {date}: {day}", the note, and the re-pinned rule sentence. Accept posts `POST /api/work-day-proposals/:id/decision` with `{decision:"accepted"}`. Return opens the K6 reason dialog (reason required, at most 500 characters) and posts `{decision:"returned", reason}`. One idempotency key per intent. Offline and busy guards. A refusal shows the server's sentence; a 409 reloads the page. After a decision the page reads again, so the lien line follows the accepted day. The read carries no proposer name, so the line names the role. Other roles see no proposal line, as on the live page. |
| Effort | Not measured |
| Wall clock | About 11:08 to 11:35 UTC on 2026-12-13 (as reported). |
| Provider wait, user wait | Not measured |
| Cost | $0 |

## Agents and gates
- Builder and fixer rounds, reviewer (round 1), scribe. Exact agent list: unchecked.
- Advisor gates: unchecked.

## Review
- Round 1: pass. Nits, not fixed here (recorded as the reviewer's): other roles see no proposal line, consistent with the live page; no visible busy state on Accept; the end-to-end company's lien rule is unset, so the deadline stays unknown while the last work day moves; the close label was reworded (fixed in `1cee9f9a`).

## Checks (as reported by the coordinator)
- Typecheck: clean.
- `npx vitest run tests/unit`: 255 files, 4,708 tests passed (including the new 11 in `tests/unit/a36a-1c-payments-proposal.test.ts`).
- `npm run words:check`: 7,302 keys.
- `npm run port:check`: 131 files match.
- End-to-end `tests/e2e/a36a-1-production.spec.ts` and `tests/e2e/a34c-payments.spec.ts`: 22 passed locally. Covered: the Owner follows the link and accepts, and the proposal line goes; an empty return is refused; a return with a reason lands as returned.
- CI on the PR: not measured.

## Exit lines
None touched.

## Open items
- The lien deadline moving after Accept is proved through the last work day, not through a known deadline. The end-to-end company has no lien rule set, so the deadline stays unknown there.
- Carson to confirm the nits above are acceptable for the pilot (no visible busy state on Accept; other roles see no proposal line).

## Decisions for Carson's yes
- The proposal line names the role ("the General contractor") instead of a person, because the read has no proposer name. Proposed by: the builder (unchecked). Reason: the read has no name field.
