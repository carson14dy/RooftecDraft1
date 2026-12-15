## 2026-12-15: Fix, quoting a studio-confirmed roof answered 500

Task record: [docs/tasks/fix-studio-quote-snapshot.md](../tasks/fix-studio-quote-snapshot.md). Branch `claude/fix-studio-quote-snapshot`. Pull request 277 carries the identical change and depends on this one.

### The bug
`POST /quote-versions` answered 500 when a section's roof area came from a Roof Layer Studio confirm. `server/measurements.ts` puts `roofWholeRoofStudio: true` on the section input, and the strict snapshot check in `packages/domain/src/canonical.ts` refused that key ("unexpected key"). The flag drives the whole-roof double-count warning (`packages/domain/src/draft.ts`), so the snapshot keeps it.

### The fix
`roofWholeRoofStudio: bool` is now an optional key of the snapshot's section. A snapshot without the key canonicalises and hashes exactly as before (pinned in a test). A non-boolean value is refused.

### Scope
- `packages/domain/src/canonical.ts`: one optional key.
- Tests: `packages/domain/test/section-studio-key.test.ts` and `tests/integration/studio-quote-snapshot.test.ts` (studio import and confirm, prepare, approve, agreement prepare and execute through the real routes; it answered 500 at prepare before the fix).
- No migration, no constants, no product rule, no golden value changed.

### Decision
Carson, 2026-12-15: build with the recommended option; he may change it later.

### Checks
See the task record. `npx vitest run packages/domain`, the new integration test, `npm run typecheck`, `npm test` and `npm run secrets:check` pass.
