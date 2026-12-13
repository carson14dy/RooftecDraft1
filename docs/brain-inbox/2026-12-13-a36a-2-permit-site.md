---
publish: false
type: session
project: Rooftec
date: 2026-12-13
tier: L
status: shipped
---
# 2026-12-13 A36a-2 permit and site cards

Vault status: DYT Brain was not reachable from this session (`../dyt-brain` missing), so this note was saved here. Its Finish steps (links, CHANGELOG line, check-publish, brain_build) were skipped. Move this note to `00 Inbox` when the vault is back.

**Who:** builder, fixers and reviewers (three review rounds), scribe. Advisor gates: the plan gate was decided by the coordinator because the advisor tool was unavailable; the done gate is for the coordinator (see PR 212).

**What:** The Production page's permit card and site card work on real data. The permit card shows the head permit record in the server's words, the fee line by role, the record form (Owner/Admin, and the General contractor on a job he may write), "No permit needed" (Owner/Admin only, with a reason), the City lookup on a person's press only, and "check all open permits" for permit.record holders. The site card shows the head install entry's latest review from the readiness read and records site reviews.

**When:** Branch `claude/a36a-2-permit-site`, PR 212. Commits, newest first: `ab4c8a0e` (review round 3 nits), `00427318` (round 2: inspections stored as a neutral Inspection, not Final), `a9faaa07` (round 1), `635c0c34` (the permit and site cards), `352bcbaf` (the brief and plan gate). About 11:52 to 12:45 UTC.

**Where:** Repo `/home/user/RooftecDraft1`, branch `claude/a36a-2-permit-site`. Files: `app/pages/project/production/` (Production.tsx, bag.ts, data.ts, save.ts, ui.ts, new permit-bag.ts and permit-save.ts); `public/words/en.json` and `es.json`; `tests/unit/a36a-2-permit-site.test.ts` (new), and two A36a-1 unit tests; `tests/e2e/a36a-2-permit-site.spec.ts` (new) and `tests/e2e/addresses.ts`. No server change, no migration.

**Why:** The plan's A36a-2 part: finish the Production page with the permit and site cards, so the permit clock and the install review show where the crew and the Owner work.

**How:**
- Typecheck: clean.
- `npx vitest run tests/unit`: 4,767 passed, 258 files (new file: 48 tests).
- `npm run words:check`: 7,380 keys per language. `npm run port:check`: 131 files match.
- Playwright: `a36a-1-production` and `a36a-2-permit-site`, 17 passed locally. The City lookup runs against a stored synthetic `city_permit` row, and the test asserts that no live City call happens.
- CI on the final head: see PR 212 (not checked by the scribe).
- Verify again: `npm run typecheck`; `npx vitest run tests/unit`; `npm run words:check`; `npm run port:check`; `npx playwright test tests/e2e/a36a-1-production.spec.ts tests/e2e/a36a-2-permit-site.spec.ts` with `BETTER_AUTH_URL=http://127.0.0.1:3100` and `DATABASE_URL` set.
- Cost: $0.

## Decisions for Carson's yes
- The fee line is hidden from the Project manager and shown to Sales only with "Sees internal costs". Proposed in the brief.
- A save by a role whose read lacks the fee is blocked, so a stored fee is never erased. Proposed in the brief.
- Inspections recorded from the sheet are stored as a neutral "Inspection" with a fixed-form note; the note is worded in the viewer's language on read. Proposed by the review (round 1 and round 2).
- "Reviewed by" names the viewer only for their own review, because the read carries no names. Proposed by the builder.
- The permit's file attach and the City's search button stay as notices. Proposed by the builder: no upload route fits, and there is no verified address.

## Next
- Carson's yes on the choices above.
- Open items: the synthetic `city_permit` row the e2e inserts is not cleaned up (global table, test databases only); "Use all" over more than 200 changed jobs returns 400 (server cap); an absent issued day reads "not entered" while absent applied and finaled print nothing; the Spanish wording needs a native check.
- Carson's carried questions: the pre-start amount (plan vs A15); whether "ask to move" means the General contractor's work-day proposal; who receives the readiness notice.
- Merge PR 212 after CI is green on the final head.
- Related: [[A36a-1 Production screen]], [[A36a-1c work-day decision]] (inbox notes; links resolve when the vault is back).
