# Brief: the property page on the new frame (owner-map, part 1)

Project: Rooftec
Tier guess: M (one route moved, one new page folder, its words and tests; no schema, auth rule, money or design change)
Skill stack (DYT Brain, Skill stacks): Feature build

## Goal
`/properties/:id` opens inside the office frame (the new shell), not the old Cream screen. The Owner can do everything the old page let him do there: read the property's location, structures and sections, roof history with its sources, and related jobs; add a history entry, add another source, select a source (with a reason), add a structure and add a section.

## Why
Carson, 2026-12-14: a private app for the Owner, with every screen reachable and no dead ends to the old Cream screens. The property page is the last office page the Owner reaches from live links (Maps cards and drawer "Open property", the header search, `app/pages/shared/building-drawer.ts:210`, `app/pages/maps/values.ts:233`, `:336`, `server/search.ts:153`) that still draws the old shell. No artboard draws a property page (plan 1.2), and the Maps board's "Saved property" panel has no write controls, so adding them there would be a design change. Recommended option, recorded for Carson: keep the address `/properties/:id`, build it as a plain kit-class page in the office layout (the `app/routes/maps-credits.tsx` precedent), so the four live links stay as they are and he can move it later.

## Scope
- In:
  - `app/routes.ts`: move `route("properties/:id", "routes/property.tsx")` out of the old-screens layout into the office layout (`routes/_office.tsx`). Update the comment.
  - A new page `app/pages/property/PropertyPage.tsx` (plus a pure values/words helper if useful), drawn by `app/routes/property.tsx` (rewritten). Kit classes only (`kit-fr`, `kit-p`, `kit-h3`, `kit-act`, `kit-row`, etc. in `app/styles/kit.css`); root marked so the words system walks it (`.kit-fr` is a word root, see `app/shell/words.ts:21`). It must not import `app/components/*` (old screens) or anything `tests/unit/port-isolation.test.ts` forbids. If `AddSectionForm` (old `app/components/measurements/MeasureForm.tsx`) is needed, either reuse it only if port-isolation allows, or write a small kit-class form against the same API (`POST /api/structures/:id/sections` or whatever MeasureForm posts; read it).
  - Reads `GET /api/properties/:id` (server/properties.ts:189). Writes, unchanged server side: `POST /api/properties/:id/history`, `POST /api/history/:id/sources`, `POST /api/history/:id/select` (reason required; use the kit reason dialog `app/kit/ReasonDialog.ts` or a plain inline field, never `window.prompt`), `POST /api/properties/:id/structures`, and the section add. Location `PATCH /api/properties/:id/location`: include it only if the old page or its panels exposed it to the Owner; read `app/components/PropertyPanel.tsx` and `app/routes/map.tsx` to see.
  - Owner view only (Carson, 2026-12-14): show controls by the viewer's rights as the old page did (Owner: all). Do not build anything for other roles; keep the server's role checks as they are. Drop `ProjectCrew` (it serves Crew assignment; production has its own tab).
  - Related jobs link to the live job pages (`/projects/:id`, `/projects/:id/measure`, `/projects/:id/quote`). The back link / crumb goes to `/maps#property=<id>` (Maps reads `#property=`; `app/pages/maps/client.ts:127`). The unavailable state links "Back to Maps" to `/maps`.
  - Invariants: roof age stays "unknown" (never computed from entered years); "A missing permit never means no work."; unknown is never shown as zero or "none".
  - Words: every fixed English string the page shows gets an `app.` key pair in `public/words/en.json` and `public/words/es.json` (see `scripts/words-check.mjs` header; follow how another kit page such as maps-credits or Customers adds its words, and whatever test checks that a page's words exist). Typed values (addresses, years, claims) are values, not words; mark them as the other pages do (`data-sh-nw`).
  - `app/components/Shell.tsx:60`: the old shell's Maps "current" test no longer needs `/properties/` (harmless either way; leave `/map` for part 2).
  - Tests: re-point `tests/e2e/t6-property.spec.ts` to the new page (same behaviours: add entry, add source, select source with reason, add structure, add section; plan 5: behaviour tests are re-pointed, not deleted). Update `tests/unit/words-screens.test.ts:272` (it lists `app/routes/property.tsx` among old screens) and any test that asserts `/properties/:id` is an old screen. Remove only the `/properties` cases from `tests/e2e/design-cream-shell.spec.ts:166`, `design-cream-2.spec.ts:315`, `design-cream-5.spec.ts:474` (those files cover other old screens too). Add a unit test for the page's values/words if a pure helper exists.
  - Delete old components only when nothing else imports them after this change (grep importers first). `PropertyPanel.tsx`, `BuildingPanel.tsx` and `ProjectCrew` are probably still used by `app/routes/map.tsx` (part 2 deletes those); leave them.
  - Pixel gate: no existing reference may change. If the visual cases (`tests/visual/`) list every office route and demand a golden for a new page, follow what `maps-credits` did; do not create or re-make a golden (needs `design-ref/`, not in the repo): list it instead.
- Out:
  - `/map` and its panels (part 2).
  - Territory rename/reassign.
  - Any server, schema or role change.

## Context pointers
- Old page: `app/routes/property.tsx` (all of it), `app/components/PropertyPanel.tsx` (types `PropertyDetail`, `SectionSummary`, helpers `addressOf`, `locationText`), `app/components/measurements/MeasureForm.tsx` (`AddSectionForm`), `app/components/measurements/view.ts` (`pitchLabelText`, `SYSTEM_LABELS`).
- Server: `server/properties.ts` (GET at :189, writes at :221, :239, :397 and the history source/select routes).
- Pattern: `app/routes/maps-credits.tsx` (plain kit page in the office layout); `app/pages/team/customers/CustomersPage.tsx` (words root, kit controls); `app/lib/api.ts` (`api`, `ApiError`).
- Office layout reads the viewer: `app/routes/_office.tsx` (how a page gets the viewer / `useOffice()`).
- Guards: `tests/unit/port-isolation.test.ts`, `tests/unit/nav-guard.test.ts`, `tests/unit/words-screens.test.ts`, `scripts/words-check.mjs`.

## Constraints
- No new dependencies. No server, schema, role or design file change. No hard-coded Sioux Falls values.
- No Carson screenshots, customer data or secrets in git. Synthetic fixtures only.
- Commit messages name no AI model and carry no Co-Authored-By trailer.

## Acceptance checks
- [ ] `npm run typecheck` exits 0; `npm test` exits 0; `npm run words:check` exits 0.
- [ ] `npx vitest run tests/unit/nav-guard.test.ts tests/unit/port-isolation.test.ts tests/unit/words-screens.test.ts` pass.
- [ ] `grep -rn "/properties/" app server | grep -v /api/properties` lists only live links that now reach the office-layout page (and old files part 2 deletes).
- [ ] e2e `tests/e2e/t6-property.spec.ts` (re-pointed) passes where a database is available; if not runnable locally, CI runs it.
