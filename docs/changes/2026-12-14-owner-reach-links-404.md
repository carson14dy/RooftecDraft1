## 2026-12-14: Owner reach, links and the 404 page

Brief: [docs/briefs/owner-reach-links-404.md](../briefs/owner-reach-links-404.md). Branch `claude/owner-reach-links-404`.

### Scope
- `app/shell/links.ts`: `OLD.TeamHub` (the Dashboard's "Message team") and `OLD["TeamHub-People"]` (Team Hub's People tab, Settings' people links) lead to `/team`, not `/planned/team`.
- `app/routes/planned.tsx`: redirect-only, outside every layout; `team` goes to `/team`, `aerial` to `/maps`; an unknown item answers 404 on the not-found page. The old Planned page component is gone from the route (the `Planned.tsx` list stays; the old sidebar still reads it).
- `app/components/Shell.tsx` (old Cream sidebar): Aerial is a live entry leading to `/maps`; no entry leads to a Planned page.
- `app/components/ProjectCrew.tsx`: "Open crew view" (the old crew phone) is not drawn for the Owner; the code stays.
- `app/routes/not-found.tsx`: the catch-all is its own module outside every layout, on the new base sheets (shell, kit): "404 Not found", "There is no page at this address." and "Back to the Dashboard". The `old-screens-public` layout entry is gone. One new words row in English and Spanish.
- `/crew` already sends a person who is not on a crew to `/` (`coldLaunchHome`, `app/routes/crew.tsx`): unchanged.

### Decisions
- Carson, 2026-12-14: build with the recommended option; he may change it later. The 404 page is the status line on the new base styles with a way home (a51-inventory question 3).
- Carson, 2026-12-14: build with the recommended option; he may change it later. Team Hub People and "Message team" lead to `/team`; Aerial leads to `/maps`; the Owner is not offered the old crew phone.

### Checks
- `npm run typecheck`: exit 0. `npm run port:check`: 109 generated files match. `npm run words:check`: 7795 keys in each language.
- `npm test`: 6095 passed, 1 failed in the builder's worktree (`tests/unit/font-host.test.ts`, which needs `node_modules`, absent there); the same test passes in a checkout with `node_modules` (3 passed). CI is the evidence of record.
- End-to-end specs updated (`debug-error-words`, `design-cream-shell`, `design-cream-review-lead`, `design-cream-review-R3`), not run locally (no database): CI runs them.
- Pixel gate: no pixel-gated page changes its look (only link targets and the 404 page, which has no case).
