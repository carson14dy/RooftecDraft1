# 2026-12-12 Debug: office job screens read in Español

- **Scope:** debug lane, branch `claude/debug-office-spanish`. Found by drawing each office page with the member's language set to `es` and listing the text that stayed identical. No product rule, price or golden value changed.
- **Cause 1, Pipeline had no word root.** `app/pages/pipeline/Pipeline.tsx` drew its body outside every word root (`app/shell/words.ts` `WORD_ROOTS`), so even strings that had rows ("Jobs", "Leads") stayed English. The page body now sits in a `data-sh-words` root, and so does the portal that draws the Move and reason sheets (a portal leaves the root). This closes A27a's open item "no words root for page content yet" and its defect line "Words in both languages: not met" ([A27a](../tasks/A27a.md)) for the Pipeline page.
- **Cause 2, missing rows.** Every fixed English text of `Pipeline`, `Project-Lead`, `Project-Measure` and `Survey2-Project` (the Overview) in `app/ui/generated/_pages/` was read with `tests/support/jsx-words.ts` and looked up; each one without a Spanish twin got an `app.<slug>` row in `public/words/en.json` and `es.json` (key = `wordKey()`, `-2` when the slug was taken). Spanish is Latin-American, "usted" form, and reuses the glossary (Prospectos, Cotización, Contrato, Trabajos).
- **Rows added, by page (211 in each file):**
  - Pipeline: 72 (33 fixed texts of the page, 39 sentences its bag builds: job counts `{1#} job(s)`, stage and step aria-labels, the empty-list lines, the "Showing …" live messages, wait times, row and menu labels).
  - Project Lead: 72.
  - Project Measure: 65.
  - Overview: 2 ("Before the next step", "Open the full note").
- **Test:** `tests/unit/debug-office-words.test.ts`. It checks the Pipeline root (page and portal) and that every fixed literal of the four generated pages translates. On main it failed 5 of 5; now 5 of 5 pass. Its short allowlist holds proper nouns, "Total" (same in both languages), the design's sample photo and note text that no real job draws, a sentence the page splits around a chip, and "Open {1}".
- **Left in English on purpose (loose patterns, `words-screens.test.ts` "no loose pattern row"):** "Open {1}", "Jobs in {1}", "All open: {1}.", "As of {1}", "Overdue {1}", "Loading {1}…", "{1}, {2} job(s)" (the filter chips' aria-labels), because a typed text could match them.
- **Open items:**
  - Server-made reason strings stay English (for example "unknown: no Drip edge product in the pricebook…"); the server writes them and they have no row.
  - The Dashboard has the same missing word root (not in this lane's area).
  - Pipeline: the long row aria-label (job number, customer, address, stage, money, next action, "Accountable", "Last worked") and the chip announcements ("All open: 3 jobs.") are built from many values and have no row.
  - The design's sample Lead draft values ("about 6/12", "Street tree") and the Overview's sample photo strip and notes are not translated; they are not real job data.
  - The Spanish lines are unreviewed by a Spanish speaker.
- **Checks:** `npm run typecheck`, `npm run words:check`, `npm run port:check` (no generated file touched), the new test, `words-screens.test.ts`, `words.test.ts`, `npm test`. Playwright and the database tests were not run (a shared local server was running).
