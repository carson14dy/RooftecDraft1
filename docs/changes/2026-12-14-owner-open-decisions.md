## 2026-12-14: owner-open, decisions for the Owner's open items

Scope: Carson's direction of 2026-12-14: "for now lets just focus on making the app a private app for just me as the owner with the ability to access and do everything ... dont focus on other roles". Open items that block an Owner feature are settled with the recommended option; for a legal or money item, the more protective option. Each decision is dated under its item in `docs/plan/open-items.md`. Task record: [docs/tasks/owner-open.md](../tasks/owner-open.md).

Decisions (Carson, 2026-12-14: build with the recommended option; he may change it later), each the behaviour the code already has unless "built" is said:

- **Typed final price with extras (D1):** a typed final price is the whole price; extras are refused on it (PRC-4). Pinned by `packages/domain/test/quote.test.ts`.
- **Pitch add-on typed as $0.00 (D1):** refused. Pins added: `tests/unit/a18-settings.test.ts` (PRC-3 "0" and "0.00") and `packages/domain/test/quote.test.ts` (a LAB-7 add-on of $0.00).
- **Review results (A48a):** the five figures stand.
- **Overhead in margin (A48a):** overhead comes off the margin; unknown while PRC-5 is unset.
- **Purge with a fix line, and with a withdrawn fix line (A48a part 2):** a job with any fix line, withdrawn or not, is never deleted for good: the fix log is append-only.
- **Company phone at receipt time (A34b):** the receipt prints "not set"; it never refuses, because a refusal would refuse the payment record made in the same transaction.
- **Unknown cancellation clock (A34b):** the paper keeps "does not end your right to cancel".
- **Supplier invoice as job cost (A35b):** no automatic cover (the recorded recommendation).
- **Credit memo refusing a change order (A12b):** the refusal stays until the CPA reviews billing (the recorded recommendation).

Not changed, and still open:

- **Licence numbers at preparation (A33b1):** blocking preparation would change the agreement gate, which Carson's direction keeps exactly as it is. For Carson with counsel.
- **A cancellation notice after both windows (C3):** recorded as the customer's cancellation, with its timeliness shown per window; whether to refuse a late notice is for counsel.
- **Accrual CPA export (A48a):** not built; it needs the CPA's rules. The cash ledger stays.

Skipped (serves another role only): the parked Sales proposal flow for PRC-1 and PRC-2.

Built in their own pull requests the same day: the certificate and the warranty as paperwork-fix kinds ([note](2026-12-14-owner-open-fix-kinds.md)); a quote version's "out of date" line after a measure or price change ([note](2026-12-14-owner-open-quote-out-of-date.md)).

Checks:

- `npx vitest run tests/unit/a18-settings.test.ts packages/domain/test/quote.test.ts -t "LAB-7 add-on of|custom price is positive"`: 2 passed.
- No golden fixture value and no constants.md value changed.
