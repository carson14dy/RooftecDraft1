## 2026-12-12: Debug lane, office job screens: open items from the walk

- **Scope:** the debug lane for the office job screens (Pipeline, the project frame's Lead, Measure, Materials, Quote, Agreement and Payments tabs, Documents, Reports, Pricebook, Index, Customers, Notes and Tasks), started by the coordinator at Carson's request on 2026-12-12. The lane ran the production build locally on synthetic data and drove it with Playwright as each role (Owner/Admin, Project manager, Sales, General contractor, Crew), at 1440 and 390 px, in English and Español.
- **Bugs fixed:** in their own pull requests and change notes:
  - PR 172, the old shell's Dashboard and Reports links (`2026-12-12-debug-old-shell-links.md`).
  - PR 175, Español on the office job screens, with typed text kept as typed (`2026-12-12-debug-office-spanish.md`).
  - PR 176, Sales' Materials readiness read and the Due field (`2026-12-12-debug-sales-reads-due-field.md`).
  - PR 177, the Measure section sheet's error and the visible status line (`2026-12-12-debug-measure-lead-sheets.md`).
  - PR 178, money, role and pricing-mode text (`2026-12-12-debug-display-text.md`).
  - PR 179, a typed-price or newly prepared quote version keeping the work-not-included lines (`2026-12-12-debug-typed-price-exclusions.md`).
- **This note** holds the items the lane did not fix, because each needs a product decision, money or clock rules, a schema change, a golden fixture, or another lane. Nothing here changes code.

### For Carson to rule on

1. **A typed price on a job with an unmeasured section.** On a job whose Porch section has no pitch, Measure blocks "Go to quote", but the Quote tab still allowed Prepare, an approval at a typed final price, and acceptance. The stored customer quote prints "pitch not measured", and Overview calls the section "measured, locked". Should a typed price be allowed while a section is unmeasured, and what may the customer document say? (Invariant 3, R8.)
2. **CLK-10, the price-hold days.** Settings reads "Set · 30 days", while the Quote page's Approve sheet and the typed-price sheet read "Required, because the price-hold days are not set (CLK-10)" and start with an empty date. Decision W27 (decision register, 2026-11-17) says the sheet starts at the approval day plus 30 and the approver can change it. The engine keeps CLK-10 out of the machine-readable constants block on purpose (constants.md, line 7; the FX07 sign-off), so building W27 needs a ruling on that block. Counsel's mark on the line is also open.
3. **The Index's Contract and Balance.** On a job with an executed agreement and no payment schedule, the Index reads Contract "none yet" and Balance "Unknown". The Owner's Payments page reads Contract $9,250.00 and Outstanding $9,250.00, and the Project manager reads "Balance: Unknown". The Index reads the schedule only (`server/index-lists.ts:123-146`); the ledger falls back to the executed agreement (`server/payment-ledger.ts:288`). Which source is right?
4. **The Project manager's Payments tab.** The project frame draws no Payments tab for the Project manager, yet `/projects/:id/payments` opens for that role and shows the installment amounts, as Carson's sixth-round answer allows. Should the tab be drawn?
5. **The General contractor and suppliers.** The General contractor saved a new supplier ("Add a supplier…", 201) on Materials. `docs/spec/permissions.md:107` holds back his work on the Suppliers tab in full until A43b. Is the save right?
6. **Extras on a typed-price version.** A typed final price does not carry the earlier version's priced extras, because `packages/domain/src/quote.ts:443-445` adds extras to the typed total. Should extras print on a typed-price version?
7. **Stored quotes reading "None listed".** Before PR 179, any typed-price version made after a version with typed work-not-included lines stored a customer quote reading "Work not included: None listed." Stored documents never change, so an affected job needs a new version. Nobody looked at the live site.
8. **The Source note on a measured section.** The Add section sheet draws a Source note box that takes no text, because `server/measurements.ts` has no field for a section's source note. Storing it needs a server field.
9. **Commission read for Sales.** Sales opening Payments on a job they did not sell still fire `GET /api/projects/:id/commission`, a 403 that logs a console error. The client has no own-job signal (`soldBy` goes to the Owner or an Admin only). A server field would be needed.

### For other lanes

- **Navigation:** `Project-Payments` is not in `REPLACED` in `app/shell/links.ts`, though `/projects/:id/payments` is live (PR 169). The project frame's tabs use direct addresses, so only a design link that names the Payments file still leads to the old address.
- **Dashboard:** the Dashboard page body has no `data-sh-words` root, so it stays English in Español, as the Pipeline did before PR 175. On the Dashboard, the General contractor's read of `/api/home/leads` answers 403 with a console error.
- **Settings and Tools:**
  - `/api/company/rates` answers 403, with a console error, for the Project manager, Sales and the General contractor on `/settings`.
  - `/api/tools/booking-contact` answers 409 "No booking contact is set" on every load of Tools and Settings. That logs a console error for an expected empty state.
- **Crew phone:** the General contractor at 390 px is sent to `/crew`, where `/api/crew/jobs` answers 403.

### Smaller gaps the lane saw and did not fix

- **Typed text that Español can still turn:**
  - The Lead, Measure and Overview bodies' typed values (section names, notes) are not marked `data-sh-nw`.
  - On Pipeline, the accountable person's name (`accWho`) is not marked either.
  - A typed value equal to a word row would read in Spanish there.
- **Untranslated text:**
  - The server's reason strings stay English ("unknown: no Drip edge product in the pricebook…").
  - "No next action set" has no Spanish row.
  - Loose pattern rows ("Open {1}", "Jobs in {1}") stay English, because `words-screens.test.ts` forbids them.
  - No Spanish speaker has reviewed the Spanish lines.
- **The hidden-condition sheet** on Measure has a `where` error with no drawn line. It shows only when a section is deleted by someone else while the sheet is open.
- **The project frame's header** still shows the lead's next action ("Measure the roof · Due Dec 18") after the agreement was executed.

### Not walked

The normal approval path (Approve version 1 with a typed date, an in-person hand-over and acceptance, the Project manager's approve, and Sales preparing and handing over) is being walked separately. Its result goes in the lane's final report.

### Checks

Docs only; no code changed. `npm run secrets:check`.
