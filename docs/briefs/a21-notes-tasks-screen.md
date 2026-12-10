# Brief: A21 screen, Tools: Notes and Tasks (the third live office page)

Project: Rooftec
Tier guess: L (the notes search group reads author-only rows by role; five tickets)
Skill stack (DYT Brain, Skill stacks): Screen build

## Goal
`/tools/notes` and `/tools/tasks` in the real app draw the design's `Tools` board (Notes and Tasks tabs) from the Owner's own notes, tasks and saved lists, and the shell rail's Notes (P-11) and Tasks (P-12) mini popups show and add the same rows. A note or task saved in one place is the one the other shows. The sample build draws exactly what it draws now.

## Why
Plan A21 (`docs/plan/rooftec-app-plan.md:1478`). Its engine merged in PR 89 (migration 071, `server/tools/`). It waited on A49 (PR 100), whose office pattern every later office page copies. A22 (Calendar) builds on this page next, so the Tools page shell must take more tabs by appending one entry.

## The pattern (A49's, `docs/changes/2026-12-09-A49.md`)
- `app/routes/_office.tsx` gives `{ bag, m }` through `<Outlet context>`; `useOffice()` reads it.
- The page is `app/pages/tools/ToolsPage.tsx` behind a thin route `app/routes/tools.tsx`, routed in the office layout as `tools/:tool?` (one-line edit of `app/routes.ts`).
- A pure builder `app/pages/tools/values.ts` turns the client-side `/api` reads into the board's `v` keys. The page reads and writes through `app/lib/api.ts` (authorize(), cookies and View as apply) and fetches again after every write.
- `app/shell/links.ts`: "Tools" joins `REPLACED`.
- The sample build stays on the design logic (`app/ui/legacy/Tools.logic.ts`): Tools does NOT go on `tools/port/port.mjs`'s REWRITTEN list, because that file still serves Calendar, Activity and Website until A23. A `tests/unit/tools-parity.test.ts` (A25a's `dashboard-parity.test.ts` model) keeps `values.ts` and the design logic from drifting on the Notes and Tasks keys.
- Parts with no server source set their flag false and draw no sample rows.

## Decisions (coordinator, 2026-12-10, under "just do recommended")
- **One `LIVE_TOOLS` list** (`["notes", "tasks"]`, in `values.ts`) drives the tab strip, the default tool and the redirects. A22 prepends `"cal"`.
- **Tools not live yet.** `/tools` opens Notes. `/tools/cal`, `/tools/inbox` and `/tools/stats` redirect to the old address they reach today (`OLD.Tools`, `/planned/calendar`, or the matching `/planned/<item>` if `app/components/Planned` has one), so nothing the Owner reaches today disappears. Any other `/tools/<x>` is the 404.
- **Plain text only.** The engine stores plain text with `#P-n` tokens. The live page never stores, reads or injects note HTML: the editor body is set with `textContent` and read with `innerText`/`textContent`. Bold, Italic, Strikethrough, Heading and @ Mention cannot persist, so the page hides those five toolbar buttons by DOM (A49's `#pg-f-eff` precedent: by exact aria-label, inside the page's own root). "Job" (Link a job) stays: it inserts the plain `#P-n` token at the caret, and the note list's job chip links to `/projects/<id>`.
- **Single user (Carson, 2026-12-09).** No "shared with the team" in the note meta; the Tasks "Whose tasks" group (My tasks / Team) is hidden by DOM the same way; mentions, mention notices and P-26 (next step on done) are off. The Checklist (`pgNoteIsInstall`) and the counsel/CPA question lists (`pgIsQ`) are off; their sample rows must not ride in the client bundle.
- **Saved lists.** The Lists button (`pgOwner`) opens PG-LISTS with the member's saved lists from `GET /api/tools/lists`; the default "Tasks" list first.
- **Dates come from the server.** Groups use the server's `today` and each task's `group`. `no-date` tasks show under "Coming up" with no due line (never "Today"). The page reads the browser clock only after mount.
- **"As of 10:12 am"** (`pgAsOf`, `_pages/Tools.tsx:356`, `:607`) is the offline-cache line; no offline cache is built, so `pgAsOf` is always false and the string is pinned per file in `design-leftovers` if the guard flags it.
- **Quick add.** A pure `parseQuickTask(text, today)` in `packages/domain` reads a `#P-n` job token and a due word (today, tomorrow, a weekday, "next week", `M/D`) and returns `{ title, due: date | null, jobNumber | null }`. The Due field's text goes through the same parser. Unknown due text stays the user's words in an error, never a guessed date.
- **Undo on done.** Marking a task done shows the shell toast with Undo, which calls `/reopen`.
- **No re-pin.** `design/` and `app/ui/generated/` stay untouched. If a guard can only be met by a re-pin, stop and report to the coordinator first (A25a's conditions, PR 95's strike gate).
- **2026-12-10 (lane coordinator, after the strike-gate advisor): one re-pin, replacing "No re-pin".** `client-bundle` found the design's new-task placeholder `try “Call Pat tomorrow #P-1039”` (a sample name and a sentinel job number) in the production build; it is drawn on the live page, so it cannot be pinned as never drawn, and an allow-list would loosen the guard. It became one attribute hole, `pgTaskPh`, in `design/canvas/v1/Tools.dc.html` (pin `876d8d84…` to `f4b912e3…`). The design's logic returns the old text byte for byte; the live page says “Call the supplier tomorrow”. Audit: an attribute hole has no wrapper span, so no page-CSS descendant rule can reach it; the only CSS change is the generated header's pin hash. Before and after in the pinned image (`mcr.microsoft.com/playwright:v1.63.0-noble@sha256:eff16c30…`): all 17 `tools-*` cases at 0 different pixels both times. Only Tools' generated files, `SHA256SUMS`, the A1b port report and the 17 Tools manifest hashes changed; no picture.
- **2026-12-10 (review round 2):** hidden parts are found by their place in the pinned markup, not by aria-label (the Spanish walker rewrites labels); the rail's mention button and Team switch are undrawn too (`app/shell/popups/live.css`). Word rows: 19 per language.
- **Mention notices** stay deferred (multi-user); not counted as missing at the done gate.

