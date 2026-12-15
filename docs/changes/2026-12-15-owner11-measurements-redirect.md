## 2026-12-15: Owner 11, the old Measurements address redirects to the Measure tab

Task record: [docs/tasks/owner11-measurements-redirect.md](../tasks/owner11-no-sample-text.md). Branch `claude/owner11-measurements-redirect`.

Carson, 2026-12-14: every screen reachable for the Owner, no dead ends to the old screens.

### What changed
- **`app/routes/old-measurements-redirect.tsx`** (new; not named `project-measurements`, which the A30 guard keeps gone) and **`app/routes.ts`**: `/projects/:id/measurements`, retired in A30 T5, now answers a redirect to the job's Measure tab, `/projects/:id/measure`, with the query kept. It sits inside the office layout, so a visitor who is not signed in goes to sign-in first, and the Measure tab decides what they see.
- **`tests/unit/owner11-measurements-redirect.test.ts`** (new): the route is in the office layout; the redirect, its status (302), the kept query and the encoded job id.
- **docs/plan/open-items.md**: the A30 line closed.

### Choices made for Carson
- Carson, 2026-12-14: build with the recommended option; he may change it later. A plain temporary (302) redirect, with no "this page moved" notice, so a later change of address is not held in browsers' caches.

### Release freeze
CURRENT_STATE.md records no pilot job between Agreement and Closeout (the pilot window, C9, is still an open decision for Carson; CURRENT_STATE.md:465), so no freeze applies to this route change.

### Checks
- `npx vitest run tests/unit/owner11-measurements-redirect.test.ts tests/unit/a51-inventory.test.ts tests/unit/not-found-page.test.ts tests/unit/shell-links.test.ts`: 4 files, 28 tests passed.
- `npm run typecheck`: passed.
