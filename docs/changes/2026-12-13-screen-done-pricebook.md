## 2026-12-13: screen-done-pricebook, the Pricebook row re-checked against "screen done"

Lane "screens 5", started by the coordinator for Carson DeYoung (2026-12-13). Docs only. Branch `claude/screen-done-pricebook`.

- The seven "screen done" clauses (plan :1124) are recorded with evidence in `docs/tasks/A43-screen.md`, "Screen-done verification". Pass on the sample build: Owner at both sizes, first use, Gabe, Eli, Jaran, Allen. Pass: no sample data in the production build (`client-bundle.test.ts`, `draft:check --prod`, run 2026-12-13). 8 of 10 canvas checks (the design detector is an outside tool). **Fail:** design logic still in `app/ui/legacy/Pricebook.logic.ts` (39,934 bytes; a tier L rewrite task of its own), and open-items lines remain (several need Carson).
- The A43 row stays open. No code changed.
- New question for Carson: the Recipe tab's "Ordered" column on the company-wide price book (the design's sample shows one job's ordered quantities; the page draws "—").
