## 2026-12-12: Debug: Lead sheets show the server's refusals

Found by driving the Lead page as Owner (2026-12-12). No product rule or golden value changed.

- **Repro.** Open "Change the sales language", pick Spanish, add a note, end the session (clear cookies), press Save. The request gets a 401 "Sign in first." and nothing appears. The same held for a 403, a 400 and a 409 that is not a stale revision, on the visit confirmation, consent, Lead from and language sheets.
- **Cause.** `saveSheet` returns the refusal and the page put it in `Sheet.msg` (`pgMsg`), but the generated `Project-Lead.tsx` draws `pgMsg` only on the roof history sheet (PG-HIST), which this page does not open. The four sheets it does open have no message line. (The task's first reading, that the visit sheet had one, was wrong: line 1173 is inside PG-HIST.)
- **Fix.** `refusalAside` (`app/pages/project/lead/sheets.ts`) returns the refusal sentence, and `Lead.tsx` says it in the office shell's toast (`m.toast.show`, passed from `app/routes/project-lead.tsx`; the toast is a polite live region, drawn at the top while a sheet is open). The page's status line is the fallback when no toast is given. The sheet stays open, the typing is kept, and the sentence is the server's own (no new wording). A stale-revision 409 is unchanged: it shows the sheets' own "This changed since you opened it" banner.
- **Generated files** are untouched; `npm run port:check` stays green.
- **Tests:** `tests/unit/a29-lead-writes.test.ts` ("a refusal the sheet cannot draw": 401, 403, 409 and 400 on each of the four sheets, and the generated markup draws no message on any; 14 of those tests failed before the fix) and `tests/e2e/a29-lead.spec.ts` (a mocked 401 and 409 on the language sheet, a 403 on Lead from).

**Open item:** the four sheets have no message slot of their own, so a design re-pin could add one; the toast then becomes a second channel to drop.
