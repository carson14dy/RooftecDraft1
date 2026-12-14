# owner-map part 2: retire the old office map `/map`

- **Task and approval:** started by the coordinator for Carson on 2026-12-14 (Carson, 2026-12-14: a private app for the Owner; no dead ends to the old Cream screens). Standing approval of 2026-11-06.
- **Tier:** M (route and old-file deletes, one link fallback, test re-points; no schema, auth, money or infra). Mission loop: Explore recon, builder, reviewer, fixer, coordinator checks.
- **Goal:** no address opens the old Cream map; its panels with no other user are deleted; its behaviour tests run on `/maps` and `/canvass`.
- **Files:** see the [change note](../changes/2026-12-14-owner-map-retire.md).
- **Effort:** not measured.
- **Exit lines:** none touched.
- **Wall clock:** not measured.
- **Provider wait and user wait:** not measured; no user wait.
- **Cost:** $0 (no paid service).

## Checks
Local, 2026-12-14, after merging part 1 and main:
- `npm run typecheck`: exit 0.
- `npm test`: 320 files passed, 1 skipped; 6103 tests passed.
- `npm run words:check`: 7814 keys in each language, every key has its twin. `npm run licenses:check`: ok (builder).
- `grep -rnP "/map(?![s\w])"` over `app server public`: module paths and comments only; over `tests`: one hit, the nav-guard assertion that `/map` is no page.
- e2e (`mx2-map`, `mx4-canvass`, `t6-property`, `a41-maps` and the re-pointed old-look specs): not run locally (no database); CI runs them.
- Reviewer: one BLOCKER (mx2 waited for a source class the `/maps` drawer never prints) and five SHOULD-FIX (a lost index-line check, the note test wrongly dropped, a vacuous race test, lowered size floors, no map-down test on `/maps`); all fixed by the fixer, test files only.

## Open items
- The Census "not endorsed" notice on the New lead sheet (change note, "Open").
