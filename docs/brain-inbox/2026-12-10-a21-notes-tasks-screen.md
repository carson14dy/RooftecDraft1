# A21 screen, Tools: Notes and Tasks (2026-12-10)

- Mission: Rooftec A21 screen (the fourth live office page, on the PR 89 engine); tier L; chain of command; branch `claude/a21-notes-tasks-screen`; PR 110.
- Agents: Explore x2, builder x5 (T1 search group, T2 quick-add parser, T3 values builder, T4 live page, T5 rail), reviewer x3, fixer x3. Advisor gates: plan, strike (the re-pin), done.
- Files: `app/pages/tools/` (values.ts, ToolsPage.tsx, client.ts), `app/routes/tools.tsx`, `app/routes.ts`, `app/shell/links.ts` (Tools in REPLACED), `app/shell/rail.ts`, `app/shell/popups/rail.ts`, `live.ts`, `live.css`, `app/routes/_office.tsx`, `server/tools/notes.ts` (searchNotes), `server/search.ts`, `packages/domain/src/quick-task.ts`, `public/words/*.json`, the Tools re-pin (`design/canvas/v1/Tools.dc.html`, SHA256SUMS, generated Tools files, 17 manifest hashes).
- Decisions (lane coordinator, 2026-12-10, "just do recommended"; Carson may overrule):
  - Tools is not on REWRITTEN (its legacy logic still serves Calendar, Activity, Website until A23); a parity test guards drift.
  - `LIVE_TOOLS` is the one list; A22 prepends "cal". Not-yet tools redirect to `/planned/calendar`.
  - Notes are plain text; rich-text buttons, mention and Team are hidden (by position, since the Spanish walker rewrites labels).
  - One attribute re-pin (`pgTaskPh`) because the design's placeholder held a sample name and a sentinel job number.
- Lessons:
  - The stop hook pushes a half-built tree at each turn end: do a re-pin in a separate worktree and bring it in only when verified.
  - The pinned Playwright image runs locally in Docker (mount the host node_modules; the container's npm cannot reach the registry through the proxy CA).
  - Hide live-only parts by structure, never by aria-label or text: the Spanish word walk rewrites both.
  - The domain purity test reads `from "…"` inside comments as an import.
  - `client-bundle` sentinels include P-1039 and every sample name: a design placeholder drawn live needs a hole, not an allow-list.
- Checks: see `docs/tasks/A21.md` and PR 110.
- Cost: $0.
- Open items for Carson: rich text in notes; no delete/pin for notes, no edit/delete for tasks, no new/rename for lists (the design draws no control); "New note" stores an empty note at once; the rail hint "@ for the team"; rail tasks with no day are due today; mention notices (multi-user).
- Vault: DYT Brain not reachable this session; parked here.
