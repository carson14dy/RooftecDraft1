# owner-open: the Owner's open items, settled with the recommended option

- **Task and approval:** Carson's direction of 2026-12-14 ("for now lets just focus on making the app a private app for just me as the owner ... dont focus on other roles"), item 4: finish features blocked only on his answers with the recommended option; for a legal or money item, the more protective one. Lane started by the coordinator on 2026-12-14. Tier L for the money and legal items (advisor plan gate held; Carson's standing "just do recommended" stands in for the wait for a go), tier M for the rest.
- **Goal:** each Owner open item named in the lane's list is built, kept with a dated reason, or listed with why not.
- **Files:**
  - Decisions: `docs/plan/open-items.md` (dated lines under each item), `docs/changes/2026-12-14-owner-open-decisions.md`, `CURRENT_STATE.md`, pins in `tests/unit/a18-settings.test.ts` and `packages/domain/test/quote.test.ts` (branch `claude/owner-open-decisions`).
  - Fix kinds: `packages/domain/src/reports.ts`, `server/pilot-records.ts`, `docs/spec/data-model.md`, `tests/unit/a48a-reports.test.ts`, `tests/integration/a48a-pilot-records.test.ts` (branch `claude/owner-open-fix-kinds`).
  - Quote out of date: `packages/domain`, `server/quotes.ts`, `app/pages/project/quote/bag.ts`, `public/words/en.json`, `public/words/es.json` and their tests (branch `claude/owner-open-quote-out-of-date`).
- **Items:**

| Item (open-items.md) | Outcome |
|---|---|
| Waste checkbox on the add-section sheet | Already built and closed (Carson, 2026-12-10) |
| Measure correction or rate change after v2 is approved | Built: advisory "out of date" line on the version card |
| Certificate and warranty count (fix log) | Built: they count |
| Purge with a fix line; with a withdrawn fix line | Kept: the fix log is append-only |
| Review results list | Kept: the five figures |
| Stored PRC-1/PRC-2 proposals | Skipped: Sales only |
| Company phone on a receipt | Kept: prints "not set"; a refusal would refuse the payment |
| Unset city or excise licence | Not changed: the agreement gate stays; open for Carson with counsel |
| Unknown cancellation clock | Kept: the protective wording |
| Late cancellation notice | Not changed: cancellation rights stay; open for counsel |
| Typed final price with extras | Kept: extras are refused on a typed price |
| $0.00 pitch add-on | Kept: refused; pins added |
| Overhead in margin | Kept: overhead off, unknown while PRC-5 is unset |
| Accrual CPA export | Not built: needs the CPA's rules |
| Supplier invoice as job cost; credit memo refusing a change | Kept: the recorded recommendations |

- **Effort:** not measured.
- **Checks and defects:** listed in each change note; CI on each pull request is the record for the database tests. Exit lines: none of the rev 17 exit lines is touched (not run).
- **Wall clock:** not measured.
- **Provider wait and user wait:** not measured; no user wait (Carson's standing instruction).
- **Cost:** $0 in services; model usage not measured.
