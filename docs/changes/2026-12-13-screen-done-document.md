## 2026-12-13: screen-done-document, the document viewer re-checked against "screen done"

Lane "screens 5", started by the coordinator for Carson DeYoung (2026-12-13). Docs only. Branch `claude/screen-done-document`.

- The seven "screen done" clauses (plan :1124) are recorded with evidence in `docs/tasks/A32-screen.md`, "Screen-done verification":
  - **Pass:** no sample data in the production build (`client-bundle.test.ts`, `draft:check --prod`, run 2026-12-13).
  - **Pass on the sample build only:** the Owner pictures and each document kind.
  - **Partly measured:** the role refusals.
  - **8 of 10 canvas checks:** the design detector is an outside tool.
  - **Not measured:** first use.
  - **Fail:** design logic is still in `app/ui/legacy/Document.logic.ts` (8,087 bytes; a rewrite task of its own), and open-items lines remain, mostly Carson's (the paper region, constant IDs in stored agreements, which papers each role sees).
- The A32 row stays open. No code changed.
