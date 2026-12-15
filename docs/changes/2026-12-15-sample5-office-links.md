## 2026-12-15: Sample 5, the project tabs keep the office's links (Pipeline, Suppliers, Settings)

Branch `claude/sample5-office-links`. Found by the sample 5 walk of the back half ([record](../tasks/sample5-walk.md), issue 9).

### Scope
- On the Agreement, Closeout, Materials, Measure, Payments, Production and Quote tabs, design links had no address (an `<a>` with no `href`): the breadcrumb's "Pipeline" on all seven, Materials' "Suppliers…" and Closeout's "Set it in Settings" (the labor warranty years). The Overview's were fine.
- Cause: the office layout hands its pages `{ bag, m, …openers }` (`app/shell/office-context.ts`, `app/routes/_office.tsx`), but those seven routes read the whole context with `useOutletContext<Bag>()` as if it were the bag. Each page keeps only the shell's keys from it (`sh…`, `kitAnch`, `$link`), so none were found and `$link`, which turns a design link into an app address, was missing.
- `app/routes/project-{agreement,closeout,materials,measure,payments,production,quote}.tsx`: each takes the bag through `useOffice()`, as the Overview does. One line each, no page or bag change.
- `tests/unit/sample5-office-context.test.ts`: new; no route reads the outlet context as a bag, and every project tab route takes `bag` through `useOffice()`.

- CI follow-up: the five tabs that announce a save in the shell's toast (Agreement, Closeout, Materials, Payments, Production) reached the popup manager as `office.m.toast`, which worked only while `office` was the whole context; with the bag passed, every save notice ("Purchase recorded.", "Physical work complete. …") stopped showing (eight end-to-end specs). Each of those routes now passes `toast={m.toast}` from `useOffice()` beside the bag, and the pages read that prop; no page casts its bag to reach the manager. The guard test covers both.

### Decisions
- None needed: a wiring fault, no rule or value changes. Measure, Quote and Agreement are front-half tabs (sample 4's walk); the one cause is fixed in all seven at once.

### Checks
- `npx vitest run tests/unit`: 294 files passed (5141 tests, 1 expected fail, 5 skipped). `npm run typecheck`: passed.
- After the CI follow-up: `npx playwright test` on a33c-agreement, a33d-agreement, a35a-materials, a36a-1-production, a36a-2-permit-site, a36b-change-orders, a36b-hidden-apply and a37-closeout (local build, PostGIS): 58 passed. The guard test and the four page bag tests: 136 passed.
- Local production build with PostGIS, owner-only on: every `a` on the Overview, Agreement, Materials, Production, Closeout and Payments tabs of a recorded-rules job and a Missoula job has an `href`; no page error.