## Tickets
- **T1, notes search group.** Query in `server/tools/notes.ts` (exported), one-line change at `server/search.ts:146`. Author-only (`membership_id` = actor's), Crew gets nothing, another member's note never surfaces (W4). Rows `{id, title, subtitle, href: /tools/notes?note=<id>}`. Tests: `tests/integration/a20b-search.test.ts` (or a new `a21-search` file), `tests/unit/search.test.ts`.
- **T2, quick-add parser.** `packages/domain/src/quick-task.ts`, export from `index.ts`, `packages/domain/test/quick-task.test.ts`.
- **T3, values.** `app/pages/tools/values.ts`, `tests/unit/tools-values.test.ts`, `tests/unit/tools-parity.test.ts`.
- **T4, live page.** `app/pages/tools/ToolsPage.tsx`, `app/pages/tools/client.ts` (the one client the rail also uses), `app/routes/tools.tsx`, `app/routes.ts`, `app/shell/links.ts`, `tests/unit/shell-links.test.ts`, `tests/unit/port-isolation.test.ts`, `tests/unit/design-leftovers.test.ts`, `public/words/*.json`, `tests/e2e/a21-tools.spec.ts`, plus any existing e2e that asserts the old Tools link. Depends on T2, T3.
- **T5, rail.** P-11 and P-12 live: `app/shell/popups/live.ts` (the empty `shNotesPinned`/`shNotesRecent` and task lists), one hook wired in `app/routes/_office.tsx`, using T4's client. Depends on T4's client.

## Acceptance checks
- [ ] `npm run typecheck`, `npm test`, `npm run words:check`, `npm run port:check`, `npm run secrets:check`, `npm run licenses:check`, `npm run constants:check` pass.
- [ ] `git diff --stat origin/main -- app/ui/generated design/` shows only the Tools re-pin (Tools files and `SHA256SUMS`); `npm run sample:build` passes.
- [ ] Unit: `values.ts` renders `Page(v)` to static markup for Notes and Tasks, empty and filled, without throwing and without design sample strings; groups from server `group`; `no-date` not under Today; `LIVE_TOOLS` drives tabs; parity with the design logic's Notes and Tasks keys.
- [ ] Integration: the notes search group is author-only and empty for Crew; a21-notes-tasks and a20b-search pass.
- [ ] e2e (`tests/e2e/a21-tools.spec.ts`): the Owner adds a note, edits its title and body, reloads and sees it; adds a task with "tomorrow #P-n", sees it under Coming up with its job chip linking to the job; marks it done, presses Undo, and it is open again; the rail Notes and Tasks popups show the same rows; `/tools/cal` lands on the old calendar address.
- [ ] CI: pixel gate, canvas checks and integration green on the same head; the existing `tools-*` pictures unchanged.

## Open questions
- None blocking. Rich text (bold, italic, strike, heading) in notes: off, because the engine stores plain text; an open item for Carson.
