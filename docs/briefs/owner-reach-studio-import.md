# Brief: Owner reach, Roof Layer Studio import on the new frame

Project: Rooftec
Tier guess: M
Skill stack: Feature build

## Goal
Carson opens a job, picks "Import from Roof Layer Studio…" in the job's More menu, and imports, previews and confirms studio lines on a page inside the office frame, then goes back to the Measure tab. No old Cream screen is involved.

## Why
Carson, 2026-12-14: every screen reachable for the Owner, no dead ends to the old Cream screens, finish blocked features with the recommended choice. `/projects/:id/studio-import` is the last job page under the old-screens layout and has no way in from the new job pages (`docs/changes/2026-12-12-debug-field-spanish.md:30`). `docs/plan/a51-inventory.md` question 1 asks: a control on the Measure tab, or a page of its own inside the office frame? Choice made for Carson (recommended): **a page of its own inside the office frame, at the same address, reached from the job's More menu (Owner) and linking back to the Measure tab.** Reasons: the import is a multi-step flow (choose file, preview, save, confirm lines one by one or all), which does not fit a tab control; the Measure tab is pixel-gated and its frame draws no More button today, so a control there would move its reference picture, while the Overview's More menu already exists for the Owner and no pixel case opens it.

## Scope
- In:
  - Move `route("projects/:id/studio-import", "routes/project-studio-import.tsx")` from the old-screens layout into the `_office` layout's list in `app/routes.ts` (same address).
  - Rebuild `app/routes/project-studio-import.tsx` without `app/components/Shell`, `PageHead` or `StatePanel` (old Cream pieces) and without any `app/styles/old` class: the office frame already reads the viewer (use the office context the other office pages use, e.g. `app/shell/office-context.ts`), and the body uses kit classes (`kit-fr`, `kit-p`, `kit-panel`, `sv-btn`, `kit-act`, tables as other kit pages draw them). Precedent for an office page with no artboard: `app/routes/maps-credits.tsx`. Keep every behaviour and rule of today's page: preview, save, confirm one line or all, "unknown" never 0, DRAFT lines never priced, the illustrative/reference-only refusals, the server's refusal sentences shown. Keep every `data-testid` so `tests/e2e/studio-intake.spec.ts` keeps passing (update it only where the old Shell's own text was asserted).
  - A link at the top: "Back to the Measure tab" to `/projects/:id/measure`, and a `<title>`.
  - The job Overview's More menu (`app/pages/project/overview/bag.ts:216`, the `moreItems` list): add "Import from Roof Layer Studio…" for the Owner (the same `owner` test "Export this job" uses), not on a retired job, which navigates to `/projects/:id/studio-import`. Wire the action in the Overview page component the way `exportJob` is wired.
  - Words: every fixed text on the page and the menu item has an English row and a Spanish row in the words files the frame's walk reads (find how `app/pages/project/overview/words.ts` and the frame walk `app/shell/words.ts` do it; the page root carries `data-sh-words`).
- Out: the Measure tab (no visible change), server routes (`server/` studio import endpoints stay as they are), other roles, `/map`, `/properties/:id`, generated files under `app/ui/generated/` (never hand-edit).

## Context pointers
- `app/routes/project-studio-import.tsx` (today's page, old Shell), `app/routes.ts:12,18-23`, `app/routes/maps-credits.tsx`, `app/routes/_office.tsx`, `app/shell/office-context.ts`, `app/pages/project/overview/bag.ts:200-225` and its page component, `app/pages/project/overview/words.ts`
- `docs/briefs/studio-intake-draft1.md`, `docs/tasks/studio-intake-draft1.md`, `docs/plan/a51-inventory.md:27,55,74`
- Tests: `tests/e2e/studio-intake.spec.ts`, `tests/unit/a51-inventory.test.ts`, `tests/unit/client-bundle.test.ts`, any overview bag test (`grep -rln "moreItems\|Export this job" tests`).

## Constraints
- No new dependency, no migration, no server change. Pixel references stay at 0 different pixels: the Overview whole-page picture must not change (the More button is already drawn for the Owner; only the menu's items change).
- Invariants: unknown is not zero; draft and illustrative values are never priced or shown as measured.

## Acceptance checks
- [ ] `npm run typecheck` exits 0
- [ ] `npm test` exits 0
- [ ] `npm run port:check` exits 0
- [ ] `grep -n "components/Shell\|components/PageHead\|components/StatePanel\|styles/old" app/routes/project-studio-import.tsx` finds nothing
- [ ] `app/routes.ts`: `projects/:id/studio-import` is in the `_office` list and not under `_old-screens.tsx`
- [ ] A unit test: the Overview bag gives the Owner the "Import from Roof Layer Studio…" item and gives no other role it

## Open questions
- None; Carson's standing rule: pick the recommended option and note it.
