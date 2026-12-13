---
publish: false
type: session
project: Rooftec
date: 2026-12-13
tier: L
status: shipped
---
# 2026-12-13 A36a-1c, the Owner's accept and return of a proposed work day

**Who:** coordinator (tier L); builder, fixer and reviewer rounds (named in the summary; exact list unchecked). Advisor gates: unchecked. Scribe: this note.
**What:** The Payments "Work days and lien deadline" card (Owner/Admin only) shows an open work-day proposal from the General contractor. The Owner or an Admin accepts it, or returns it with a reason (required, at most 500 characters). The lien line follows the accepted day. Production links to Payments for the decision.
**When:** 2026-12-13, about 11:08 to 11:35 UTC (as reported). Branch `claude/a36a-1c-workday-decision`, stacked on the A36a-1b re-pin (PR 208). Commits `3373eaf8`, `1cee9f9a`.
**Where:** repo RooftecDraft1. Files: `app/pages/project/payments/` (Payments.tsx, bag.ts, data.ts, proposal.ts, ui.ts), `app/pages/project/production/bag.ts`, `public/words/en.json` and `es.json`, and the tests named in the task record. No server file, no migration.
**Why:** A36a-1's open item (a). The lien deadline must move when the Owner accepts a work day, and the Owner needed a way to decide it.
**How:** Reported checks: typecheck clean; unit 4,708 passed (255 files); words:check 7,302 keys; port:check 131 files; end-to-end `a36a-1-production` and `a34c-payments` 22 passed locally. Review round 1: pass. Verify again: `npm run typecheck`, `npx vitest run tests/unit`, then `npx playwright test tests/e2e/a36a-1-production.spec.ts tests/e2e/a34c-payments.spec.ts` with `BETTER_AUTH_URL=http://127.0.0.1:3100` and `DATABASE_URL` set. Record: [docs/tasks/A36a-1c-workday-decision.md](../../tasks/A36a-1c-workday-decision.md).

## Decisions for Carson's yes
- The proposal line names the role ("the General contractor") rather than a person, because the read has no proposer name. Proposed by the builder (unchecked). Reason: no name field in the read.

## Next
- The lien deadline after Accept is proved through the last work day, not a known deadline (the end-to-end company has no lien rule set).
- Nits: no visible busy state on Accept; other roles see no proposal line.
- Finish steps (vault link, CHANGELOG, check-publish, brain build) skipped: the vault is not reachable at `../dyt-brain`.
