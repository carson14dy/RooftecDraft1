# owner-map part 1: the property page on the new frame

- **Task and approval:** started by the coordinator for Carson on 2026-12-14 (Carson, 2026-12-14: a private app for the Owner; every screen reachable, no dead ends to the old Cream screens; blocked features finished with the recommended option). Standing approval of 2026-11-06 to work the plan's tasks in order.
- **Tier:** M (a route move, one new page folder, words and tests; no schema, auth, money or infra). Mission loop: coordinator recon and an advisor call before the first write, Explore, builder, checker run by the builder, reviewer, the coordinator's fix.
- **Goal:** `/properties/:id` draws in the office frame with every Owner write the old page had.
- **Files:** `app/routes.ts`, `app/routes/property.tsx`, `app/pages/property/PropertyPage.tsx`, `app/pages/property/values.ts`, `app/shell/links.ts`, `app/components/Shell.tsx`, `app/components/ProjectCrew.tsx` (deleted), `public/words/en.json`, `public/words/es.json`, `tests/unit/property-page.test.ts`, `tests/unit/shell-links.test.ts`, `tests/unit/words-screens.test.ts`, `tests/e2e/t6-property.spec.ts`, `tests/e2e/design-cream-shell.spec.ts`, `tests/e2e/design-cream-2.spec.ts`, `tests/e2e/design-cream-5.spec.ts`, `docs/plan/a51-inventory.md`, `docs/plan/open-items.md`, `CURRENT_STATE.md`, `docs/briefs/owner-property-page.md`, `docs/changes/2026-12-14-owner-property-page.md`, this record.
- **Effort:** not measured.
- **Exit lines:** none touched.
- **Wall clock:** not measured.
- **Provider wait and user wait:** not measured; no user wait (no question was asked).
- **Cost:** $0 (no paid service).

## Checks
Local, 2026-12-14:
- `npm run typecheck`: exit 0.
- `npm test`: 320 files passed, 1 skipped; 6102 tests passed.
- `npx vitest run` on `nav-guard`, `port-isolation`, `words-screens`, `property-page`, `shell-links`: 61 passed.
- `npm run words:check`: 7811 keys in each language, every key has its twin.
- `tests/e2e/t6-property.spec.ts`: not run locally (no database); CI runs it.
- Reviewer: one BLOCKER (the e2e reason field matched two closed forms; scoped to the open form) and NITs (the source kind "gauge"/"report" reads in English; a new idempotency key on each add-structure click, as before). Fixed: the BLOCKER.

## Open items
- Whether the property belongs in the Maps board's "Saved property" panel (a design change; Carson's call).
