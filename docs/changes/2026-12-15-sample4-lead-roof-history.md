## 2026-12-15: Sample 4, the Lead page shows the property's roof history

- **Scope:** lane sample 4 found the "Roof history" card on `/projects/:id/lead` always empty (heading only), on `claude/sample4-roof-history`.
  - `app/pages/project/lead/data.ts` reads `GET /api/properties/:id` (the property page's own read) once the job head carries a `property_id`; a refusal or failure there touches nothing else on the page.
  - `app/pages/project/lead/bag.ts` fills `pgHist`, `pgHistNone`, `pgHistDis`, `pgHistNoChoose`, `pgHistAdd` and the two go-keys from that read: year, work and detail, each source (kind, who gave it, claim), "Sources disagree" when an entry has several sources and none is chosen, and the chosen source with its reason.
  - Contractor-entered and permit-derived entries both come from the property, so both show.
- **Unknown is not none:** loading or refused (403) draws nothing; a failed read draws one line, "Roof history could not be read right now."; the empty sentence shows only for a successful read with no entries.
- **Add and Choose:** both lead to `/properties/:id`, where adding and selecting already work. No new sheet. Choose shows only where the server's `may.historyConfirm` is true; otherwise the existing "Carson chooses between sources that disagree." note shows.
- **Words:** four new sentences in both word files (`app.roof-history-could-not-be-read-right-now`, `app.source-given-by-x`, `app.chosen-source-x-x`, `app.choose-this-one-x-x`).
- **Not drawn:** "Entered by ... at ..." (the read carries no author or time), so that line stays empty.
- **Checks:** `tests/unit/sample4-lead-roof-history.test.ts`; see the pull request for the full run.
