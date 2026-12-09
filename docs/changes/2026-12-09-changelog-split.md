## 2026-12-09: One change note per task (Carson)

- **Scope:** `docs/changes/` (new), `CHANGELOG.md` (header only), `CLAUDE.md` (layout line, fixtures rule, definition of done).
- 2026-12-09. Carson: "yes, do the changelog split and cloud setup script". Every pull request added its entry to the top of `CHANGELOG.md`, so each merge put a conflict on every other open pull request, and each then merged main and ran CI again (about an hour for a screen task). New entries now go in `docs/changes/`, one file per task; `CHANGELOG.md` keeps the history to this date. A "dated CHANGELOG line" in the plan, the tests and the tools means a dated line in the task's note here.
- 2026-12-09. The Default cloud environment's setup script also installs the app's packages in a `rooftecdraft1` checkout (the repository's new name). It already installed RTK and graphify, pinned, which covers the chain-of-command kit's `cloud-setup.sh`.
- **Checks:** secret scan; unit tests (the records tests that read `CHANGELOG.md` are unchanged by a header line).
