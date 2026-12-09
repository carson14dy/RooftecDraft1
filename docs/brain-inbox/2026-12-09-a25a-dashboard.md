# A25a, the Dashboard (2026-12-09)

- Mission: A25a, tier L, chain of command; on `claude/a25a-dashboard`.
- Decisions: `/` is the Dashboard in the office layout, with three cards on real data (pipeline strip, Projects, Opportunity leads) under `/home/*`; the page bag is `app/pages/dashboard/bag.ts`, with a parity test as the guard; the design file Artboard-brj7 re-pinned with three holes (pin `18c27890…`, pixels unchanged locally); Sales keeps the redirect to `/map`; "worked on last" is the newest own write in 90 days; retired jobs count in Follow Up and Lost & Dead; the company time zone comes from the viewer record with America/Chicago as fallback.
- Record: docs/tasks/A25a.md; change note docs/changes/2026-12-09-a25a-dashboard.md.
- Open: nav "Dashboard" link still points at /planned/dashboard; the General contractor's landing page is Carson's call; full database and end-to-end suites not yet run on this branch.
