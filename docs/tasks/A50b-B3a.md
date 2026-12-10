# Task record: A50b B3a, the live Settings page behind the design

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | B3a of the A50b brief ([docs/briefs/a50b-shell.md](../briefs/a50b-shell.md)): each place where the live Settings page (`app/pages/settings/values.ts`, `SettingsPage.tsx`) lags the design (`app/ui/legacy/Settings.logic.ts`, which the sample build still draws) now that the engines are on main. Each item is fixed test-first or recorded as a dated decision. |
| Approved | Carson DeYoung: working through the plan's tasks in order without stopping (2026-11-06). Assigned by the coordinator, 2026-12-10. |
| Branch | `claude/a50b-settings-live`, from main `78eb919` |
| Effort, wall clock, provider wait, user wait | Not measured |
| Cost | $0: no paid service, purchase or paid tier, no package added. |
| Legal audit | None needed: no customer document, rule pack, clock value, licence value or paperwork wording changes. |

## Items

1. **Pricebook link on rate rows: decision (2026-12-10).** No link. `/pricebook` is routed, but it is the old manual pricebook (`app/routes/pricebook.tsx`: products and supplier prices, no Rates tab), `Pricebook` is not in `REPLACED` (`app/shell/links.ts`), and A43's screen was split off as A43b, which is not built. The design's "Change on the Pricebook Rates tab" would name a tab that does not exist. A custom price is changed on this page today (the row's own sheet, with Restore the default and its history). The design's status word "Default" on those rows also stays off: the live row says Set, or Custom once a custom price is stored. Revisit when A43b lands: link through `links.ts` then.
2. **Provisional rows: fixed.** The server sends a Provisional line with its recorded words as `value` and `word: "Provisional"` (`signedOf`, `displayWord`), so the row was known and showed its value, but its status column read "Set" (the kit's chip word for a known row). It now says "Provisional", and the switch line MNY-8 says the server's "Off". A role that may not see the value still gets no value and the provisional chip (unknown is not zero). Tests: `tests/unit/settings-values.test.ts` ("B3a"), `tests/e2e/a50b-settings-live.spec.ts`.
3. **"no code" on rows without an id: decision (2026-12-10).** Every line the page draws comes from GET /api/settings, which is the signed list, and every entry has an id. No live row lacks a code, so the placeholder has no case. The design's id-less rows (TARP, SIGNOFF, WARRANTY, REVIEW, NOTICE, ORAL, ERECORDS, WAIVER, WWORDING, RETJOBS, RETPHOTOS, PURGE, Pinwarningdistance, Windline) have no setting in constants.md and are not added here.
4. **Booking contact: fixed, read only.** A22's `GET /api/tools/booking-contact` stores an email and a phone. Owner/Admin now see a "Booking contact" row on Company: the stored values, "Not set" after a read that found none (the route's 409 `booking_contact_missing` is read as that), "unavailable" after a failed read. Other seats never ask for it and never see it. **Open item for Carson:** nothing in the app can set it yet. The PUT route exists (`booking.settings`), but P-60's sheet has no booking field and the Tools tab for it is not built; an edit sheet is a later change.
5. **Other differences found.**
   - **Left as decisions (2026-12-10):**
     - The design's "Logo" row (always "Not set"): no logo store exists.
     - "Time zone: Central (fixed)": the live row reads the company's stored zone.
     - The Support contact row: drawn only once A20c supplies it.
     - Rule rows read "Rule, no value" in the design; the live row shows the signed list's own words.
     - Counsel and CPA "answer" rows (record their written answer): no route, so the live row offers no answer action.
     - The design's rate groups list seven more id-less rows, and Commission lists COM1 to COM5 where the live group has COM-1 to COM-7 (the signed list).
     - Design-only panes (Website, Your access) and the notice defaults: unchanged from A49 and A50a.
   - **Not touched:** the `#set-<ID>` ring that the design draws for two seconds. The live page opens the row's pane only. It is small and sourced but changes the page's focus behaviour; it goes to the coordinator.

## Checks
Measured 2026-12-10 on this branch:
- `npm run typecheck`, `npm test`, `npm run words:check`, `npm run port:check`, `npm run secrets:check`: see the change note's report; each passed.
- e2e: a49-settings, a50-settings, a50b-settings-live, a25b-dashboard (see the change note).
- Pixel cases: not judged locally (host Chromium 158, goldens 153). The sample still draws Settings from the legacy logic, and no generated file changed, so no picture moves.

## Exit lines
No rev 17 exit line is touched.
