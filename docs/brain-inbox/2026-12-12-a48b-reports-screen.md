# A48b, Reports screen (2026-12-12)

- Mission: A48b, screen task with the advisor's plan and done gates, one builder, one review round and one fix round. Pull request 161. Not "screen done": the legacy logic stays for the parity test until A48a part 2 and the W8 count routes fill the sections that are off.
- Decisions: the board is chosen by the server's `may.reports` (full, read, none), never a role name in the client; totals rows only from the server's company-total keys; per-section refusals say "Owner only" and failures say so, never an empty table; the records export runs from the board, the map's button stays (another lane's file).
- Lessons: an area that is storable for a role but opens no server action needs its own flag on `/api/me/access` before a page can honour it. Role e2e must run with the revenue switch on as well as off, or a leak with the switch on goes unseen. Loosening an exact `may` assertion to `toMatchObject` hides new keys: pin the new key instead. A new push cancels the PR's running CI (concurrency), so batch fixes and records into one push.
- Record: docs/tasks/A48b.md; change note docs/changes/2026-12-12-A48b-screen.md.
