---
publish: false
type: session
project: Rooftec
date: 2026-12-13
tier: L
status: in review (PR 200 open)
---
# 2026-12-13 A38 Customer link page

**Who:** coordinator (tier L: plan gate, done gate, decisions and acceptance). Agents: Explore x2, builder x2 (server and page, in parallel), checker, reviewer x2, fixer x2, scribe. Advisor gates: plan gate (held for four checks) and done gate (held once). Pull request 200 (`claude/a38-customer-link-page`) is open; its merge state is (unchecked) at write time.
**What:** The Customer link page now renders on live data:
- `/l` renders the ported Customer-Link board outside every layout (`app/routes/customer-link.tsx`, `app/pages/customer-link/*`);
- the old `app/routes/link.tsx` is retired, with its logic kept;
- on an invoice link, the server adds `invoice: {dueNowCents, payee}` (`server/public-links.ts`), read from the link's own stored payment_document row.
The pay card shows the amount due and "Pay by check to {company name}".
**When:** 2026-12-13, branch `claude/a38-customer-link-page`. Decisions dated 2026-12-12 in `docs/changes/2026-12-12-A38.md`. Recent commits: `git log --oneline -5` in the app repo (unchecked at write time; this note ran no git command).
**Where:** repo RooftecDraft1, branch above. Files and folders: `app/routes/customer-link.tsx`, `app/routes/link.tsx` (retired), `app/pages/customer-link/*`, `app/styles/live.css` (touch targets), `server/public-links.ts`, and the bundle-test exemption for the board's literal.
**Why:** the mission A38 goal in the plan: a customer can open a job link and read, sign and pay on the real board, not a static copy.
**How:** tier L loop: plan gate, two builders in parallel (server, page), checker, reviewer, fixer, second review round with a second reviewer and fixer. Checks run locally:
- `npm run typecheck`: pass;
- `npm test`: 5,633 unit tests pass;
- `words:check`, `port:check`, `secrets:check`, `licenses:check`, `constants:check`, build and client-bundle: pass;
- `npm run test:integration`: 62 tests pass;
- `npm run test:e2e`: 15 Playwright tests pass;
- CI on pull request 200: (unchecked at write time).

Verify again: `npm run typecheck && npm test`; then `npm run test:integration` and `npm run test:e2e` with `TEST_DATABASE_URL`, `DATABASE_URL` and `BETTER_AUTH_SECRET` set, on a fresh database.

The screen's done gate is not met, so the A38 row in the plan stays open.

**Decisions (coordinator lane, dated 2026-12-12; made by agents, not yet Carson's):**
- The pay card omits the design's no-fee sentence, because no draft holds it. Proposed by the coordinator (recommended option).
- One narrow bundle-test exemption for the board's "Pay now (bank or card)" literal. Proposed by the coordinator (recommended option).
- Simulated typed-name signing is kept under the board. Proposed by the coordinator (recommended option).
- Regions without data (Questions card, How to accept, rep link) are off. Proposed by the coordinator (recommended option).
- 48 px touch targets in `live.css` replace the design's 44 px. Proposed by the coordinator (recommended option).

**Decisions for Carson's yes:**
- None recorded as Carson's own choice in the sources. The five decisions above wait for his yes.

**Open for Carson:**
- The simulated signing form, before counsel review.
- The full e-records consent card.
- The payee: company name or LLC legal name.
- The hidden Questions card.
- A staff preview of the page.
- The pay-literal bundle-test exemption.

**Next (open items):**
- The documents lane: A33b3.
- The A38 screen done gate, once the open items above are settled; then the A38 row can close.

**Record:** change note `docs/changes/2026-12-12-A38.md`. Vault unreachable at write time (`../dyt-brain` not present, and no `09 Playbooks/Note standard.md` found on this machine), so this note is parked in the repo inbox, mirroring the newest inbox note's format. Finish steps skipped. Not committed.
