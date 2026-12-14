## 2026-12-14: owner-open, the certificate and the warranty count as paperwork-fix kinds

Scope: Carson's direction of 2026-12-14 (the app is his alone for now; features blocked only on his answers are built with the recommended option). Open item "Certificate and warranty (Carson)" (`docs/plan/open-items.md`, A48a part 2).

- `packages/domain/src/reports.ts`: `SIGNED_DOCUMENT_KINDS` adds `certificate` and `warranty`, the kinds the job's document list gives the completion certificate and the warranty. The fix route (`server/pilot-records.ts`) takes them and names them in its refusal; the Reports fix sheet offers them, because it filters the job's documents by the same list.
- `docs/spec/data-model.md`: the `paperwork_fix` line names the two kinds with the dated line.
- No migration: `paperwork_fix.document_kind` is checked by the route only (migration 170 checks its length).

Decisions:

- Carson, 2026-12-14: build with the recommended option; he may change it later. The certificate and the warranty count: they are papers Rooftec stores and hands to the customer, so a fix to them is paperwork time the exit review should see.

Checks:

- `npm run typecheck`: passed.
- `npx vitest run tests/unit/a48a-reports.test.ts tests/unit/reports-values.test.ts`: 128 passed (the two tests that pinned the old list now pin the new one).
- `tests/integration/a48a-pilot-records.test.ts`: the job now carries a completion certificate and a warranty (seeded as the A32 document test seeds them), and the "every signed kind" test lists them. No local database; CI's PostgreSQL shards are the record.
- No golden fixture value and no constants.md value changed.
