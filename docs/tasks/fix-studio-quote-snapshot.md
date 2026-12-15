# Task record: fix, studio-confirmed roof quote snapshot

This is the G7 record. It holds measured values only; anything not measured says so.

| Field | Value |
|---|---|
| Task | Quoting a roof whose area came from a studio confirm answered 500. Accept `roofWholeRoofStudio` in the quote snapshot's section. |
| Approved | Carson DeYoung, 2026-12-15 (build with the recommended option; he may change it later). |
| Goal and files | Goal: the snapshot check keeps the flag. Files: `packages/domain/src/canonical.ts`, `packages/domain/test/section-studio-key.test.ts`, `tests/integration/studio-quote-snapshot.test.ts`, the change note. |
| Effort | Not measured |
| Wall clock | Not measured |
| Provider wait, user wait | Not measured |
| Cost | $0 new spend |

## Checks and defects
- Red first: with the fix removed, the integration test fails at prepare with 500 `server_error`; the domain test fails with `snapshot.sections[0].roofWholeRoofStudio: unexpected key`.
- Green: `npx vitest run packages/domain` 63 files passed (1255 tests, 1 todo); the new integration test 1 passed (PostgreSQL with PostGIS, local); `npm run typecheck` clean; `npm test` 357 files passed, 6387 tests passed (1 expected fail, 5 skipped, 1 todo); `npm run secrets:check` no credentials found.
- The SHA-256 of an existing snapshot's canonical text is pinned unchanged (`2863dfab...8a33`).
- Defects: none beyond the bug.

## Exit lines
Not run: no rev 17 exit line is touched.
