---
publish: false
type: session
project: Rooftec
date: 2026-12-13
tier: L
status: in review (PR 202 open)
---
# 2026-12-13 A33b3 Spanish agreement papers

**Who:** coordinator (tier L: plan gate, done gate, decisions and acceptance). Agents: Explore x1, builder x1 (stopped once on the notice size), fixer x4, reviewer x2. Advisor gates: plan gate (held) and done gate (held). The plan gate covered: PR 199 is not this lane's; refusals keyed on the paper; the refusal sentence; English literals; routes. The done gate covered: the A34b collision, checked by trial merge; the customer page message; the office screen; a re-review; Spanish provenance. Pull request 202 (`claude/a33b3`) is open; its merge state is (unchecked) at write time.
**What:**
- The notice and contract builders take the language of the paper (`packages/domain/agreement-words.ts` new, `agreement-notice.ts`, `agreement-contract.ts`).
- Spanish notices print at 10 pt bold, the statutory minimum, so each form page fits one page.
- Prepare and preview print the Spanish paper.
- Execute and every agreement send (queue, approve, hand-over, link sign) are refused with `spanish_wording_not_lawyer_approved` when the paper is Spanish or the sale is Spanish. A sales talk not in English never makes an English paper the paper of record (A33a).
- Money papers keep `spanish_papers_not_built` (A34b).
- The A38 customer page shows a customer sentence on a held sign.
- No migration.

**When:** 2026-12-13, branch `claude/a33b3`, pull request 202. Commit list: `git log --oneline -5` in the app repo (unchecked at write time; this note ran no git command).
**Where:** repo RooftecDraft1, branch above. Files and folders touched: `packages/domain/agreement-words.ts` (new), `packages/domain/agreement-notice.ts`, `packages/domain/agreement-contract.ts`, and the prepare, preview, execute and send routes and their screens (exact paths: unchecked).
**Why:** the mission A33b3 goal in the plan (unchecked; the coordinator's summary names the mission and not its goal).
**How:** tier L loop: plan gate, builder, checker, fixer rounds, reviewer rounds, done gate. The coordinator corrected one decision mid-build: the first dated line released an English paper on a job switched to Spanish. The fix is the refusal above. Checks run (results as reported by the coordinator):
- unit tests: 5,682 pass;
- integration tests: 71 and 99 pass;
- e2e t13: 8 of 8 pass;
- trial merge with PR 199: 48 of 48 pass.

Verify again: `npm run typecheck && npm test`; then `npm run test:integration` and `npm run test:e2e` with `TEST_DATABASE_URL`, `DATABASE_URL` and `BETTER_AUTH_SECRET` set, on a fresh database.

**Decisions for Carson's yes:**
- A Spanish paper and a Spanish sale are refused at execute and at every send until counsel approves the wording. Reason: the spanish_wording hold is a legal-wording gate. Proposed by the coordinator.
- Spanish notices print at 10 pt bold, the statutory minimum, so they fit one page per form page. Proposed by the builder, accepted by the coordinator.
- The Spanish notice footer has no licence line. Proposed by the builder (unchecked).

**Open for Carson:**
- Sending a Spanish practice copy.
- Translations of the English labels left on Spanish papers, and the composed Spanish strings (unchecked by counsel).
- The Spanish notice footer without a licence line.
- The 10 pt Spanish notice.
- Counsel's approval of the Spanish wording releases the hold.

**Next (open items):**
- Merge pull request 202 once CI is green on its head (unchecked).
- Counsel review of the Spanish wording; the hold lifts on approval.
- A34b (money papers) stays blocked by `spanish_papers_not_built`.

**Record:** Vault unreachable at write time (`/home/user/dyt-brain` not present), so this note is parked in the repo inbox, mirroring the A38 inbox note's format. Finish steps skipped. Not committed.
