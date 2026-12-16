## 2026-12-15: Sample 5, Closeout and Overview lines read in Español

Branch `claude/sample5-closeout-spanish`. Found by the sample 5 walk ([record](../tasks/sample5-walk.md), issue 13).

With the Owner switched to Español, listed lines on Closeout and the Overview still read in English.

### Root cause
- Both pages already run the shell's word walk (`data-sh-words`). The walk turns one text by one row of `public/words/*.json`, and these lines had no row. Production reads fully in Español because its design text has rows; Closeout's fixed design text (`app/ui/generated/_pages/Project-Closeout.tsx`) had none.
- Two lines were built by joining strings, so no row could match them: the who-line (`, for ${role}`), and Closeout's "{stage} has no uploaded photo" plus a typed ".".
- Server-made sentences (`server/project-overview.ts` clock line and accepted-version line, `packages/domain/src/lien.ts` NO_LIEN_DATES, the lien labels) were English with no page-side row.

### Scope
- `public/words/en.json`, `public/words/es.json`: 265 new `app.*` rows in both: Closeout design text; the six cancellation-window sentences; "Quote v{1#}, accepted {2}" and "Accepted version"; the lien reasons; the record words the history names that had no row ("Document sent", "Payment notice", "Clock" and 36 more); and one exact row for each record word and action ("Document sent added" and so on, 61 records by 3 actions).
- `app/pages/project/overview/bag.ts`: the who-line is now a `tp()`/`t()` sentence (", for {1}", ", no one needs to act"). English output is the same text.
- `app/pages/project/closeout/bag.ts`: "{1} has no uploaded photo." is one sentence (two places).
- `tests/unit/a37-closeout-bag.test.ts`, `tests/unit/a28-overview-bag.test.ts`: Español tests, and English unchanged by the walk.
- Nothing under `app/ui/generated/` and no server file changed.

### Decisions
- None needed. The activity line stays `${record} ${action}` and gets one exact row per record and action, because a row "{1} added" is a loose pattern that would read typed text (tests/unit/words-screens.test.ts forbids it). Spanish reads "Pago: agregado" (colon form) so the word agrees for any record's gender. A new record word in `server/project-history.ts` needs its three rows.

### Left in English, on purpose
- Server and design text outside the listed lines: "Physical work: Not recorded. Open Closeout" (design aria text), "{kind} · added by {who}, {time}" on job files, "All stages · {n}", "On phone. It uploads when that phone has signal.". Each needs its own row or a server change; none was in the issue.
- Typed text (names, punch notes, product and colour) stays as typed.
- Dates keep the page's day-word form ("nov 18, 2026"), as every other page does.

### Checks
- `npm run typecheck`: passed.
- `npm run words:check`: ok, 8234 keys in English, 8234 in Español, every key has its twin.
- `npx vitest run tests/unit/a37-closeout-bag.test.ts tests/unit/a28-overview-bag.test.ts tests/unit/words-screens.test.ts`: 3 files, 91 tests passed.
- `npx vitest run tests/unit`: 294 files passed, 5151 tests passed, 1 expected fail, 5 skipped.
