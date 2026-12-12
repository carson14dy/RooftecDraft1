# A48a part 1, Reports engine (2026-12-12)

- Mission: A48a part 1, tier L, chain of command (plan gate, two builders one at a time, checker, reviewer, fixer, done gate). Pull request 156, held until A34 is on main. Part 2 (fix log, baseline, review results) waits for a migration number.
- Decisions: the CPA export is a cash ledger with unsigned cents and a direction column, because the formula guard turns a leading "-" into text (plan gate); margin needs payment.read, not cost.read, because the internal-cost grant reaches Estimators and Project managers (plan gate); an estimated cost keeps margin unknown (review).
- Lessons: the route sweeps (a15-sweeps) read every route from the router at run time, so a new JSON route is covered without a list, but a CSV is not: test its 403s by hand. Ubuntu's postgis package needs the matching postgresql-16 minor version (upgrade the server too). Back-date rows the API refuses with `session_replication_role = replica` in tests.
- Record: docs/tasks/A48a.md; change note docs/changes/2026-12-12-A48a.md.
