## 2026-12-13: the F7 edited-retry test no longer races the page's reload

- **Failure:** on main at `3070fb1`, run 49102240161, job 151042881669, `tests/e2e/t12-review.spec.ts:165` failed once. The test is "F7: after Prepare gets no answer, an edited retry is refused by the server's own word…". The error was `getByRole('dialog', { name: 'Prepare version 1' }).getByRole('alert')` not visible within 5000 ms. It passed when re-run.
- **Root cause (the test, not the app):**
  - When Prepare is refused with 409, the page shows the refusal (`prepErr`) and reads the job again (`app/pages/project/quote/Quote.tsx:522-525`).
  - That read brings in version 1, which the lost first request made. So the sheet's name becomes "Prepare version 2" (`app/pages/project/quote/bag.ts:500`), with the alert and the typed price still on it.
  - The test looked for the alert on the sheet named "Prepare version 1". That sheet carried the alert only for the moment between the 409 answer and the end of the read.
  - Playwright polls at about 0, 100, 350 and 850 ms. When one poll came just before the 409 answer and the next just after the read, it never saw the alert again and timed out.
- **Fix:** the test looks for the alert on the sheet named "Prepare version 2": the sheet as it stands once the page has read the job again. The checks that follow are unchanged:
  - main shows Total $8,100.00;
  - that sheet keeps $8,150.00;
  - its Prepare makes version 2.

  No retries were added, no timeout was raised, and nothing is skipped. No app code changed.
- **Evidence (local, PostgreSQL 16 with PostGIS):**
  - **Reproduced.** The old assertion was run with the 409 answer delayed 150 ms, a temporary route delay since removed, so the alert lands between two polls. 4 of 5 runs failed with CI's exact error.
  - **Fixed, with the delay.** The new assertion under the same delay: 10 of 10 passed.
  - **Fixed, without the delay.** `npx playwright test tests/e2e/t12-review.spec.ts -g F7 --repeat-each=15`: 30 passed. `npx playwright test tests/e2e/t12-review.spec.ts --repeat-each=5`: 35 passed.
- **Other specs:** no other spec asserts an alert on a dialog whose name a reload changes. a31a-quote and t12-quote name "Prepare version N" sheets, but none of them checks an alert after a 409.
