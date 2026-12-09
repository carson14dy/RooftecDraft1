# Parked: Sales PRC-1/PRC-2 rate proposals (A43)

Deferred on 2026-12-09 (coordinator, Owner first): Rooftec is a single-user app for now. A18's refusal of Sales on company base rates stands.

To resume:
1. Move `056_rate_proposals.sql` to `db/migrations/` under the next free number in the lane's block.
2. Add `rate_proposal` to `TABLES` in `server/export.ts` and to the table list in `tests/integration/t9-export-restore.test.ts`.
3. Add `rate_proposal_guard()` to `tests/integration/table-guard.test.ts`.
4. Restore the test from `rate-proposals-test.txt`, then write the routes. A proposal never prices anything until the Owner or an Admin accepts it, and acceptance is audited (plan:413, :1779, :2309, W23 :1946).
