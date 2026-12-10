# A45 screen, Customers and the customer panel (2026-12-10)

- Mission: Rooftec A45 screen (the fifth live office page, on the PR 93 engine); tier L; chain of command; branch `claude/a45-customers-screen`; PR 119.
- Agents: Explore x3, builder x3 (T1 search group, T2 values and panel, T3 live page), reviewer x2, fixer x1 (round 2 fixed by the coordinator). Advisor gates: plan, done.
- Files: `app/pages/team/customers/` (values.ts, panel.ts, client.ts, CustomersPage.tsx), `app/routes/team.tsx`, `app/routes/team-customers.tsx`, `app/routes.ts`, `app/shell/links.ts`, `server/search.ts`, `server/customers.ts` (JOB_SCOPE exported), `public/words/*.json`, tests.
- Decisions (lane coordinator, 2026-12-10; Carson may overrule): the two boards as the sample maps them; `/team` opens Customers; calls and texts off until the 8 a.m. to 9 p.m. window has a constants line; merge on the design's "Attach" with Undo; parts with no live meaning hidden by place; search scoped by role with one row per customer.
- Lessons:
  - A customer is a `contact` row; a merged id resolves to its survivor (`survivorOf`).
  - Sales may open a project they did not sell, but its customer is not theirs: search must use the customer scope, not `project.read`.
  - A data-sh-nw mark on an element that also holds code-made fallback words leaves those words untranslated in Español.
  - Design "none" lines must be gated on a ready read, or a failed read reads as empty.
  - The local Docker daemon can stop between turns: restart `dockerd` and `docker compose -f ops/compose.yaml up -d db`.
- Checks: see `docs/tasks/A45.md` and PR 119.
- Cost: $0.
- Open items for Carson: the call and text window's constants line; threads and the Sales reply draft (multi-user); merge has no confirm step.
- Vault: DYT Brain not reachable this session; parked here.
