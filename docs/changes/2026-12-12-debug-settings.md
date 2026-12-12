## 2026-12-12: Debug: Settings (six bugs found walking the production build)

Branch `claude/debug-settings`. Hand-written layer only (`app/pages/settings/values.ts`, `SettingsPage.tsx`); no generated file, route, permission rule or pixel baseline changed. Regression tests: `tests/unit/debug-settings.test.ts` (run red on the unfixed code: 21 of 23 failed; green after the fix: 23 of 23).

1. **Raw JSON on /settings/rates.** Repro: open Rates; PHO-1..PHO-6, DUP-2, IDX-1, CNV-* showed `{"capBytes":"8000000000"}`. Cause: `shown()` JSON-stringified any object. Fix: each entry reads from the unit its key names (Bytes to GB or MB at 10^9 and 10^6, radiusMeters to m, Hours, Seconds, Days, Years, Percent, points, floor, cap), with no list of IDs.
2. **Wrong format hint and unit.** Repro: Set PRC-6, PRC-7 or PRM-1; the hint said dollars and a saved 25 showed "25". Cause: `FORMAT` special-cased LAB-2 only. Fix: `formatHint` and `lineValueText` read the unit from the line's own name (the Constant column of constants.md): percent, days, hail size, dollars; a typed value now shows "25%" or "30 days". A name with no unit word reads "a number or text" and shows as typed.
3. **Company sheet hid save errors.** Repro: Company, email `not-an-email`, Save: 400 and nothing shown. Cause: the generated P-60 sheet draws no message line, only per-field error lines; the page set only `msg`. Fix: the server's reason goes under the field it names (`companyErrorField`) and into the office toast; the toast also says when part was saved. The server's field key reads as the field's name (`companyErrorText`: "companyEmail is an email address…" shows as "The company email must be an email address, such as office@example.com.").
4. **"Add..." on Getting ready did nothing.** Cause: the company sheet's bag merged only on the Company pane. Fix: merged whenever P-60 is open and a draft exists (`companySheetShown`), so it opens from any pane and no stale open flag waits for the Company pane.
5. **Company sheet offered to roles that cannot save.** Fix (bag only): for any role but Owner/Admin the "Edit the company identity" press opens nothing, shows a toast and the line "Only the Owner or an Admin changes the company identity." The generated button has no disabled slot, so it cannot be drawn disabled.
6. **403 on GET /api/company/rates for the Project manager.** Fix: the page asks only when `mayReadRates(viewer)` (Owner/Admin); otherwise the custom-price lines come from the settings answer's own `source: "custom"`.

Open items:
- The company-sheet save, the toast and the licence-row open are not covered by a browser test (no jsdom here); the pure helpers are. Walk them in the browser once.
- Bug 5 cannot show the edit button disabled until the design adds a disabled or label slot (generated Settings.tsx).
- Bug 6: a Sales or Project manager who holds the internal-cost grant could read rates, but the viewer does not carry grants, so they are no longer asked; their custom prices still show from the settings answer. If a grant-holder needs more, the viewer needs the grant.
- Bug 2: lines whose name carries no unit word (QTY-6, MAT-7, CLK-6) read "a number or text"; their units belong in constants.md.
- Local checks ran on Node 22 and PostgreSQL 16; CI is the authority.

Browser check of the branch build (2026-12-12): rates read 8 GB, 24 hours, 50 MB, 600 MB and 15 m; the PRC-6 hint reads a percent; a bad email shows under the Email field and in the toast; both Getting ready "Add…" rows open the sheet and the Company pane opens none by itself; the Project manager and Sales get no 403 and see "Only the Owner or an Admin changes the company identity."; every pane at 390px has no page overflow. E2E a49, a50 and a50b pass (4 of 4) on a fresh database.
