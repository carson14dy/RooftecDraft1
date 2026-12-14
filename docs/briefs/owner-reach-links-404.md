# Brief: Owner reach, links and the 404 page

Project: Rooftec
Tier guess: M
Skill stack: Bug fix

## Goal
Carson, signed in as the Owner, never lands on a "Planned" page or an old Cream screen from a link in the new office frame, and an address no screen has shows a not-found page in the new styles with a way home.

## Why
Carson, 2026-12-14: "making the app a private app for just me as the owner with the ability to access and do everything ... dont focus on other roles." He chose: every screen reachable for the Owner, no parked or "planned" pages, no dead ends to the old Cream screens. Other roles' code stays; only where it leads the Owner changes.

## Scope
- In:
  - `app/shell/links.ts` `OLD`: `TeamHub` (the Dashboard's "Message team", `#chat=…`) and `TeamHub-People` (Team Hub's People tab, Settings' people links) lead to the live Team Hub page `/team` instead of `/planned/team`. Keep the `shellHref` chat rule's comment truthful (the chat link now lands on `/team`, not an old address). `Field-Sales` stays `/map` (the map lane owns `/map`): list it.
  - `app/routes/planned.tsx` `MOVED`: add `team: "/team"` and `aerial: "/maps"` (the aerial photo view is on Maps). With every planned item moved, `/planned/:item` is a redirect-only route: move it out of the old-screens layout (its own module outside every layout, or under `_office`), and answer an unknown item 404. Keep `app/components/Planned.tsx` (other code still imports it); the Planned page component may stay as dead code only if something still needs it, else the route module becomes loader-only. Do not delete other roles' code.
  - The old Cream sidebar (`app/components/Shell.tsx`, the `aerial` planned entry and any other `/planned/` entry): point at the live page (`/maps` for aerial) so the old screens that remain (`/map`, `/properties/:id`, owned by another lane) do not lead to a Planned page. Minimal edit.
  - `app/components/ProjectCrew.tsx:82-86` "Open crew view" (`/crew`, the old crew phone): do not draw it for the Owner; keep the code (a comment naming Carson's 2026-12-14 direction). This file is rendered by `/properties/:id`, another lane's page: change only those lines.
  - The catch-all `route("*")` (`app/routes.ts:33-35`, now in `old-screens-public`): its own route module outside every layout (as `routes/document.tsx` and `routes/customer-link.tsx` are), loading the new base sheets the way the paper pages do (`links` export; see `app/routes/sign-in.tsx` and `app/routes/maps-credits.tsx` for a page with no artboard on kit classes). Signed-out visitors must still get HTTP 404 (not a redirect to sign-in). It draws the existing `StatusLine` h1 ("404 Not found", a words root, so `tests/e2e/debug-error-words.spec.ts` keeps passing in English and Español), one sentence ("There is no page at this address.") and a link "Back to the Dashboard" to `/`. Words: every new fixed text has an English row and a Spanish row in the words files the walk reads (`app/shell/words.ts` and the word files it loads); mount the language walk the way `_old-screens.tsx`'s ErrorBoundary does (`OldScreenWords`), or the frame's walk, so a signed-in member reads Español. After this, `old-screens-public` holds nothing: remove that layout entry.
- Out: `/map`, `/properties/:id` (another lane), `/crew` route itself (it already sends a non-crew person to `/`; confirm in `app/routes/crew.tsx` and say so), deleting any old screen, any generated file under `app/ui/generated/` (never hand-edit; `npm run port:check` must pass), the studio import page (another brief).

## Context pointers
- `app/routes.ts`, `app/shell/links.ts:50-90,170-190`, `app/routes/planned.tsx`, `app/components/Planned.tsx`, `app/components/Shell.tsx:30-60`, `app/components/ProjectCrew.tsx:40-90`, `app/routes/not-found.tsx`, `app/routes/_old-screens.tsx`, `app/shell/route-error.tsx`, `app/shell/old-words.tsx`
- `docs/plan/a51-inventory.md` (the 7 old routes; its question 3 is the 404 look)
- Tests that name these: `tests/unit/nav-guard.test.ts`, `tests/unit/a51-inventory.test.ts`, `tests/unit/paper-layout.test.ts`, `tests/unit/phone-layout.test.ts`, `tests/unit/debug-error-words.test.ts`, `tests/unit/client-bundle.test.ts`, `tests/e2e/debug-error-words.spec.ts`, `tests/e2e/a4-office-links.spec.ts`, `tests/e2e/design-cream-shell.spec.ts`. Update their expectations to the new truth; never skip a test.

## Constraints
- No new dependency, no migration, no generated-file edit. Pixel references stay at 0 different pixels (no visible change to a pixel-gated page: the links change only their `href`).
- Owner-only reach: do not build anything for other roles; do not delete their code.

## Acceptance checks
- [ ] `npm run typecheck` exits 0
- [ ] `npm test` exits 0 (unit and golden)
- [ ] `npm run port:check` exits 0
- [ ] `grep -rn '"/planned/' app --include=*.ts --include=*.tsx` finds no link a live page or the remaining old screens draw (the `MOVED` table and comments excepted)
- [ ] `app/routes.ts` has no `old-screens-public` layout and no `planned/:item` under an old-screens layout
- [ ] Unknown address, signed out: HTTP 404, h1 "404 Not found", a link to `/` (unit test on the route module, plus the e2e spec updated)

## Open questions
- None; Carson's standing rule: pick the recommended option and note it.
