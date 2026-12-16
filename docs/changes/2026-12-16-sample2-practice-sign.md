## 2026-12-16: sample 2d, a sample job is signed in person as a practice

Task record: [docs/tasks/sample2-practice-sign.md](../tasks/sample2-practice-sign.md). Branch `claude/sample2-practice-sign`. Closes "Sample 2" open item 15 ([open-items](../plan/open-items.md)).

### Why
- Carson, 2026-12-16: "Yes, practice only (Recommended)": a sample job can be signed IN PERSON as a practice signature labelled SAMPLE. It never counts as a real executed agreement, never sends anything outward, and is removed with the sample.
- Before this, the sample guard (migration 310) refused the in-person hand-over the signature needs and the executed copy that execution queues, so the sample stopped at the agreement.

### What changed
- **Migration 313** loosens `sample_no_send()` narrowly. A delivery past draft for a sample project is let through only when it is in person, manual, has no link, is for purpose `agreement` or `executed_copy`, and is `queued`, `sent`, `suppressed` or `failed` (the last two are the handoff recheck's own outcomes and send nothing). Email, text, every signed link, every review request and every other purpose stay refused. No code path was added: the production signing path is unchanged (no seam, no sample branch).
- **Out of every company-wide aggregate** unless `includeSample=1` (or labelled): timers by job, draft against measured, home productivity, home pipeline, home leads, the Paperwork card, the Calendar's clock chips, the Activity feed and needs list (`/api/tools/activity`), the lien and valid-until rows. Commission: a sample job never earns a line, so it is never in a person's running balance (closeout says "A sample job earns no commission."). The CPA export, receivables, margin, count reports and the Index already left sample jobs out (sample 2, T3).
- Document numbers: payment documents carry no number yet (NUM-1 unset, migration 018) and job numbers for a sample come from 90001, so the real counter is untouched; the test proves it.
- No clock, legal or price value was added anywhere. The test uses the real constants (no `engineSettings` or `rulesPack` seam): the Missoula warnings are acknowledged, and the approver types the valid-until day because CLK-10 is not in the machine-readable constants.

### SAMPLE line on the papers
- #312 is merged. A practice-executed sample job's contract, notice, execution record, invoice and deposit receipt all carry the SAMPLE line (`SAMPLE_PRICES_NOTE`, through `sampleNote`); a real job's do not. `tests/integration/sample-practice-sign.test.ts` asserts both.

### Checks
See the task record. The execution record and the deposit receipt carry the SAMPLE line (#312's `sampleNote`), proven in the integration test.
