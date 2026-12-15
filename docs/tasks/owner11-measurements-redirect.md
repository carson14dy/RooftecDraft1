# Owner 11: the old Measurements address redirects to the Measure tab

- **Task and approval:** Carson's direction of 2026-12-14 (a private app for the Owner, every screen reachable), lane owner 11 started by the coordinator on 2026-12-15.
- **Goal and files:**
  1. The old `/projects/:id/measurements` address redirects to the Measure tab: `app/routes.ts`, `app/routes/old-measurements-redirect.tsx`, `tests/unit/owner11-measurements-redirect.test.ts`.
  2. (The sheets half of the lane has its own record, docs/tasks/owner11-no-sample-text.md.)
- **Effort:** tier M.
- **Checks and defects:** redirect: 28 unit tests in 4 files passed; typecheck passed. No exit line of rev 17 is touched.
- **Wall clock:** not measured.
- **Provider wait and user wait:** not measured.
- **Cost:** $0 (no paid service).
