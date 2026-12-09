# Changes

One file per task or change, from 2026-12-09 on (Carson, 2026-12-09). The history before that date is in [CHANGELOG.md](../../CHANGELOG.md).

- **Name:** `YYYY-MM-DD-<task>.md`, for example `2026-12-09-A16a.md`. A second note for the same task on the same day adds a word: `2026-12-09-A16a-review.md`.
- **Content:** the same shape as a CHANGELOG.md entry: a `## YYYY-MM-DD: title` heading, then the scope, the dated decisions with who made each, and the checks.
- **Newest first:** `ls docs/changes | sort -r`.
- **Sign-off:** wherever a rule, a test or the plan asks for "a dated CHANGELOG line" (a golden value, a reference picture, a product rule), a dated line in the task's note here is that line.

Each pull request adds its own file, so two pull requests never edit the same lines, and a merge no longer forces the other open pull requests to merge main and run CI again.
