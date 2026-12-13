# Reports board pilot records (2026-12-12)

- Mission: A48b follow-up, a screen change with one review round, a fix round and the advisor's done gate. Pull request 187. The board draws and writes the fix log, baseline and review results from the routes of PR 174.
- Decisions: only the full board reads and writes; one idempotency key per attempt (kept on a resend of the same body, new after an edit, a success or a 409), as a pure function with tests; a late save cannot close the next sheet (a sheet epoch); no withdraw control, as the design draws none.
- Lessons: new word rows can change another lane's test that searches a capped, sorted list (the Settings Words pane shows 25 matches by key): measure the count before and after rather than guessing. A sentence built from two word rows is not translated: give each joined line its own row. Keep save-key rules out of the component so a wrong rule fails a unit test.
- Record: docs/tasks/A48b-pilot.md; change note docs/changes/2026-12-12-A48b-pilot.md.
